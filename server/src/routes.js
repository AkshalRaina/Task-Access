import express from 'express';
import multer from 'multer';
import mongoose from 'mongoose';
import { Dataset, Row } from './models.js';
import { buildDataset, parseNum, parseDateKey } from './csv.js';
import { normaliseQuery, buildMatch, sortStages, COLLATION } from './query.js';

const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 50);
const INSERT_BATCH = 5000;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
});

const router = express.Router();

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const toMeta = (d) => ({
  _id: d._id,
  name: d.name,
  headers: d.headers,
  types: d.types,
  rowCount: d.rowCount,
  delimiter: d.delimiter,
  hasHeader: d.hasHeader,
  size: d.size,
  status: d.status,
  createdAt: d.createdAt,
});

async function loadDataset(id) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, 'Dataset not found.');
  const ds = await Dataset.findById(id).lean();
  if (!ds || ds.status !== 'ready') throw new HttpError(404, 'Dataset not found.');
  return ds;
}

function toCSVField(v) {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

// ---------- Datasets ----------

router.get('/datasets', asyncRoute(async (_req, res) => {
  const list = await Dataset.find({ status: 'ready' }).sort({ createdAt: -1 }).lean();
  res.json(list.map(toMeta));
}));

router.get('/datasets/:id', asyncRoute(async (req, res) => {
  res.json(toMeta(await loadDataset(req.params.id)));
}));

router.post('/datasets', upload.single('file'), asyncRoute(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Attach a CSV file in the "file" field.');
  const hasHeader = req.body.hasHeader !== 'false';
  const delimiter = ['auto', ',', ';', 'tab', '|'].includes(req.body.delimiter) ? req.body.delimiter : 'auto';

  let parsed;
  try {
    parsed = buildDataset(req.file.buffer.toString('utf8'), { hasHeader, delimiter });
  } catch (err) {
    throw new HttpError(400, err.message);
  }
  const { headers, types, rows } = parsed;

  const ds = await Dataset.create({
    name: req.file.originalname || 'upload.csv',
    headers,
    types,
    delimiter: parsed.delimiter,
    hasHeader,
    size: req.file.size,
  });

  try {
    for (let start = 0; start < rows.length; start += INSERT_BATCH) {
      const docs = rows.slice(start, start + INSERT_BATCH).map((r, i) => ({
        dataset: ds._id,
        idx: start + i,
        s: r,
        n: types.map((t, c) => (t === 'number' ? parseNum(r[c]) : null)),
        d: types.map((t, c) => (t === 'date' ? parseDateKey(r[c]) : null)),
        search: r.join('\u0001').toLowerCase(),
      }));
      // Raw driver insert: skips Mongoose casting, much faster for bulk rows.
      await Row.collection.insertMany(docs, { ordered: false });
    }
    ds.rowCount = rows.length;
    ds.status = 'ready';
    await ds.save();
  } catch (err) {
    await Row.deleteMany({ dataset: ds._id });
    await Dataset.deleteOne({ _id: ds._id });
    throw err;
  }

  res.status(201).json(toMeta(ds.toObject()));
}));

router.delete('/datasets/:id', asyncRoute(async (req, res) => {
  const ds = await loadDataset(req.params.id);
  await Row.deleteMany({ dataset: ds._id });
  await Dataset.deleteOne({ _id: ds._id });
  res.status(204).end();
}));

// ---------- Querying ----------

router.post('/datasets/:id/query', asyncRoute(async (req, res) => {
  const ds = await loadDataset(req.params.id);
  let q;
  try { q = normaliseQuery(req.body); } catch (err) { throw new HttpError(400, err.message); }

  const { base, preds, match } = buildMatch(ds._id, ds.types, q);

  const [total, hits] = await Promise.all([
    Row.countDocuments(match),
    Promise.all(preds.map((p) => (p.state === 'ok' ? Row.countDocuments({ ...base, $and: [p.query] }) : null))),
  ]);

  const pages = Math.max(1, Math.ceil(total / q.pageSize));
  const page = Math.min(q.page, pages);

  const rows = await Row.aggregate([
    { $match: match },
    ...sortStages(ds.types, q.sort),
    { $skip: (page - 1) * q.pageSize },
    { $limit: q.pageSize },
    { $project: { _id: 0, idx: 1, s: 1 } },
  ]).collation(COLLATION).allowDiskUse(true);

  res.json({
    total,
    page,
    pageSize: q.pageSize,
    rows,
    filterStats: preds.map((p, i) => ({
      id: p.id,
      state: p.state,
      msg: p.msg,
      hits: hits[i],
    })),
  });
}));

router.get('/datasets/:id/columns/:col/values', asyncRoute(async (req, res) => {
  const ds = await loadDataset(req.params.id);
  const col = Number(req.params.col);
  if (!Number.isInteger(col) || col < 0 || col >= ds.headers.length) throw new HttpError(400, 'Unknown column.');
  const LIMIT = 500;
  const groups = await Row.aggregate([
    { $match: { dataset: ds._id } },
    { $group: { _id: { $trim: { input: { $arrayElemAt: ['$s', col] } } } } },
    { $match: { _id: { $ne: '' } } },
    { $sort: { _id: 1 } },
    { $limit: LIMIT + 1 },
  ]).collation(COLLATION);
  res.json({ values: groups.slice(0, LIMIT).map((g) => g._id), truncated: groups.length > LIMIT });
}));

router.post('/datasets/:id/export', asyncRoute(async (req, res) => {
  const ds = await loadDataset(req.params.id);
  let q;
  try { q = normaliseQuery(req.body); } catch (err) { throw new HttpError(400, err.message); }
  const { match } = buildMatch(ds._id, ds.types, q);

  const base = ds.name.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_') || 'data';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${base}-filtered.csv"`);
  res.write(ds.headers.map(toCSVField).join(',') + '\r\n');

  const cursor = Row.aggregate([
    { $match: match },
    ...sortStages(ds.types, q.sort),
    { $project: { _id: 0, s: 1 } },
  ]).collation(COLLATION).allowDiskUse(true).cursor({ batchSize: 1000 });

  for await (const row of cursor) {
    if (!res.write(row.s.map(toCSVField).join(',') + '\r\n')) {
      await new Promise((resolve) => res.once('drain', resolve));
    }
  }
  res.end();
}));

// ---------- Errors ----------

router.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? `File is larger than ${MAX_UPLOAD_MB} MB.` : err.message;
    return res.status(400).json({ error: msg });
  }
  // Mongo rejects some regexes that JavaScript accepts.
  if (err?.name === 'MongoServerError' && /regex/i.test(err.message)) {
    return res.status(400).json({ error: `Invalid regex: ${err.message}` });
  }
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  if (res.headersSent) return res.end();
  res.status(status).json({ error: status >= 500 ? 'Server error.' : err.message });
});

export default router;
