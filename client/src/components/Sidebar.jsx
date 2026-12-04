const fmtDate = (iso) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function Sidebar({ datasets, currentId, onOpen, onDelete }) {
  return (
    <aside className="sidebar">
      <h2>Saved files</h2>
      {datasets.length === 0 && <p className="muted small">Files you upload are saved here.</p>}
      <ul>
        {datasets.map((d) => (
          <li key={d._id} className={d._id === currentId ? 'active' : ''}>
            <button type="button" className="ds-open" onClick={() => onOpen(d)} title={d.name}>
              <span className="ds-name">{d.name}</span>
              <span className="ds-meta">
                {d.rowCount.toLocaleString()} rows · {fmtDate(d.createdAt)}
              </span>
            </button>
            <button
              type="button"
              className="ds-delete"
              onClick={() => onDelete(d)}
              title={`Delete ${d.name}`}
              aria-label={`Delete ${d.name}`}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
