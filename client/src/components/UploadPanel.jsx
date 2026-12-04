import { useEffect, useRef, useState } from 'react';

export default function UploadPanel({ compact, uploading, onUpload, onOptionsChange }) {
  const inputRef = useRef(null);
  const [hasHeader, setHasHeader] = useState(true);
  const [delimiter, setDelimiter] = useState('auto');

  useEffect(() => { onOptionsChange({ hasHeader, delimiter }); }, [hasHeader, delimiter, onOptionsChange]);

  return (
    <section className={compact ? 'dropzone compact' : 'dropzone'} aria-label="Upload CSV">
      <input
        ref={inputRef}
        type="file"
        accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
        hidden
        onChange={(e) => { onUpload(e.target.files[0], { hasHeader, delimiter }); e.target.value = ''; }}
      />
      <p className="big">
        {uploading ? (
          <strong>Uploading and importing…</strong>
        ) : (
          <>
            <strong className="hint">Drop a CSV file anywhere, or </strong>
            <button type="button" className="link" onClick={() => inputRef.current.click()}>
              {compact ? 'Upload another file' : 'choose a file'}
            </button>
          </>
        )}
      </p>
      <div className="options">
        <label>
          <input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} />
          First row is a header
        </label>
        <label>
          Delimiter
          <select value={delimiter} onChange={(e) => setDelimiter(e.target.value)}>
            <option value="auto">Auto-detect</option>
            <option value=",">Comma ( , )</option>
            <option value=";">Semicolon ( ; )</option>
            <option value="tab">Tab</option>
            <option value="|">Pipe ( | )</option>
          </select>
        </label>
      </div>
    </section>
  );
}
