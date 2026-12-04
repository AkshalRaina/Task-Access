const SIZES = [25, 50, 100, 250, 1000];

export default function Pager({ page, pageSize, total, onPage, onPageSize }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const start = total ? (page - 1) * pageSize + 1 : 0;
  const end = Math.min(total, page * pageSize);

  return (
    <div className="pager">
      <button type="button" className="btn" disabled={page <= 1} onClick={() => onPage(1)} aria-label="First page">«</button>
      <button type="button" className="btn" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">‹</button>
      <span className="info">
        Page {page} of {pages.toLocaleString()} · rows {start.toLocaleString()}–{end.toLocaleString()}
      </span>
      <button type="button" className="btn" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">›</button>
      <button type="button" className="btn" disabled={page >= pages} onClick={() => onPage(pages)} aria-label="Last page">»</button>
      <div className="spacer" />
      <label className="muted">
        Rows per page{' '}
        <select value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
          {SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
    </div>
  );
}
