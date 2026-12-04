import express from 'express';
import multer from 'multer';
import mongoose from 'mongoose';
import { Dataset, Row } from './models.js';
import { buildDataset, parseNum, parseDateKey } from './csv.js'; //These are the CSV-reading tools from csv.js. They turn the uploaded text into data:
//buildDataset->the whole parse 
//parseNum(str)	text → number, or null	"5.41" → 5.41, "abc" → null
//parseDateKey(str)	text → yyyymmdd number, or null	 "01-07-2023" → 20230701, "Dec 1 2024" → 20241201

import { normaliseQuery, buildMatch, sortStages, COLLATION } from './query.js';// These are the filter-to-MongoDB translators,They turn what you set up in the filter panel into a database query:

//normaliseQuery ->cleans and validates the request: max 50 filters, search ≤ 500 characters, page size 1-1000, sensible defaults
//buildMatch -> turns the filters into a MongoDB $match
//sortStages ->sorting, keeping empty cells last
//COLLATION -> text comparison rules: ignore case, and compare digits inside text as numbers ("Store 2" before "Store 10")


const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 50);
const INSERT_BATCH = 5000;
//When the browser uploads a CSV, it sends it as multipart/form-data
//express.json() only understands JSON, so for an upload req.file would be empty
//multer will intercept multipart/form-data requests and extract the file 

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
});

const router = express.Router();

// ---------- helper functions ----------

//async because they wait for MongoDB
const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

//It picks the fields of a Dataset document that the browser needs
//  It's used everywhere a Dataset is sent, so the response shape is always the same.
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

// Every route with :id starts by calling this. It runs three checks:
async function loadDataset(id) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, 'Dataset not found.');
  const ds = await Dataset.findById(id).lean();
  // .lean tells Mongoose to skip all that and return plain JavaScript objects, exactly as MongoDB sent them:
  // an upload still in progress is treated as not found
  if (!ds || ds.status !== 'ready') throw new HttpError(404, 'Dataset not found.');
  return ds;
}

function toCSVField(v) {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; //If a value contains a comma, quote or line break, it would break the CSV layout
}

// ---------- Datasets ----------

router.get('/datasets', asyncRoute(async (_req, res) => {
  const list = await Dataset.find({ status: 'ready' }).sort({ createdAt: -1 }).lean();
  res.json(list.map(toMeta));
}));

router.get('/datasets/:id', asyncRoute(async (req, res) => {
  res.json(toMeta(await loadDataset(req.params.id)));
}));

// upload expects a single file
router.post('/datasets', upload.single('file'), asyncRoute(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Attach a CSV file in the "file" field.');
  const hasHeader = req.body.hasHeader !== 'false';
  const delimiter = ['auto', ',', ';', 'tab', '|'].includes(req.body.delimiter) ? req.body.delimiter : 'auto';

  let parsed;
  try {
    // buildDataset->csv.js converts the bytes->text->parseNum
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
        s: r,//the original strings
        n: types.map((t, c) => (t === 'number' ? parseNum(r[c]) : null)),//parseNum for number columns, otherwise null
        d: types.map((t, c) => (t === 'date' ? parseDateKey(r[c]) : null)),//parseDateKey for date columns (null otherwise)
        search: r.join('\u0001').toLowerCase(),
        //Yes. \u0001 is the delimiter between the columns of a row, but only inside the search field.

      }));
      // Raw driver insert: skips Mongoose casting, much faster for bulk rows.
      await Row.collection.insertMany(docs, { ordered: false });
      // ordered:false , lets MongoDB insert the documents in parallel instead of strictly one after another.
    }
    ds.rowCount = rows.length;
    ds.status = 'ready';
    await ds.save();
  } catch (err) {//roll back if anything failed 
    await Row.deleteMany({ dataset: ds._id });
    await Dataset.deleteOne({ _id: ds._id });
    throw err;
  }

  res.status(201).json(toMeta(ds.toObject()));
}));

router.delete('/datasets/:id', asyncRoute(async (req, res) => {
  const ds = await loadDataset(req.params.id);
  //loadDataset checks the dataset exists.

  await Row.deleteMany({ dataset: ds._id });
  await Dataset.deleteOne({ _id: ds._id });

  // It deletes the rows first, then the Dataset document. 
  // That's the same order as the startup cleanup: 
  // if it crashes halfway, no rows are left without a file.

  res.status(204).end();
}));

// ---------- Querying ----------
//Filter, sort and page
router.post('/datasets/:id/query', asyncRoute(async (req, res) => {
  const ds = await loadDataset(req.params.id);
  let q;
  //normaliseQuery: cleans the request: max 50 filters, page size limits, defaults.
  try { q = normaliseQuery(req.body); } catch (err) { throw new HttpError(400, err.message); }


  const { base, preds, match } = buildMatch(ds._id, ds.types, q);

  // base: { dataset: id }, meaning "all rows of this file"
  // preds: one entry per filter, each with its own MongoDB condition and a status (ok, incomplete or invalid)
  // match: base + all the active filters + search, combined with AND or OR

  const [total, hits] = await Promise.all([
    Row.countDocuments(match),
    Promise.all(preds.map((p) => (p.state === 'ok' ? Row.countDocuments({ ...base, $and: [p.query] }) : null))),
  ]);
  //total: how many rows match everything. This is the "N rows" figure.
  // hits: for each filter on its own, how many rows of the file it matches.

  //If you were on page 10 and a new filter leaves only 2 pages, you'd get an empty page.
  // This moves you to the last page that exists.
  const pages = Math.max(1, Math.ceil(total / q.pageSize));
  const page = Math.min(q.page, pages);

  const rows = await Row.aggregate([
    { $match: match }, //keep only matching rows
    ...sortStages(ds.types, q.sort), //sort by the clicked column, empty cells last
    { $skip: (page - 1) * q.pageSize }, //skip the earlier pages' rows
    { $limit: q.pageSize }, //take only the rows for this page
    { $project: { _id: 0, idx: 1, s: 1 } }, //return only what the front end needs
  ]).collation(COLLATION).allowDiskUse(true);
  //  collation -> applies the text comparison rules: case-insensitive, with numbers inside text compared as numbers.
  //  allowDiskUse -> lets MongoDB use temporary disk space when sorting a very large file.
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

//It fills the drop-down list of suggestions when you type a text filter value.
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


  //"shampoo share.csv" → "shampoo share",Each match becomes _.-> "shampoo_share"
  // 'data' is the fallbackIf the result is an empty string, for example when the name was just ".csv", use 'data' instead.


  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${base}-filtered.csv"`);
  //headers that tell the browser this is a CSV file to download, not display.
  res.write(ds.headers.map(toCSVField).join(',') + '\r\n');

  const cursor = Row.aggregate([
    { $match: match },
    ...sortStages(ds.types, q.sort),
    { $project: { _id: 0, s: 1 } },
  ]).collation(COLLATION).allowDiskUse(true).cursor({ batchSize: 1000 });
  //same pipeline as the query route, but with no skip or limit
  //A cursor reads the results 1000 at a time instead of loading every row into memory at once.

  for await (const row of cursor) {
    if (!res.write(row.s.map(toCSVField).join(',') + '\r\n')) {
      await new Promise((resolve) => res.once('drain', resolve));
    }
  }

  //The server can read rows from MongoDB much faster than the network can send them to the browser. 
  //res.write() returns false when the network buffer is full.
  //Then the code waits for 'drain', which fires once the buffer has emptied, before writing more.
  //This is called backpressure. It means even a million-row export uses little memory.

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
