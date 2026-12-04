import { useId } from 'react';
import { OPS, NO_VALUE_OPS, SUGGEST_OPS, TYPE_LABEL } from '../ops.js';

/*








*/


function statusOf(filter, stat) {
  if (!filter.enabled) return { cls: '', text: 'disabled' };
  if (!stat) return { cls: '', text: '' };
  if (stat.state === 'ok') return { cls: '', text: `${stat.hits.toLocaleString()} match${stat.hits === 1 ? '' : 'es'}` };
  return { cls: stat.state, text: stat.msg };
}

export default function FilterRow({
  filter: f, conjunction, headers, types, stat, suggestions, autoFocus, onChange, onRemove,
}) {
  const listId = useId();
  const type = types[f.col];
  const needsValue = !NO_VALUE_OPS.has(f.op);
  const isRange = f.op === 'between';
  const inputType = type === 'date' && f.op !== 'contains' ? 'date' : 'text';
  const showSuggestions = type === 'text' && SUGGEST_OPS.has(f.op) && suggestions?.length > 0;
  const status = statusOf(f, stat);

  function changeColumn(col) {
    const newType = types[col];
    const keepOp = OPS[newType].some(([k]) => k === f.op);
    onChange({
      col,
      op: keepOp ? f.op : OPS[newType][0][0],
      ...(newType !== type ? { value: '', value2: '' } : {}),
    });
  }

  const placeholder = isRange ? 'from' : f.op === 'in' ? 'a, b, c' : f.op === 'regex' ? '^pattern$' : 'value';

  return (
    <div className={`filter-row ${f.enabled ? '' : 'disabled'} ${status.cls}`}>
      <label className="toggle" title="Enable / disable this filter">
        <input type="checkbox" checked={f.enabled} onChange={(e) => onChange({ enabled: e.target.checked })} />
      </label>
      <span className="conj">{conjunction}</span>

      <select className="col" aria-label="Column" value={f.col} onChange={(e) => changeColumn(Number(e.target.value))}>
        {headers.map((h, i) => (
          <option key={i} value={i}>{h}  ({TYPE_LABEL[types[i]]})</option>
        ))}
      </select>

      <select className="op" aria-label="Condition" value={f.op} onChange={(e) => onChange({ op: e.target.value })}>
        {OPS[type].map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </select>

      {needsValue && (
        <input
          className="val"
          type={inputType}
          inputMode={type === 'number' && f.op !== 'contains' ? 'decimal' : undefined}
          placeholder={placeholder}
          aria-label={placeholder}
          value={f.value}
          list={showSuggestions ? listId : undefined}
          autoFocus={autoFocus}
          onChange={(e) => onChange({ value: e.target.value })}
        />
      )}
      {needsValue && isRange && (
        <>
          <span className="and">and</span>
          <input
            className="val"
            type={inputType}
            inputMode={type === 'number' ? 'decimal' : undefined}
            placeholder="to"
            aria-label="to"
            value={f.value2}
            onChange={(e) => onChange({ value2: e.target.value })}
          />
        </>
      )}
      {showSuggestions && (
        <datalist id={listId}>
          {suggestions.map((v) => <option key={v} value={v} />)}
        </datalist>
      )}

      <span className="status">{status.text}</span>
      <button type="button" className="remove" onClick={onRemove} title="Remove filter" aria-label="Remove filter">×</button>
    </div>
  );
}
