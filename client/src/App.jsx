import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { OPS } from './ops.js';
import Sidebar from './components/Sidebar.jsx';
import UploadPanel from './components/UploadPanel.jsx';
import FilterPanel from './components/FilterPanel.jsx';
import DataTable from './components/DataTable.jsx';
import Pager from './components/Pager.jsx';


//The custom hook useDebounced(value, 200) waits 200 ms 
// after the user stops typing before sending a query, instead of sending one request per key press.
function useDebounced(value, ms) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

// use memo - building queryBody only when its inputs change, statsById, filteredCols

//Component tree: App holds all the state and passes it down to Sidebar, UploadPanel, FilterPanel → FilterRow, DataTable and Pager.
// Props down, callbacks up: children don't change data themselves. They call functions like onOpen, onDelete and onChange that App passes in.
// Why state lives in App: the filters, search, sort and page all feed one server query, so they need to be in one place ("lifting state up").

const fmt = (n) => n.toLocaleString();

export default function App() {
  const [datasets, setDatasets] = useState([]);
  const [current, setCurrent] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const [filters, setFilters] = useState([]);
  const [matchMode, setMatchMode] = useState('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ col: -1, dir: 1 });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState({});
  const requestedSuggestions = useRef(new Set());
  const nextFilterId = useRef(1);
  const [focusId, setFocusId] = useState(null);

  const refreshList = useCallback(
    () => api.list().then(setDatasets).catch((e) => setError(e.message)),
    [],
  );
  useEffect(() => { refreshList(); }, [refreshList]);

  function openDataset(meta) {
    setCurrent(meta);
    setFilters([]);
    setMatchMode('all');
    setSearch('');
    setSort({ col: -1, dir: 1 });
    setPage(1);
    setResult(null);
    setSuggestions({});
    requestedSuggestions.current = new Set();
    setError('');
  }

  async function handleUpload(file, options) {
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const meta = await api.upload(file, options);
      await refreshList();
      openDataset(meta);
    } catch (e) {
      setError(`Upload failed: ${e.message}`);
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(ds) {
    if (!window.confirm(`Delete "${ds.name}" and all its rows?`)) return;
    try {
      await api.remove(ds._id);
      if (current?._id === ds._id) { setCurrent(null); setResult(null); }
      refreshList();
    } catch (e) {
      setError(e.message);
    }
  }
  //When the query changes, the previous request is aborted.
  //  Without this, an old, slower response could arrive last and overwrite newer
  //  results (a race condition).
  /*
  Typing in a filter, changing the search, clicking a column header or changing
  the page updates one piece of state in App:
  filters, matchMode, search, sort, page or pageSize.

  */

  // ----- Server query (debounced so typing in a filter doesn't fire a request per key) -----
  const queryBody = useMemo(
    () => ({ filters, matchMode, search, sort, page, pageSize }),
    [filters, matchMode, search, sort, page, pageSize],
  );

  //Wait until typing stops, then send request
  const debouncedBody = useDebounced(queryBody, 200);

  // Send it and cancel the previous one
  useEffect(() => {
    if (!current) return undefined;
    const ctl = new AbortController();
    setLoading(true);
    api.query(current._id, debouncedBody, ctl.signal)
      .then((res) => {
        setResult(res);
        if (res.page !== debouncedBody.page) setPage(res.page);
        setError('');
      })
      .catch((e) => { if (e.name !== 'AbortError') setError(e.message); })
      .finally(() => { if (!ctl.signal.aborted) setLoading(false); });
    return () => ctl.abort(); // cleanup: cancel if the query changes again
  }, [current, debouncedBody]);

  // ----- Value suggestions for text filters -----
  useEffect(() => {
    if (!current) return;
    for (const f of filters) {
      if (current.types[f.col] !== 'text' || requestedSuggestions.current.has(f.col)) continue;
      requestedSuggestions.current.add(f.col);
      api.values(current._id, f.col)
        .then(({ values }) => setSuggestions((s) => ({ ...s, [f.col]: values })))
        .catch(() => { });
    }
  }, [filters, current]);

  // ----- Filter management -----
  const changeFilters = (fn) => { setFilters(fn); setPage(1); };

  function addFilter(col = 0) {
    const type = current.types[col];
    const f = { id: nextFilterId.current++, col, op: OPS[type][0][0], value: '', value2: '', enabled: true };
    changeFilters((fs) => [...fs, f]);
    setFocusId(f.id);
  }
  const updateFilter = (id, patch) => changeFilters((fs) => fs.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const removeFilter = (id) => changeFilters((fs) => fs.filter((f) => f.id !== id));
  const clearFilters = () => changeFilters([]);

  function cycleSort(col) {
    setSort((s) => {
      if (s.col !== col) return { col, dir: 1 };
      if (s.dir === 1) return { col, dir: -1 };
      return { col: -1, dir: 1 };
    });
    setPage(1);
  }

  async function handleExport() {
    try {
      const blob = await api.exportCsv(current._id, { filters, matchMode, search, sort });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${current.name.replace(/\.[^.]+$/, '') || 'data'}-filtered.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(`Export failed: ${e.message}`);
    }
  }

  // Dropping a file anywhere on the page uploads it.
  const [dragging, setDragging] = useState(false);
  const uploadOptions = useRef({ hasHeader: true, delimiter: 'auto' });
  const setUploadOptions = useCallback((o) => { uploadOptions.current = o; }, []);
  useEffect(() => {
    let depth = 0;
    const enter = (e) => { e.preventDefault(); depth++; setDragging(true); };
    const leave = () => { if (--depth <= 0) { depth = 0; setDragging(false); } };
    const over = (e) => e.preventDefault();
    const drop = (e) => {
      e.preventDefault();
      depth = 0;
      setDragging(false);
      handleUpload(e.dataTransfer.files[0], uploadOptions.current);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  });

  const statsById = useMemo(
    () => new Map((result?.filterStats || []).map((s) => [s.id, s])),
    [result],
  );
  const filteredCols = useMemo(
    () => new Set(filters.filter((f) => statsById.get(f.id)?.state === 'ok').map((f) => f.col)),
    [filters, statsById],
  );
  const total = result?.total ?? 0;
  const hidden = current ? current.rowCount - total : 0;

  return (
    <div className={dragging ? 'app dragging' : 'app'}>
      <header className="topbar">
        <h1>CSV Viewer</h1>
        {current && (
          <span className="file-info">
            {current.name} · {fmt(current.rowCount)} rows · {current.headers.length} columns
          </span>
        )}
      </header>

      <div className="layout">
        <Sidebar
          datasets={datasets}
          currentId={current?._id}
          onOpen={openDataset}
          onDelete={handleDelete}
        />

        <main>
          <UploadPanel
            compact={!!current}
            uploading={uploading}
            onUpload={handleUpload}
            onOptionsChange={setUploadOptions}
          />
          {error && <p className="error" role="alert">{error}</p>}

          {current && (
            <>
              <FilterPanel
                filters={filters}
                headers={current.headers}
                types={current.types}
                matchMode={matchMode}
                statsById={statsById}
                suggestions={suggestions}
                focusId={focusId}
                onMatchMode={(m) => { setMatchMode(m); setPage(1); }}
                onAdd={addFilter}
                onUpdate={updateFilter}
                onRemove={removeFilter}
                onClear={clearFilters}
              />

              <div className="toolbar">
                <input
                  type="search"
                  className="search"
                  placeholder="Search all columns…"
                  aria-label="Search all columns"
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                />
                <span className="stats">
                  {result && (
                    <>Showing <strong>{fmt(total)}</strong> of {fmt(current.rowCount)} rows
                      {hidden > 0 && ` (${fmt(hidden)} hidden)`}</>
                  )}
                </span>
                {loading && <span className="spinner" aria-label="Loading" />}
                <div className="spacer" />
                <button className="btn" type="button" onClick={handleExport} disabled={!total}>
                  Export filtered CSV
                </button>
              </div>

              <DataTable
                headers={current.headers}
                types={current.types}
                rows={result?.rows || []}
                sort={sort}
                filteredCols={filteredCols}
                loading={loading}
                ready={!!result}
                onSort={cycleSort}
                onAddFilter={addFilter}
              />

              <Pager
                page={result?.page ?? page}
                pageSize={pageSize}
                total={total}
                onPage={setPage}
                onPageSize={(n) => { setPageSize(n); setPage(1); }}
              />
            </>
          )}
        </main>
      </div>
    </div>
  );
}
