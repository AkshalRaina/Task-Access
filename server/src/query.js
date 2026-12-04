// Translates the client's filter list into MongoDB queries.
// Each row document stores its cells as arrays indexed by column:
//   s: raw strings, n: parsed numbers (number columns), d: yyyymmdd keys (date columns)
import { parseNum, parseDateKey } from './csv.js';
// turns your filters, search and sort into MongoDB queries

export const OPS = {
  text: ['contains', 'not_contains', 'equals', 'not_equals', 'starts', 'ends', 'in', 'regex', 'empty', 'not_empty'],
  number: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between', 'contains', 'empty', 'not_empty'],
  date: ['on', 'not_on', 'before', 'after', 'between', 'contains', 'empty', 'not_empty'],
  boolean: ['is_true', 'is_false', 'empty', 'not_empty'],
};
const NO_VALUE = new Set(['empty', 'not_empty', 'is_true', 'is_false']);
const EMPTY_RE = /^\s*$/;

export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const ok = (query) => ({ state: 'ok', query });
const bad = (state, msg) => ({ state, msg });

/** Returns { state: 'ok', query } or { state: 'incomplete' | 'invalid', msg }. */
export function buildPredicate(f, types) {
  // it builds the mongodb query for a single filter
  // f: { col: 1, op: 'gt', value: '10' }
  // types: ['string', 'number', 'date']
  // returns: { state: 'ok', query: { 'n.1': { $gt: 10 } } }
  const c = Number(f.col);
  if (!Number.isInteger(c) || c < 0 || c >= types.length) return bad('invalid', 'unknown column');
  const type = types[c];
  if (!OPS[type].includes(f.op)) return bad('invalid', 'unknown condition');

  const sPath = `s.${c}`;
  const v1 = String(f.value ?? '').trim();
  const v2 = String(f.value2 ?? '').trim();

  if (f.op === 'empty') return ok({ [sPath]: EMPTY_RE });
  if (f.op === 'not_empty') return ok({ [sPath]: { $not: EMPTY_RE } });
  if (f.op === 'is_true') return ok({ [sPath]: /^\s*(true|yes|y)\s*$/i });
  if (f.op === 'is_false') return ok({ [sPath]: /^\s*(false|no|n)\s*$/i });
  if (!NO_VALUE.has(f.op) && (!v1 || (f.op === 'between' && !v2))) return bad('incomplete', 'enter a value');
  if (v1.length > 500 || v2.length > 500) return bad('invalid', 'value too long');

  if (f.op === 'contains' && type !== 'text') return ok({ [sPath]: new RegExp(escapeRegex(v1), 'i') });

  if (type === 'number') {
    const a = parseNum(v1);
    const b = f.op === 'between' ? parseNum(v2) : 0;
    if (a === null || b === null) return bad('invalid', 'not a number');
    const p = `n.${c}`;
    switch (f.op) {
      case 'eq': return ok({ [p]: a });
      case 'neq': return ok({ [p]: { $ne: a } }); // includes empty cells
      case 'gt': return ok({ [p]: { $gt: a } });
      case 'gte': return ok({ [p]: { $gte: a } });
      case 'lt': return ok({ [p]: { $lt: a } });
      case 'lte': return ok({ [p]: { $lte: a } });
      case 'between': return ok({ [p]: { $gte: Math.min(a, b), $lte: Math.max(a, b) } });
    }
  }

  if (type === 'date') {
    const a = parseDateKey(v1);
    const b = f.op === 'between' ? parseDateKey(v2) : 0;
    if (a === null || b === null) return bad('invalid', 'not a date');
    const p = `d.${c}`;
    switch (f.op) {
      case 'on': return ok({ [p]: a });
      case 'not_on': return ok({ [p]: { $ne: a } });
      case 'before': return ok({ [p]: { $lt: a } });
      case 'after': return ok({ [p]: { $gt: a } });
      case 'between': return ok({ [p]: { $gte: Math.min(a, b), $lte: Math.max(a, b) } });
    }
  }

  // Text: case-insensitive, ignoring surrounding whitespace for whole-value comparisons.
  const e = escapeRegex(v1);
  switch (f.op) {
    case 'contains': return ok({ [sPath]: new RegExp(e, 'i') });
    case 'not_contains': return ok({ [sPath]: { $not: new RegExp(e, 'i') } });
    case 'equals': return ok({ [sPath]: new RegExp(`^\\s*${e}\\s*$`, 'i') });
    case 'not_equals': return ok({ [sPath]: { $not: new RegExp(`^\\s*${e}\\s*$`, 'i') } });
    case 'starts': return ok({ [sPath]: new RegExp(`^\\s*${e}`, 'i') });
    case 'ends': return ok({ [sPath]: new RegExp(`${e}\\s*$`, 'i') });
    case 'in': {
      const items = v1.split(',').map((x) => x.trim()).filter(Boolean).map(escapeRegex);
      if (!items.length) return bad('incomplete', 'enter a value');
      return ok({ [sPath]: new RegExp(`^\\s*(?:${items.join('|')})\\s*$`, 'i') });
    }
    case 'regex': {
      let re;
      try { re = new RegExp(v1, 'i'); } catch { return bad('invalid', 'invalid regex'); }
      return ok({ [sPath]: re });
    }
  }
  return bad('invalid', 'unknown condition');
}

