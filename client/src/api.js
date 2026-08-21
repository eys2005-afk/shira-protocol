async function json(res) {
  if (!res.ok) {
    let msg = 'שגיאת שרת';
    try {
      msg = (await res.json()).error || msg;
    } catch {}
    throw new Error(msg);
  }
  return res.json();
}

export const api = {
  health: () => fetch('/api/health').then(json),
  listSessions: () => fetch('/api/sessions').then(json),
  getSession: (id) => fetch(`/api/sessions/${id}`).then(json),
  createSession: (formData) => fetch('/api/sessions', { method: 'POST', body: formData }).then(json),
  updateSession: (id, body) =>
    fetch(`/api/sessions/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(json),
  reprocess: (id, provider) =>
    fetch(`/api/sessions/${id}/reprocess`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider }),
    }).then(json),
  deleteSession: (id) => fetch(`/api/sessions/${id}`, { method: 'DELETE' }).then(json),
  audioUrl: (id) => `/api/sessions/${id}/audio`,
  exportUrl: (id) => `/api/sessions/${id}/export.docx`,
};
