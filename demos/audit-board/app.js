const STORAGE_KEY = 'audit_board_mock_notes_v1';
const VALID_STATUSES = ['open', 'mitigated', 'accepted'];
const VALID_SEVERITIES = ['low', 'medium', 'high'];
const SLUG_RE = /^[a-z0-9-]+$/;

const listEl = document.getElementById('notes-list');
const formEl = document.getElementById('note-form');
const statusFilter = document.getElementById('filter-status');
const severityFilter = document.getElementById('filter-severity');
const refreshBtn = document.getElementById('refresh-btn');
const inspectorMeta = document.getElementById('inspector-meta');
const inspectorBody = document.getElementById('inspector-body');

function seedNotes() {
  return [
    { id: 1, slug: 'atomic-token-redeem', title: 'Use conditional UPDATE ... RETURNING for single-use tokens', status: 'mitigated', severity: 'high', created_at: new Date().toISOString() },
    { id: 2, slug: 'dup-slug-conflict', title: 'Map PostgreSQL 23505 unique violations to 409 Conflict', status: 'open', severity: 'medium', created_at: new Date().toISOString() },
  ];
}

function readStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seeded = seedNotes();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    return JSON.parse(raw);
  } catch {
    return seedNotes();
  }
}

function writeStore(notes) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
}

function renderInspector(method, url, status, statusText, data) {
  inspectorMeta.textContent = `${method} ${url} -> ${status} ${statusText} (mocked in-browser)`;
  inspectorBody.textContent = JSON.stringify(data, null, 2);
}

async function api(method, url, body) {
  const notes = readStore();
  const parsedUrl = new URL(url, window.location.origin);
  const pathname = parsedUrl.pathname;

  if (method === 'GET' && pathname === '/api/notes') {
    const status = parsedUrl.searchParams.get('status');
    const severity = parsedUrl.searchParams.get('severity');
    if ((status && !VALID_STATUSES.includes(status)) || (severity && !VALID_SEVERITIES.includes(severity))) {
      const data = { error: 'Invalid filter parameter' };
      renderInspector(method, url, 400, 'Bad Request', data);
      return { ok: false, status: 400, data };
    }
    const filtered = notes
      .filter((n) => (!status || n.status === status) && (!severity || n.severity === severity))
      .sort((a, b) => b.id - a.id);
    renderInspector(method, url, 200, 'OK', filtered);
    return { ok: true, status: 200, data: filtered };
  }

  if (method === 'POST' && pathname === '/api/notes') {
    const slug = String(body?.slug ?? '').trim();
    const title = String(body?.title ?? '').trim();
    const severity = VALID_SEVERITIES.includes(body?.severity) ? body.severity : 'medium';
    const issues = [];
    if (slug.length < 2 || slug.length > 64 || !SLUG_RE.test(slug)) {
      issues.push({ path: 'slug', message: 'slug must be lowercase letters, numbers, and hyphens' });
    }
    if (title.length < 3 || title.length > 160) {
      issues.push({ path: 'title', message: 'title must be 3-160 characters' });
    }
    if (issues.length) {
      const data = { error: 'Validation failed', issues };
      renderInspector(method, url, 400, 'Bad Request', data);
      return { ok: false, status: 400, data };
    }
    if (notes.some((n) => n.slug === slug)) {
      const data = { error: 'A note with that slug already exists' };
      renderInspector(method, url, 409, 'Conflict', data);
      return { ok: false, status: 409, data };
    }
    const nextId = notes.reduce((max, n) => Math.max(max, n.id), 0) + 1;
    const created = { id: nextId, slug, title, status: 'open', severity, created_at: new Date().toISOString() };
    notes.unshift(created);
    writeStore(notes);
    renderInspector(method, url, 201, 'Created', created);
    return { ok: true, status: 201, data: created };
  }

  const idMatch = pathname.match(/^\/api\/notes\/(\d+)$/);
  if (method === 'PATCH' && idMatch) {
    const id = Number(idMatch[1]);
    const nextStatus = body?.status;
    if (!VALID_STATUSES.includes(nextStatus)) {
      const data = { error: 'Invalid id or status' };
      renderInspector(method, url, 400, 'Bad Request', data);
      return { ok: false, status: 400, data };
    }
    const target = notes.find((n) => n.id === id);
    if (!target) {
      const data = { error: 'Note not found' };
      renderInspector(method, url, 404, 'Not Found', data);
      return { ok: false, status: 404, data };
    }
    target.status = nextStatus;
    writeStore(notes);
    renderInspector(method, url, 200, 'OK', target);
    return { ok: true, status: 200, data: target };
  }

  if (method === 'DELETE' && idMatch) {
    const id = Number(idMatch[1]);
    const idx = notes.findIndex((n) => n.id === id);
    if (idx === -1) {
      const data = { error: 'Note not found' };
      renderInspector(method, url, 404, 'Not Found', data);
      return { ok: false, status: 404, data };
    }
    notes.splice(idx, 1);
    writeStore(notes);
    renderInspector(method, url, 204, 'No Content', null);
    return { ok: true, status: 204, data: null };
  }

  const data = { error: 'Not Found' };
  renderInspector(method, url, 404, 'Not Found', data);
  return { ok: false, status: 404, data };
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

async function loadNotes() {
  const params = new URLSearchParams();
  if (statusFilter.value) params.set('status', statusFilter.value);
  if (severityFilter.value) params.set('severity', severityFilter.value);
  const query = params.toString();
  const { ok, data } = await api('GET', `/api/notes${query ? `?${query}` : ''}`);
  if (!ok || !Array.isArray(data)) {
    listEl.innerHTML = '<p class="meta">Could not load notes.</p>';
    return;
  }
  if (!data.length) {
    listEl.innerHTML = '<p class="meta">No notes match the current filter.</p>';
    return;
  }
  listEl.innerHTML = data.map((n) => `
    <div class="note">
      <div>
        <strong>${escapeHtml(n.title)}</strong>
        <div class="meta">${escapeHtml(n.slug)} &middot; ${escapeHtml(n.severity)} &middot; ${escapeHtml(n.status)}</div>
      </div>
      <div style="display:flex; gap:0.4rem;">
        <select data-id="${n.id}" class="status-select">
          <option value="open" ${n.status === 'open' ? 'selected' : ''}>open</option>
          <option value="mitigated" ${n.status === 'mitigated' ? 'selected' : ''}>mitigated</option>
          <option value="accepted" ${n.status === 'accepted' ? 'selected' : ''}>accepted</option>
        </select>
        <button data-delete="${n.id}" type="button">Delete</button>
      </div>
    </div>`).join('');
}

formEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(formEl);
  const { ok } = await api('POST', '/api/notes', {
    slug: fd.get('slug'),
    title: fd.get('title'),
    severity: fd.get('severity'),
  });
  if (ok) {
    formEl.reset();
    await loadNotes();
  }
});

listEl.addEventListener('change', async (e) => {
  if (!e.target.classList.contains('status-select')) return;
  await api('PATCH', `/api/notes/${e.target.dataset.id}`, { status: e.target.value });
  await loadNotes();
});

listEl.addEventListener('click', async (e) => {
  const id = e.target.dataset.delete;
  if (!id) return;
  await api('DELETE', `/api/notes/${id}`);
  await loadNotes();
});

statusFilter.addEventListener('change', loadNotes);
severityFilter.addEventListener('change', loadNotes);
refreshBtn.addEventListener('click', loadNotes);

loadNotes();
