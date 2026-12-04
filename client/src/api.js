async function request(path, options = {}) {
  const res = await fetch(`/api${path}`, options);
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try { message = (await res.json()).error || message; } catch { /* not JSON */ }
    throw new Error(message);
  }
  return res;
}

const json = (body) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export const api = {
  list: () => request('/datasets').then((r) => r.json()),
  remove: (id) => request(`/datasets/${id}`, { method: 'DELETE' }),
  upload(file, { hasHeader, delimiter }) {
    const form = new FormData();
    form.append('file', file);
    form.append('hasHeader', String(hasHeader));
    form.append('delimiter', delimiter);
    return request('/datasets', { method: 'POST', body: form }).then((r) => r.json());
  },
  query: (id, body, signal) => request(`/datasets/${id}/query`, { ...json(body), signal }).then((r) => r.json()),
  values: (id, col) => request(`/datasets/${id}/columns/${col}/values`).then((r) => r.json()),
  exportCsv: (id, body) => request(`/datasets/${id}/export`, json(body)).then((r) => r.blob()),
};
