import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDataset, parseCSV, parseNum, parseDateKey, detectDelimiter } from '../src/csv.js';
import { buildPredicate, buildMatch, normaliseQuery } from '../src/query.js';

// First rows of the shampoo share-of-shelf audit file.
const SAMPLE = `audit_id,date,store_id,store_name,store_format,city,region,auditor_name,brand,product_name,sku_code,variant,size_ml,shelf_facings,total_shelf_facings,share_of_shelf_pct,shelf_level,shelf_position,in_stock,out_of_stock_duration_days,shelf_price,promo_price,on_promotion,display_type,planogram_compliant,competitor_brand,notes
AUD00001,2024-02-25,STR8262,Metro Cash & Carry,Wholesale,Surat,West,Anita Patel,Garnier,Garnier Strengthening Shampoo,GAR340STR38,Strengthening,340,2,37,5.41,Eye Level,Left,True,0,336.82,,False,Free Standing Display,True,Head & Shoulders,
AUD00003,2024-02-04,STR2441,BigBazaar,Hypermarket,Mumbai,West,Neha Gupta,Herbal Essences,Herbal Essences Color Protect Shampoo,HER200COL22,Color Protect,200,3,58,5.17,Mid,Center-Right,True,0,493.43,404.27,True,Gondola End,True,Dove,
AUD00012,2024-03-27,STR8919,WholesaleMart,Wholesale,Surat,West,Divya Nair,Pantene,Pantene Color Protect Shampoo,PAN400COL93,Color Protect,400,4,37,10.81,Mid,Right,False,4,602.82,,False,Clip Strip,False,Herbal Essences,
AUD00029,2024-05-12,STR2456,Booker,Wholesale,Bangalore,South,Vikram Rao,L'Oréal,L'Oréal Argan Oil Shampoo,L'O200ARG97,Argan Oil,200,4,24,16.67,Mid,Center,True,0,341.12,,False,Standard Shelf,True,Herbal Essences,
`;

test('parses the audit file and infers column types', () => {
  const { headers, types, rows, delimiter } = buildDataset(SAMPLE);
  assert.equal(delimiter, ',');
  assert.equal(headers.length, 27);
  assert.equal(rows.length, 4);
  const type = (h) => types[headers.indexOf(h)];
  assert.equal(type('date'), 'date');
  assert.equal(type('size_ml'), 'number');
  assert.equal(type('share_of_shelf_pct'), 'number');
  assert.equal(type('promo_price'), 'number'); // mostly blank
  assert.equal(type('in_stock'), 'boolean');
  assert.equal(type('brand'), 'text');
  assert.equal(type('notes'), 'text'); // all blank
  assert.equal(rows[3][headers.indexOf('brand')], "L'Oréal");
});

test('handles quotes, escaped quotes, embedded newlines and CRLF', () => {
  const rows = parseCSV('a,b\r\n"x, y","say ""hi"""\r\n"multi\nline",z\r\n', ',');
  assert.deepEqual(rows, [['a', 'b'], ['x, y', 'say "hi"'], ['multi\nline', 'z']]);
});

test('detects other delimiters and pads short rows', () => {
  assert.equal(detectDelimiter('a;b;c\n1;2;3'), ';');
  assert.equal(detectDelimiter('a\tb\n1\t2'), '\t');
  const ds = buildDataset('a,b,c\n1\n', {});
  assert.deepEqual(ds.rows, [['1', '', '']]);
});

test('dedupes and fills headers', () => {
  const ds = buildDataset('name,,name\n1,2,3');
  assert.deepEqual(ds.headers, ['name', 'Column 2', 'name (2)']);
});

test('number and date parsing', () => {
  assert.equal(parseNum('1,234.5'), 1234.5);
  assert.equal(parseNum('$12'), 12);
  assert.equal(parseNum('12abc'), null);
  assert.equal(parseDateKey('2024-02-05'), 20240205);
  assert.equal(parseDateKey('12345'), null);
});

test('builds Mongo predicates per type', () => {
  const types = ['text', 'number', 'date', 'boolean'];
  assert.deepEqual(buildPredicate({ col: 1, op: 'gt', value: '10' }, types).query, { 'n.1': { $gt: 10 } });
  assert.deepEqual(buildPredicate({ col: 1, op: 'between', value: '9', value2: '3' }, types).query,
    { 'n.1': { $gte: 3, $lte: 9 } });
  assert.deepEqual(buildPredicate({ col: 2, op: 'before', value: '2024-06-01' }, types).query,
    { 'd.2': { $lt: 20240601 } });

  const eq = buildPredicate({ col: 0, op: 'equals', value: "L'Oréal" }, types).query['s.0'];
  assert.ok(eq.test("  l'oréal "));
  assert.ok(!eq.test("L'Oréal Paris"));

  const anyOf = buildPredicate({ col: 0, op: 'in', value: 'Dove, Head & Shoulders' }, types).query['s.0'];
  assert.ok(anyOf.test('Head & Shoulders') && anyOf.test('dove') && !anyOf.test('Pantene'));

  const special = buildPredicate({ col: 0, op: 'contains', value: 'a.b(' }, types).query['s.0'];
  assert.ok(special.test('xa.b(y') && !special.test('axb('));

  assert.ok(buildPredicate({ col: 3, op: 'is_true' }, types).query['s.3'].test('True'));
});

test('reports incomplete and invalid filters instead of applying them', () => {
  const types = ['text', 'number'];
  assert.equal(buildPredicate({ col: 0, op: 'contains', value: '' }, types).state, 'incomplete');
  assert.equal(buildPredicate({ col: 1, op: 'gt', value: 'abc' }, types).state, 'invalid');
  assert.equal(buildPredicate({ col: 0, op: 'regex', value: '(' }, types).state, 'invalid');
  assert.equal(buildPredicate({ col: 9, op: 'contains', value: 'x' }, types).state, 'invalid');
  assert.equal(buildPredicate({ col: 1, op: 'starts', value: 'x' }, types).state, 'invalid');
});

test('combines filters with AND / OR and skips disabled ones', () => {
  const types = ['text', 'number'];
  const filters = [
    { id: 1, col: 0, op: 'contains', value: 'a' },
    { id: 2, col: 1, op: 'gt', value: '5' },
    { id: 3, col: 1, op: 'lt', value: '1', enabled: false },
    { id: 4, col: 1, op: 'gt', value: '' },
  ];
  const all = buildMatch('ds', types, normaliseQuery({ filters }));
  assert.equal(all.match.$and[0].$and.length, 2);
  assert.deepEqual(all.preds.map((p) => p.state), ['ok', 'ok', 'incomplete']);
  const any = buildMatch('ds', types, normaliseQuery({ filters, matchMode: 'any', search: 'X' }));
  assert.equal(any.match.$and[0].$or.length, 2);
  assert.ok(any.match.$and[1].search.test('xyz'));
});
