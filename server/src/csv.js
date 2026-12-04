// CSV parsing and column type inference. No database code here, so it is easy to unit-test.

//parses the file, detects delimiter and column types, converts numbers and dates
export function detectDelimiter(text) {
  const sample = text.slice(0, 20000);
  const counts = { ',': 0, ';': 0, '\t': 0, '|': 0 };
  let inQuotes = false;
  let lines = 0;
  for (let i = 0; i < sample.length && lines < 10; i++) {
    const ch = sample[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch === '\n') lines++;
    else if (!inQuotes && ch in counts) counts[ch]++;
  }
  let best = ',';
  for (const d of Object.keys(counts)) if (counts[d] > counts[best]) best = d;
  return best;
}

// RFC 4180-style: quoted fields, "" escapes, newlines inside quotes, CRLF / LF / CR line endings.
export function parseCSV(text, delim) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
      continue;
    }
    if (c === '"' && field === '') inQuotes = true;
    else if (c === delim) { row.push(field); field = ''; }
    else if (c === '\r' || c === '\n') {
      row.push(field); rows.push(row); row = []; field = '';
      if (c === '\r' && text[i + 1] === '\n') i++;
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ''));
}

export function parseNum(s) {
  s = String(s ?? '').trim();
  if (!s) return null;
  let t = s.replace(/^([-+]?)[$€£¥₹]\s?/, '$1').replace(/%$/, '');
  if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return null;
  return parseFloat(t);
}

// Returns a sortable day key (yyyymmdd as a number) or null.
export function parseDateKey(s) {
  s = String(s ?? '').trim();
  if (!s) return null;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
  if (iso) {
    const y = +iso[1], m = +iso[2], d = +iso[3];
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    return y * 10000 + m * 100 + d;
  }
  if (/^[-+]?[\d.,]+$/.test(s)) return null; // plain numbers are not dates
  if (!/[/-]|\b[a-z]{3,}\b/i.test(s)) return null;
  const t = Date.parse(s);
  if (Number.isNaN(t)) return null;
  const d = new Date(t);
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

export const TRUE_RE = /^\s*(true|yes|y)\s*$/i;
export const FALSE_RE = /^\s*(false|no|n)\s*$/i;

export function inferType(values) {
  let nonEmpty = 0, nums = 0, dates = 0, bools = 0;
  for (const v of values) {
    if (!v.trim()) continue;
    nonEmpty++;
    if (TRUE_RE.test(v) || FALSE_RE.test(v)) bools++;
    else if (parseNum(v) !== null) nums++;
    else if (parseDateKey(v) !== null) dates++;
  }
  if (nonEmpty === 0) return 'text';
  if (bools === nonEmpty) return 'boolean';
  if (nums === nonEmpty) return 'number';
  if (dates === nonEmpty) return 'date';
  return 'text';
}

export const DELIMITER_NAMES = { ',': 'comma', ';': 'semicolon', '\t': 'tab', '|': 'pipe' };

/**
 * Turn raw CSV text into headers, column types and rows of strings.
 * options.delimiter: 'auto' | ',' | ';' | 'tab' | '|'
 */
export function buildDataset(rawText, { hasHeader = true, delimiter = 'auto' } = {}) {
  const text = rawText.replace(/^﻿/, '');
  const delim = delimiter === 'auto' ? detectDelimiter(text) : delimiter === 'tab' ? '\t' : delimiter;
  if (!(delim in DELIMITER_NAMES)) throw new Error('Unsupported delimiter');

  const parsed = parseCSV(text, delim);
  if (!parsed.length) throw new Error('The file is empty.');

  const width = parsed.reduce((m, r) => Math.max(m, r.length), 0);
  const rawHeaders = hasHeader ? parsed[0] : [];
  const body = hasHeader ? parsed.slice(1) : parsed;

  const seen = new Map();
  const headers = Array.from({ length: width }, (_, i) => {
    const h = (rawHeaders[i] || '').trim() || `Column ${i + 1}`;
    const count = seen.get(h) || 0;
    seen.set(h, count + 1);
    return count ? `${h} (${count + 1})` : h;
  });

  const rows = body.map((r) => (r.length < width ? r.concat(Array(width - r.length).fill('')) : r));
  const types = headers.map((_, c) => inferType(rows.map((r) => r[c])));
  return { headers, types, rows, delimiter: delim };
}
