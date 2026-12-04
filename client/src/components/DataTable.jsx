import { TYPE_LABEL } from '../ops.js';

export default function DataTable({
  headers, types, rows, sort, filteredCols, loading, ready, onSort, onAddFilter,
}) {
  return (
    <div className={loading ? 'table-wrap loading' : 'table-wrap'}>
      <table>
        <thead>
          <tr>
            <th className="rownum">#</th>
            {headers.map((h, c) => {
              const sorted = sort.col === c;
              return (
                <th
                  key={c}
                  className={`sortable ${filteredCols.has(c) ? 'filtered' : ''}`}
                  title={`${h}: click to sort`}
                  aria-sort={sorted ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}
                  onClick={() => onSort(c)}
                >
                  <div className="th-inner">
                    <span>{h}</span>
                    <span className="type">{TYPE_LABEL[types[c]]}</span>
                    <span className="sort">{sorted ? (sort.dir === 1 ? '▲' : '▼') : ''}</span>
                    <button
                      type="button"
                      className="funnel"
                      title={`Add filter on "${h}"`}
                      aria-label={`Add filter on ${h}`}
                      onClick={(e) => { e.stopPropagation(); onAddFilter(c); }}
                    >
                      ▾
                    </button>
                  </div>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.idx}>
              <td className="rownum">{r.idx + 1}</td>
              {r.s.map((v, c) => {
                if (!v || !v.trim()) return <td key={c} className="empty-cell" />;
                return (
                  <td key={c} className={types[c] === 'number' ? 'num' : undefined} title={v.length > 40 ? v : undefined}>
                    {v}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {ready && rows.length === 0 && <div className="empty">No rows match the current filters.</div>}
    </div>
  );
}
