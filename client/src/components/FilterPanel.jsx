import FilterRow from './FilterRow.jsx';

export default function FilterPanel({
  filters, headers, types, matchMode, statsById, suggestions, focusId,
  onMatchMode, onAdd, onUpdate, onRemove, onClear,
}) {
  const activeCount = filters.filter((f) => statsById.get(f.id)?.state === 'ok').length;

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>
          Filters {activeCount > 0 && <span className="badge">{activeCount} active</span>}
        </h2>
        <label className="match">
          Show rows matching
          <select value={matchMode} onChange={(e) => onMatchMode(e.target.value)}>
            <option value="all">all filters (AND)</option>
            <option value="any">any filter (OR)</option>
          </select>
        </label>
        <div className="spacer" />
        <button type="button" className="btn primary" onClick={() => onAdd(0)}>+ Add filter</button>
        <button type="button" className="btn" onClick={onClear} disabled={!filters.length}>Clear all</button>
      </div>

      {filters.length === 0 ? (
        <p className="muted no-filters">
          No filters yet. Add one, or click ▾ on a column header.
        </p>
      ) : (
        <div className="filter-list">
          {filters.map((f, i) => (
            <FilterRow
              key={f.id}
              filter={f}
              conjunction={i === 0 ? 'where' : matchMode === 'all' ? 'and' : 'or'}
              headers={headers}
              types={types}
              stat={statsById.get(f.id)}
              suggestions={suggestions[f.col]}
              autoFocus={f.id === focusId}
              onChange={(patch) => onUpdate(f.id, patch)}
              onRemove={() => onRemove(f.id)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
