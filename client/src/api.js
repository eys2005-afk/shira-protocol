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

const send = (url, method, body) =>
  fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  }).then(json);

export const api = {
  health: () => fetch('/api/health').then(json),

  // ── תיקים ──
  listCases: () => fetch('/api/cases').then(json),
  getCase: (id) => fetch(`/api/cases/${id}`).then(json),
  createCase: (body) => send('/api/cases', 'POST', body),
  updateCase: (id, body) => send(`/api/cases/${id}`, 'PUT', body),
  deleteCase: (id) => fetch(`/api/cases/${id}`, { method: 'DELETE' }).then(json),

  uploadDocuments: (id, formData) =>
    fetch(`/api/cases/${id}/documents`, { method: 'POST', body: formData }).then(json),
  documentText: (id, docId) => fetch(`/api/cases/${id}/documents/${docId}/text`).then(json),
  deleteDocument: (id, docId) =>
    fetch(`/api/cases/${id}/documents/${docId}`, { method: 'DELETE' }).then(json),

  briefPreview: (id) => fetch(`/api/cases/${id}/brief/preview`).then(json),
  generateBrief: (id, budgetTokens) => send(`/api/cases/${id}/brief`, 'POST', { budgetTokens }),
  briefUrl: (id) => `/api/cases/${id}/brief.docx`,

  // ── דיונים ──
  listSessions: (caseId) =>
    fetch('/api/sessions' + (caseId ? `?caseId=${caseId}` : '')).then(json),
  getSession: (id) => fetch(`/api/sessions/${id}`).then(json),
  createSession: (formData) => fetch('/api/sessions', { method: 'POST', body: formData }).then(json),
  updateSession: (id, body) => send(`/api/sessions/${id}`, 'PUT', body),
  reprocess: (id, provider) => send(`/api/sessions/${id}/reprocess`, 'POST', { provider }),
  deleteSession: (id) => fetch(`/api/sessions/${id}`, { method: 'DELETE' }).then(json),
  audioUrl: (id) => `/api/sessions/${id}/audio`,
  exportUrl: (id) => `/api/sessions/${id}/export.docx`,

  // ── החלטות ──
  draftDecision: (id, body) => send(`/api/sessions/${id}/decision`, 'POST', body),
  reviseDecision: (id, note) => send(`/api/sessions/${id}/decision/revise`, 'POST', { note }),
  decisionUrl: (id) => `/api/sessions/${id}/decision.docx`,

  // ── משימות ──
  listTasks: (params = {}) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
    return fetch('/api/tasks' + (q ? `?${q}` : '')).then(json);
  },
  createTask: (body) => send('/api/tasks', 'POST', body),
  updateTask: (id, body) => send(`/api/tasks/${id}`, 'PUT', body),
  deleteTask: (id) => fetch(`/api/tasks/${id}`, { method: 'DELETE' }).then(json),
  extractTasks: (sessionId) => send(`/api/sessions/${sessionId}/tasks/extract`, 'POST'),

  // ── עלויות ──
  usage: () => fetch('/api/usage').then(json),
};

/** תצוגת דולרים אחידה — סכומים קטנים מאבדים משמעות בעיגול לשתי ספרות. */
export function money(value) {
  const n = Number(value) || 0;
  if (n === 0) return '$0';
  if (n < 0.01) return '$' + n.toFixed(4);
  if (n < 1) return '$' + n.toFixed(3);
  return '$' + n.toFixed(2);
}

export function formatDate(value) {
  if (!value) return '';
  try {
    return new Date(value).toLocaleDateString('he-IL');
  } catch {
    return value;
  }
}