/** Validates and normalises a query request body. Throws with a message on bad input. */
export function normaliseQuery(body = {}) {
  const filters = Array.isArray(body.filters) ? body.filters : [];
  if (filters.length > 50) throw new Error('Too many filters (max 50).');
  const search = String(body.search ?? '');
  if (search.length > 500) throw new Error('Search text too long.');
  const sortCol = Number(body.sort?.col ?? -1);
  const pageSize = Math.min(1000, Math.max(1, Math.floor(Number(body.pageSize) || 50)));
  return {
    filters,
    matchMode: body.matchMode === 'any' ? 'any' : 'all',
    search,
    sort: { col: Number.isInteger(sortCol) ? sortCol : -1, dir: body.sort?.dir === -1 ? -1 : 1 },
    page: Math.max(1, Math.floor(Number(body.page) || 1)),
    pageSize,
  };
}

/** Builds the $match for a dataset plus per-filter results for the UI. */
export function buildMatch(datasetId, types, q) {
  const base = { dataset: datasetId };
  const preds = q.filters
    .filter((f) => f && f.enabled !== false)
    .map((f) => ({ id: f.id, ...buildPredicate(f, types) }));
  const active = preds.filter((p) => p.state === 'ok');

  const clauses = [];
  if (active.length) {
    const qs = active.map((p) => p.query);
    clauses.push(q.matchMode === 'any' ? { $or: qs } : { $and: qs });
  }
  const term = q.search.trim();
  if (term) clauses.push({ search: new RegExp(escapeRegex(term.toLowerCase())) });

  return { base, preds, active, match: clauses.length ? { ...base, $and: clauses } : base };
}

/** Aggregation stages that sort by a column, always putting empty cells last. */
export function sortStages(types, sort) {
  const { col, dir } = sort;
  if (col < 0 || col >= types.length) return [{ $sort: { idx: 1 } }];
  const type = types[col];
  const arr = type === 'number' ? '$n' : type === 'date' ? '$d' : '$s';
  const isEmpty = arr === '$s'
    ? { $eq: [{ $trim: { input: { $ifNull: ['$_k', ''] } } }, ''] }
    : { $eq: [{ $ifNull: ['$_k', null] }, null] };
  return [
    { $addFields: { _k: { $arrayElemAt: [arr, col] } } },
    { $addFields: { _e: isEmpty } },
    { $sort: { _e: 1, _k: dir, idx: 1 } },
  ];
}

// Text columns sort naturally ("Item 2" before "Item 10") and case-insensitively.
export const COLLATION = { locale: 'en', numericOrdering: true, strength: 2 };
