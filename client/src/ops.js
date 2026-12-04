// Filter conditions per column type. Keys must match server/src/query.js.
export const OPS = {
  text: [
    ['contains', 'contains'],
    ['not_contains', 'does not contain'],
    ['equals', 'equals'],
    ['not_equals', 'does not equal'],
    ['starts', 'starts with'],
    ['ends', 'ends with'],
    ['in', 'is any of (comma-separated)'],
    ['regex', 'matches regex'],
    ['empty', 'is empty'],
    ['not_empty', 'is not empty'],
  ],
  number: [
    ['eq', '='], ['neq', '≠'], ['gt', '>'], ['gte', '≥'], ['lt', '<'], ['lte', '≤'],
    ['between', 'between'],
    ['contains', 'contains text'],
    ['empty', 'is empty'], ['not_empty', 'is not empty'],
  ],
  date: [
    ['on', 'is on'], ['not_on', 'is not on'], ['before', 'is before'], ['after', 'is after'],
    ['between', 'is between'],
    ['contains', 'contains text'],
    ['empty', 'is empty'], ['not_empty', 'is not empty'],
  ],
  boolean: [
    ['is_true', 'is true'], ['is_false', 'is false'],
    ['empty', 'is empty'], ['not_empty', 'is not empty'],
  ],
};

export const NO_VALUE_OPS = new Set(['empty', 'not_empty', 'is_true', 'is_false']);
export const SUGGEST_OPS = new Set(['contains', 'not_contains', 'equals', 'not_equals', 'starts']);
export const TYPE_LABEL = { text: 'Aa', number: '#', date: 'date', boolean: 'T/F' };
