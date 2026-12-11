import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import worker from '../src/index.js';

const sessionSecret = 'test-only-session-secret-that-is-long-enough';
const adminPassword = 'correct-test-password';

function base64Url(value) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function tokenFor({ db, expired = false, rowExpiresAt, tamper = false } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const sid = base64Url(webcrypto.getRandomValues(new Uint8Array(32)));
  const exp = expired ? now - 1 : now + 28800;
  const payload = base64Url(JSON.stringify({ sid, iat: expired ? now - 28801 : now, exp }));
  const key = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(sessionSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = base64Url(await webcrypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)));
  if (db && !expired && !tamper) {
    const hash = base64Url(await webcrypto.subtle.sign('HMAC', key, new TextEncoder().encode(`session:${sid}`)));
    for (const target of Array.isArray(db) ? db : [db]) target.seedSession(hash, rowExpiresAt ?? exp);
  }
  return tamper ? `${payload}.${signature.slice(0, -1)}x` : `${payload}.${signature}`;
}

function createDb({ storedImage = null, projectStatus = 'published', failBatch = false, failImageInsert = false, failSessionDelete = false } = {}) {
  const calls = [];
  const sessions = new Map();
  const revokedSessions = new Set();
  const attempts = new Map();
  const db = {
    calls,
    sessions,
    revokedSessions,
    attempts,
    seedSession(hash, expiresAt) { sessions.set(hash, expiresAt); },
    seedLoginAttempt(hash, attempt) { attempts.set(hash, attempt); },
    prepare(sql) {
      const call = { sql, values: [] };
      calls.push(call);
      return {
        bind(...values) {
          call.values = values;
          return this;
        },
        async all() {
          if (sql.includes('FROM projects p')) {
            return { results: [{
              slug: 'public-item', category: 'client', cover_image: null,
              live_url: null, repository_url: null, display_order: 1,
              title: 'Public item', type: null, description: null,
              technologies: '["Django"]', images: '[]',
            }] };
          }
          return { results: [] };
        },
        async first() {
          if (sql.includes('SELECT expires_at FROM admin_sessions')) {
            if (sessions.has(call.values[0])) return { expires_at: sessions.get(call.values[0]) };
            return null;
          }
          if (sql.includes('INSERT INTO admin_sessions')) { sessions.set(call.values[0], call.values[1]); return { success: true }; }
          if (sql.includes('SELECT window_started, attempts, blocked_until FROM admin_login_attempts')) return attempts.get(call.values[0]) || null;
          if (sql.includes('INSERT INTO admin_login_attempts')) {
            const [hash, window, limit, windowSeconds] = call.values;
            const old = attempts.get(hash);
            const count = old?.window_started === window ? old.attempts + 1 : 1;
            const row = { window_started: window, attempts: count, blocked_until: count >= limit ? window + windowSeconds : null };
            attempts.set(hash, row); return row;
          }
          if (sql.includes('INSERT INTO project_images') && failImageInsert) throw new Error('D1 image insert failure');
          if (sql.includes('RETURNING id')) return { id: 99 };
          if (sql.includes('SELECT id, slug, cover_image FROM projects WHERE id = ?')) return { id: 1, slug: 'client-project', cover_image: null };
          if (sql.includes('SELECT id, slug FROM projects WHERE id = ?')) return { id: 1, slug: 'client-project' };
          if (sql.includes('SELECT COUNT(*) AS count FROM project_images')) return { count: storedImage ? 1 : 0 };
          if (sql.includes('SELECT COALESCE(MAX(display_order)')) return { next_order: 0 };
          if (sql.includes('INSERT INTO project_images')) return { id: 88 };
          if (sql.includes('FROM project_images img INNER JOIN projects p') && sql.includes('WHERE img.id = ?')) {
            return storedImage ? { id: storedImage.id, project_id: 1, image_key: storedImage.key, cover_image: storedImage.cover ? storedImage.key : null } : null;
          }
          if (sql.includes('SELECT image_key FROM project_images WHERE id = ?')) {
            return storedImage ? { image_key: storedImage.key } : null;
          }
          if (sql.includes('FROM project_images WHERE id = ? AND project_id = ?')) return storedImage ? { id: 88, image_key: storedImage.key } : null;
          if (sql.includes("WHERE p.slug = ? AND p.status = 'published'")) {
            return projectStatus === 'published' && storedImage && storedImage.key === call.values[1]
              ? { image_key: storedImage.key }
              : null;
          }
          if (sql.includes('SELECT id FROM projects WHERE id = ?')) return { id: 1 };
          if (sql.includes('FROM projects WHERE id = ?')) return {
            id: 99, slug: 'new-project', category: 'client', cover_image: null,
            live_url: null, repository_url: null, status: 'draft', display_order: 0,
            created_at: '2026-12-09T00:00:00.000Z', updated_at: '2026-12-09T00:00:00.000Z',
          };
          if (sql.includes('FROM project_images WHERE id = ?')) return storedImage ? { id: storedImage.id } : null;
          if (sql.includes('FROM projects p')) return null;
          return null;
        },
        async run() {
          if (sql.includes('DELETE FROM admin_sessions WHERE expires_at <= ?')) {
            const [expiresBefore] = call.values;
            let changes = 0;
            for (const [hash, expiresAt] of sessions) {
              if (expiresAt <= expiresBefore) {
                sessions.delete(hash);
                changes += 1;
              }
            }
            return { meta: { changes } };
          }
          if (sql.includes('DELETE FROM admin_sessions WHERE session_hash = ?')) {
            if (failSessionDelete) throw new Error('D1 session revocation failure');
            const [hash] = call.values;
            const deleted = sessions.delete(hash);
            if (deleted) revokedSessions.add(hash);
            return { meta: { changes: Number(deleted) } };
          }
          if (sql.includes('DELETE FROM admin_login_attempts WHERE window_started < ?')) {
            const [windowBefore, blockedBefore] = call.values;
            let changes = 0;
            for (const [hash, attempt] of attempts) {
              if (attempt.window_started < windowBefore && (attempt.blocked_until === null || attempt.blocked_until <= blockedBefore)) {
                attempts.delete(hash);
                changes += 1;
              }
            }
            return { meta: { changes } };
          }
          if (sql.includes('DELETE FROM admin_login_attempts WHERE source_hash = ?')) {
            const [hash] = call.values;
            return { meta: { changes: Number(attempts.delete(hash)) } };
          }
          if (sql.includes('INSERT INTO admin_sessions')) {
            sessions.set(call.values[0], call.values[1]);
            revokedSessions.delete(call.values[0]);
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 1 } };
        },
      };
    },
    async batch(statements) {
      if (failBatch) throw new Error('D1 batch failure');
      calls.push({ sql: 'BATCH', values: statements.map((statement) => statement.sql) });
      return [];
    },
  };
  return db;
}

function makeEnv({ db = createDb(), assets, images, maxImageBytes, password = adminPassword, secret = sessionSecret } = {}) {
  return {
    DB: db,
    IMAGES: images || createImages(),
    R2_MAX_IMAGE_BYTES: maxImageBytes === undefined ? '' : String(maxImageBytes),
    ASSETS: assets || { fetch: async () => new Response('admin asset', { status: 200 }) },
    ADMIN_PASSWORD: password,
    SESSION_SECRET: secret,
  };
}

function createImages({ failPut = false, failGet = false, failDelete = false } = {}) {
  const objects = new Map();
  return {
    objects,
    async put(key, bytes, options) {
      if (failPut) throw new Error('R2 put failed');
      objects.set(key, { bytes: new Uint8Array(bytes), options });
    },
    async get(key) {
      if (failGet) throw new Error('R2 get failed');
      const object = objects.get(key);
      return object ? { body: new Blob([object.bytes]).stream(), httpEtag: '"test-etag"' } : null;
    },
    async head(key) {
      if (failGet) throw new Error('R2 head failed');
      return objects.has(key) ? { httpEtag: '"test-etag"' } : null;
    },
    async delete(key) {
      if (failDelete) throw new Error('R2 delete failed');
      objects.delete(key);
    },
  };
}

async function apiRequest(path, { method = 'GET', body, token, origin } = {}) {
  const headers = new Headers();
  if (token) headers.set('Cookie', `__Host-admin_session=${token}`);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  if (origin) headers.set('Origin', origin);
  return new Request(`https://portfolio.test${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function imageRequest(path, { method = 'POST', token, origin = 'https://portfolio.test', bytes = pngBytes(), filename = 'sample.png', mime = 'image/png', fields = {} } = {}) {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: mime }), filename);
  for (const [key, value] of Object.entries(fields)) form.append(key, String(value));
  const headers = new Headers({ Origin: origin });
  if (token) headers.set('Cookie', `__Host-admin_session=${token}`);
  return new Request(`https://portfolio.test${path}`, { method, headers, body: form });
}

function pngBytes(size = 32) {
  const bytes = new Uint8Array(size);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  return bytes;
}

function imageFixture(extension) {
  if (extension === 'jpg' || extension === 'jpeg') return new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  if (extension === 'webp') return new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]);
  if (extension === 'avif') return new Uint8Array([0, 0, 0, 16, 102, 116, 121, 112, 97, 118, 105, 102]);
  return pngBytes();
}

before(() => {});

test('public list binds the language and queries only published projects', async () => {
  for (const language of ['es', 'pt', 'en']) {
    const db = createDb();
    const response = await worker.fetch(new Request(`https://portfolio.test/api/projects?lang=${language}`), makeEnv({ db }));
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.language, language);
    assert.deepEqual(body.projects.map((project) => project.slug), ['public-item']);
    assert.deepEqual(body.projects[0].technologies, ['Django']);
    assert.match(db.calls[0].sql, /WHERE p\.status = 'published'/);
    assert.deepEqual(db.calls[0].values, [language]);
  }
});

test('a project lookup uses a prepared slug and returns not found for absent or draft records', async () => {
  const db = createDb();
  const response = await worker.fetch(new Request('https://portfolio.test/api/projects/private-draft'), makeEnv({ db }));
  assert.equal(response.status, 404);
  assert.deepEqual(db.calls[0].values, ['es', 'private-draft']);
  assert.match(db.calls[0].sql, /WHERE p\.status = 'published'/);
});

test('admin page loads the login structure publicly while API requires a session', async () => {
  const paths = [];
  const assets = { fetch: async (request) => { paths.push(new URL(request.url).pathname); return new Response('admin asset'); } };
  for (const path of ['/admin/', '/admin/admin.css', '/admin/admin.js']) {
    const response = await worker.fetch(await apiRequest(path), makeEnv({ assets }));
    assert.equal(response.status, 200);
  }
  assert.deepEqual(paths, ['/admin/', '/admin/admin.css', '/admin/admin.js']);
  const denied = await worker.fetch(await apiRequest('/api/admin/projects'), makeEnv());
  assert.equal(denied.status, 401);
});

test('invalid, expired, tampered, and missing session cookies are rejected', async () => {
  const db = createDb();
  const missing = await worker.fetch(await apiRequest('/api/admin/projects'), makeEnv({ db }));
  assert.equal(missing.status, 401);
  for (const token of ['not.a.session', await tokenFor({ expired: true }), await tokenFor({ tamper: true })]) {
    const malformed = await worker.fetch(await apiRequest('/api/admin/projects', { token }), makeEnv({ db }));
    assert.equal(malformed.status, 401);
  }
  const expiredRowDb = createDb();
  const signedButExpiredRow = await tokenFor({ db: expiredRowDb, rowExpiresAt: Math.floor(Date.now() / 1000) - 1 });
  const expiredRow = await worker.fetch(await apiRequest('/api/admin/projects', { token: signedButExpiredRow }), makeEnv({ db: expiredRowDb }));
  assert.equal(expiredRow.status, 401);
  assert.equal(db.calls.length, 0);
});

test('D1 mock distinguishes expiry cleanup from explicit session and login-attempt deletion', async () => {
  const db = createDb();
  const now = Math.floor(Date.now() / 1000);
  db.seedSession('expired-session', now - 1);
  db.seedSession('active-session', now + 600);
  db.seedLoginAttempt('expired-window-no-block', { window_started: now - 1000, attempts: 2, blocked_until: null });
  db.seedLoginAttempt('expired-window-block-ended', { window_started: now - 1000, attempts: 5, blocked_until: now - 1 });
  db.seedLoginAttempt('expired-window-still-blocked', { window_started: now - 1000, attempts: 5, blocked_until: now + 60 });
  db.seedLoginAttempt('current-window', { window_started: now - 100, attempts: 1, blocked_until: null });

  const sessionCleanup = await db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').bind(now).run();
  assert.equal(sessionCleanup.meta.changes, 1);
  assert.equal(db.sessions.has('expired-session'), false);
  assert.equal(db.sessions.has('active-session'), true);
  assert.equal(db.revokedSessions.has('expired-session'), false, 'expiration cleanup must not record a logout revocation');

  const attemptCleanup = await db.prepare('DELETE FROM admin_login_attempts WHERE window_started < ? AND (blocked_until IS NULL OR blocked_until <= ?)').bind(now - 900, now).run();
  assert.equal(attemptCleanup.meta.changes, 2);
  assert.equal(db.attempts.has('expired-window-no-block'), false);
  assert.equal(db.attempts.has('expired-window-block-ended'), false);
  assert.equal(db.attempts.has('expired-window-still-blocked'), true);
  assert.equal(db.attempts.has('current-window'), true);

  await db.prepare('DELETE FROM admin_sessions WHERE session_hash = ?').bind('active-session').run();
  await db.prepare('DELETE FROM admin_login_attempts WHERE source_hash = ?').bind('expired-window-still-blocked').run();
  assert.equal(db.sessions.has('active-session'), false);
  assert.equal(db.revokedSessions.has('active-session'), true, 'individual revocation must be recorded');
  assert.equal(db.attempts.has('expired-window-still-blocked'), false, 'individual attempt deletion must use source_hash');
  assert.equal(db.attempts.has('current-window'), true);
});

test('password login, session endpoint, logout, missing configuration, and rate limiting work', async () => {
  const db = createDb();
  const env = makeEnv({ db });
  const origin = 'https://portfolio.test';
  const login = (password, options = {}) => worker.fetch(new Request('https://portfolio.test/api/auth/login', {
    method: 'POST', headers: { Origin: options.origin || origin, 'Content-Type': 'application/json', ...(options.ip ? { 'CF-Connecting-IP': options.ip } : {}) }, body: JSON.stringify({ password }),
  }), env);
  const unconfigured = await worker.fetch(new Request('https://portfolio.test/api/auth/login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'anything' }) }), makeEnv({ password: '' }));
  assert.equal(unconfigured.status, 503);
  const noSession = await worker.fetch(await apiRequest('/api/admin/projects'), makeEnv({ password: '' }));
  assert.equal(noSession.status, 401);
  const wrong = await login('wrong', { ip: '192.0.2.1' });
  assert.equal(wrong.status, 401);
  assert.equal((await wrong.json()).error.code, 'invalid_credentials');
  const deniedOrigin = await login(adminPassword, { origin: 'https://attacker.test' });
  assert.equal(deniedOrigin.status, 403);
  let success;
  for (let i = 0; i < 4; i += 1) await login('wrong', { ip: '192.0.2.2' });
  const limited = await login('wrong', { ip: '192.0.2.2' });
  assert.equal(limited.status, 429);
  const persistedValues = db.calls.flatMap((call) => call.values || []);
  assert.ok(!persistedValues.includes('wrong') && !persistedValues.includes('192.0.2.1') && !persistedValues.includes('192.0.2.2'));
  success = await login(adminPassword, { ip: '192.0.2.3' });
  assert.equal(success.status, 200);
  const cookie = success.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly; Secure; SameSite=Strict; Path=\/; Max-Age=28800/);
  const token = cookie.split(';')[0].split('=').slice(1).join('=');
  const session = await worker.fetch(await apiRequest('/api/auth/session', { token }), env);
  assert.deepEqual(await session.json(), { authenticated: true });
  const protectedResponse = await worker.fetch(await apiRequest('/api/admin/projects', { token }), env);
  assert.equal(protectedResponse.status, 200);
  const logout = await worker.fetch(new Request('https://portfolio.test/api/auth/logout', { method: 'POST', headers: { Origin: origin, Cookie: `__Host-admin_session=${token}` } }), env);
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  const revoked = await worker.fetch(await apiRequest('/api/admin/projects', { token }), env);
  assert.equal(revoked.status, 401);
});

test('logout clears the browser cookie but reports D1 revocation failure without revoking the server session', async () => {
  const db = createDb({ failSessionDelete: true });
  const env = makeEnv({ db });
  const login = await worker.fetch(new Request('https://portfolio.test/api/auth/login', {
    method: 'POST', headers: { Origin: 'https://portfolio.test', 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: adminPassword }),
  }), env);
  const token = login.headers.get('set-cookie').split(';')[0].split('=').slice(1).join('=');
  const logout = await worker.fetch(new Request('https://portfolio.test/api/auth/logout', {
    method: 'POST', headers: { Origin: 'https://portfolio.test', Cookie: `__Host-admin_session=${token}` },
  }), env);
  assert.equal(logout.status, 503);
  assert.equal((await logout.json()).error.code, 'session_revocation_failed');
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  const stillValidOnServer = await worker.fetch(await apiRequest('/api/auth/session', { token }), env);
  assert.deepEqual(await stillValidOnServer.json(), { authenticated: true });
});

test('admin UI hides the authenticated panel and reports logout failure instead of success', async () => {
  const script = await readFile(new URL('../admin/admin.js', import.meta.url), 'utf8');
  const elements = new Map();
  const element = (selector) => {
    if (!elements.has(selector)) elements.set(selector, {
      hidden: false, value: '', textContent: '', innerHTML: '', className: '', disabled: false,
      dataset: {}, addEventListener(name, callback) { this[`on${name}`] = callback; },
    });
    return elements.get(selector);
  };
  const listeners = new Map();
  const document = {
    querySelector: element,
    querySelectorAll: () => [],
    addEventListener(name, callback) { listeners.set(name, callback); },
  };
  const fetch = async (path) => {
    if (path === '/api/auth/session') return Response.json({ authenticated: true });
    if (path === '/api/admin/projects') return Response.json({ projects: [], totals: { all: 0, published: 0, draft: 0 } });
    return Response.json({ error: { code: 'session_revocation_failed', message: 'D1 could not revoke the session.' } }, { status: 503 });
  };
  const window = { clearTimeout, setTimeout, confirm: () => true };
  runInNewContext(script, { document, window, fetch, Headers, Response, FormData, HTMLImageElement: class {}, console, setTimeout, clearTimeout });
  await new Promise((resolve) => setTimeout(resolve, 0));
  listeners.get('click')({ target: { closest: () => ({ dataset: { action: 'logout' } }) } });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const loginError = element('#login-error');
  assert.equal(element('.sidebar').hidden, true);
  assert.equal(element('.main-area').hidden, true);
  assert.match(loginError.textContent, /Não foi possível confirmar o logout/);
  assert.match(loginError.textContent, /D1 could not revoke the session/);
  assert.doesNotMatch(loginError.textContent, /Você saiu do painel/);
});

test('admin editor keeps a single project form, submits POST and PUT, and uploads image fields', async () => {
  const script = await readFile(new URL('../admin/admin.js', import.meta.url), 'utf8');
  const elements = new Map();
  const file = new Blob(['image bytes'], { type: 'image/png' });
  const uploadFields = {
    '[name="file"]': { files: [file] },
    '[name="alt_text"]': { value: 'Project image alt text' },
    '[name="cover"]': { checked: true },
  };
  const uploadContainer = { querySelector: (selector) => uploadFields[selector] };
  const element = (selector) => {
    if (selector === '#image-upload') return uploadContainer;
    if (!elements.has(selector)) elements.set(selector, {
      hidden: false, value: '', textContent: '', innerHTML: '', className: '', disabled: false,
      dataset: {}, addEventListener(name, callback) { this[`on${name}`] = callback; },
    });
    return elements.get(selector);
  };
  const listeners = new Map();
  const document = {
    querySelector: element,
    querySelectorAll: () => [],
    addEventListener(name, callback) { listeners.set(name, callback); },
  };
  const requests = [];
  const existingProject = {
    id: 42, slug: 'existing-project', category: 'client', cover_image: null,
    live_url: null, repository_url: null, status: 'draft', display_order: 0,
    translations: { es: {}, pt: {}, en: {} }, technologies: [], images: [],
  };
  const fetch = async (path, options = {}) => {
    requests.push({ path, options });
    if (path === '/api/auth/session') return Response.json({ authenticated: true });
    if (path === '/api/admin/projects' && (!options.method || options.method === 'GET')) return Response.json({ projects: [], totals: { all: 0, published: 0, draft: 0 } });
    if (path === '/api/admin/projects/42' && (!options.method || options.method === 'GET')) return Response.json({ project: existingProject });
    if (path === '/api/admin/projects' && options.method === 'POST') {
      return Response.json({ project: { ...JSON.parse(options.body), id: 99, images: [], created_at: '', updated_at: '' } }, { status: 201 });
    }
    if (path === '/api/admin/projects/42' && options.method === 'PUT') return Response.json({ project: existingProject });
    if (path === '/api/admin/projects/42/images' && options.method === 'POST') return Response.json({ image: { id: 7 } }, { status: 201 });
    return Response.json({ error: { message: `Unexpected request ${options.method || 'GET'} ${path}` } }, { status: 404 });
  };
  const window = { clearTimeout, setTimeout, confirm: () => true };
  runInNewContext(script, { document, window, fetch, Headers, Response, FormData, HTMLImageElement: class {}, console, setTimeout, clearTimeout });
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const settleUi = async () => { for (let turn = 0; turn < 5; turn += 1) await tick(); };
  const click = (action, id) => listeners.get('click')({ target: { closest: () => ({ dataset: { action, ...(id ? { id: String(id) } : {}) } }) } });
  const submitProject = () => listeners.get('submit')({ target: { id: 'project-form' }, preventDefault() {} });

  await settleUi();
  click('edit', 42);
  await settleUi();
  let markup = element('#app').innerHTML;
  assert.equal((markup.match(/<form\b/g) || []).length, 1, 'editing view must not contain nested forms');
  assert.match(markup, /<div id="image-upload" class="upload-box">/);
  assert.match(markup, /data-action="upload-image"/);
  let formStart = markup.indexOf('<form id="project-form"');
  let formEnd = markup.indexOf('</form>', formStart);
  assert.ok(markup.slice(formStart, formEnd).includes('type="submit"'), 'existing project save button must remain in project form');
  submitProject();
  await settleUi();
  assert.ok(requests.some((request) => request.path === '/api/admin/projects/42' && request.options.method === 'PUT'));

  click('upload-image');
  await settleUi();
  const upload = requests.find((request) => request.path === '/api/admin/projects/42/images');
  assert.equal(upload.options.method, 'POST');
  assert.equal(upload.options.body.get('file').type, 'image/png');
  assert.equal(upload.options.body.get('alt_text'), 'Project image alt text');
  assert.equal(upload.options.body.get('cover'), 'true');

  click('new-project');
  await settleUi();
  markup = element('#app').innerHTML;
  assert.equal((markup.match(/<form\b/g) || []).length, 1, 'new project editor must not contain nested forms');
  assert.match(markup, /<form id="project-form"/);
  formStart = markup.indexOf('<form id="project-form"');
  formEnd = markup.indexOf('</form>', formStart);
  assert.ok(markup.slice(formStart, formEnd).includes('type="submit"'), 'save button must remain inside project form');
  submitProject();
  await settleUi();
  assert.ok(requests.some((request) => request.path === '/api/admin/projects' && request.options.method === 'POST'));
});

test('administrative API rejects validly signed sessions missing from D1', async () => {
  const token = await tokenFor();
  const response = await worker.fetch(await apiRequest('/api/admin/projects', { token }), makeEnv({ db: createDb() }));
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, 'unauthorized');
});

test('administrative writes require same-origin JSON and reject invalid fields before database access', async () => {
  const db = createDb();
  const token = await tokenFor({ db });
  const payload = {
    slug: 'bad slug', category: 'client', status: 'draft', display_order: 0,
    translations: { es: { title: 'Test' } }, technologies: [],
  };
  const crossOrigin = await worker.fetch(
    await apiRequest('/api/admin/projects', { method: 'POST', body: payload, token, origin: 'https://attacker.test' }),
    makeEnv({ db }),
  );
  assert.equal(crossOrigin.status, 403);
  const missingOrigin = await worker.fetch(
    await apiRequest('/api/admin/projects', { method: 'POST', body: payload, token }),
    makeEnv({ db }),
  );
  assert.equal(missingOrigin.status, 403);

  const invalid = await worker.fetch(
    await apiRequest('/api/admin/projects', { method: 'POST', body: payload, token, origin: 'https://portfolio.test' }),
    makeEnv({ db }),
  );
  assert.equal(invalid.status, 400);
  assert.equal(db.calls.filter((call) => !call.sql.includes('admin_sessions')).length, 0);
});

test('administrative API rejects OPTIONS and unsupported methods and does not enable CORS', async () => {
  const env = makeEnv();
  const token = await tokenFor({ db: env.DB });
  for (const method of ['OPTIONS', 'PATCH']) {
    const response = await worker.fetch(
      await apiRequest('/api/admin/projects', { method, token, origin: 'https://portfolio.test' }),
      env,
    );
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
  }
});

test('valid project creation uses bound values for project, translation, and technology writes', async () => {
  const db = createDb();
  const token = await tokenFor({ db });
  const response = await worker.fetch(
    await apiRequest('/api/admin/projects', {
      method: 'POST',
      token,
      origin: 'https://portfolio.test',
      body: {
        slug: 'new-project',
        category: 'client',
        status: 'draft',
        display_order: 10,
        translations: { en: { title: 'New project', description: 'Editable text' } },
        technologies: ['Django', 'C++'],
      },
    }),
    makeEnv({ db }),
  );
  const body = await response.json();
  assert.equal(response.status, 201);
  assert.equal(body.project.id, 99);
  const projectInsert = db.calls.find((call) => call.sql.includes('INSERT INTO projects'));
  assert.equal(projectInsert.sql.includes('VALUES (?, ?, ?, ?, ?, ?, ?)'), true);
  assert.deepEqual(projectInsert.values, ['new-project', 'client', null, null, null, 'draft', 10]);
  assert.ok(db.calls.some((call) => call.sql.includes('INSERT INTO project_translations') && call.values[2] === 'New project'));
  assert.ok(db.calls.some((call) => call.sql.includes('INSERT INTO project_technologies') && call.values[1] === 'Django'));
});

test('admin API edits multilingual content, technologies, status, ordering, and deletion', async () => {
  const db = createDb();
  const env = makeEnv({ db });
  const token = await tokenFor({ db });
  const payload = {
    slug: 'existing-project', category: 'client', status: 'draft', display_order: 30,
    translations: {
      es: { title: 'Proyecto', type: 'Web', description: 'Texto ES' },
      pt: { title: 'Projeto', type: 'Web', description: 'Texto PT' },
      en: { title: 'Project', type: 'Web', description: 'Text EN' },
    },
    technologies: ['JavaScript', 'Cloudflare Workers'],
  };
  const edited = await worker.fetch(await apiRequest('/api/admin/projects/1', {
    method: 'PUT', body: payload, token, origin: 'https://portfolio.test',
  }), env);
  assert.equal(edited.status, 200);
  assert.ok(db.calls.some((call) => call.sql.includes('UPDATE projects SET slug =') && call.values[0] === 'existing-project'));
  assert.equal(db.calls.filter((call) => call.sql.includes('INSERT INTO project_translations')).length, 3);
  assert.equal(db.calls.filter((call) => call.sql.includes('INSERT INTO project_technologies')).length, 2);

  for (const status of ['published', 'draft']) {
    const response = await worker.fetch(await apiRequest('/api/admin/projects/1/status', {
      method: 'PATCH', body: { status }, token, origin: 'https://portfolio.test',
    }), env);
    assert.equal(response.status, 200);
  }
  const reordered = await worker.fetch(await apiRequest('/api/admin/projects/1/order', {
    method: 'PATCH', body: { display_order: 5 }, token, origin: 'https://portfolio.test',
  }), env);
  assert.equal(reordered.status, 200);

  const deleted = await worker.fetch(await apiRequest('/api/admin/projects/1', {
    method: 'DELETE', token, origin: 'https://portfolio.test',
  }), env);
  assert.equal(deleted.status, 200);
  assert.ok(db.calls.some((call) => call.sql.includes('UPDATE projects SET status = ?') && call.values[0] === 'published'));
  assert.ok(db.calls.some((call) => call.sql.includes('UPDATE projects SET status = ?') && call.values[0] === 'draft'));
  assert.ok(db.calls.some((call) => call.sql.includes('SET display_order = ?') && call.values[0] === 5));
  assert.ok(db.calls.some((call) => call.sql.includes('DELETE FROM projects WHERE id = ?')));
});

test('public methods and request-size limits return appropriate errors', async () => {
  const wrongMethod = await worker.fetch(new Request('https://portfolio.test/api/projects', { method: 'POST' }), makeEnv());
  assert.equal(wrongMethod.status, 405);

  const db = createDb();
  const env = makeEnv({ db });
  const token = await tokenFor({ db });
  const tooLarge = await worker.fetch(new Request('https://portfolio.test/api/admin/projects', {
    method: 'POST',
    headers: {
      Cookie: `__Host-admin_session=${token}`,
      'Content-Type': 'application/json',
      Origin: 'https://portfolio.test',
      'Content-Length': '70000',
    },
    body: '{}',
  }), env);
  assert.equal(tooLarge.status, 413);

  const oversizedStream = await worker.fetch(new Request('https://portfolio.test/api/admin/projects', {
    method: 'POST',
    headers: {
      Cookie: `__Host-admin_session=${token}`,
      'Content-Type': 'application/json',
      Origin: 'https://portfolio.test',
      'Content-Length': '1',
    },
    body: JSON.stringify({ large: 'x'.repeat(70 * 1024) }),
  }), env);
  assert.equal(oversizedStream.status, 413);
});

test('authorized valid image upload stores a generated project key and registers metadata', async () => {
  const db = createDb();
  const token = await tokenFor({ db });
  const images = createImages();
  const request = await imageRequest('/api/admin/projects/1/images', {
    token,
    filename: 'cover.png',
    fields: { alt_text: 'Portfolio cover', cover: 'true' },
  });
  const response = await worker.fetch(request, makeEnv({ db, images }));
  const body = await response.json();
  assert.equal(response.status, 201);
  assert.match(body.image.key, /^projects\/client-project\/[0-9a-f-]{36}\.png$/);
  assert.equal(body.image.url, `/media/${body.image.key}`);
  assert.equal(images.objects.get(body.image.key).options.httpMetadata.contentType, 'image/png');
  assert.ok(db.calls.some((call) => call.sql.includes('INSERT INTO project_images') && call.values[1] === body.image.key));
  assert.ok(db.calls.some((call) => call.sql.includes('UPDATE projects SET cover_image')));
});

test('JPG, JPEG, PNG, WebP, and AVIF signatures are accepted with matching MIME types', async () => {
  const db = createDb();
  const env = makeEnv({ db });
  const token = await tokenFor({ db });
  const formats = [
    ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['png', 'image/png'],
    ['webp', 'image/webp'], ['avif', 'image/avif'],
  ];
  for (const [extension, mime] of formats) {
    const response = await worker.fetch(
      await imageRequest('/api/admin/projects/1/images', {
        token, filename: `upload.${extension}`, mime, bytes: imageFixture(extension),
      }),
      env,
    );
    assert.equal(response.status, 201, `${extension} should be accepted`);
  }
});

test('image upload rejects invalid content, mismatched MIME, and malicious filenames', async () => {
  const db = createDb();
  const env = makeEnv({ db });
  const token = await tokenFor({ db });
  for (const input of [
    { bytes: new TextEncoder().encode('<script>'), filename: 'image.png', mime: 'image/png' },
    { bytes: pngBytes(), filename: 'image.png', mime: 'image/jpeg' },
    { bytes: pngBytes(), filename: '../../evil.png', mime: 'image/png' },
  ]) {
    const response = await worker.fetch(
      await imageRequest('/api/admin/projects/1/images', { token, ...input }),
      env,
    );
    assert.equal(response.status, 400);
  }
});

test('image upload enforces the configured limit and authorization before storage', async () => {
  const db = createDb();
  const env = makeEnv({ db, maxImageBytes: 16 });
  const token = await tokenFor({ db });
  const tooLarge = await worker.fetch(
    await imageRequest('/api/admin/projects/1/images', { token, bytes: pngBytes(100), filename: 'large.png', maxImageBytes: 16 }),
    env,
  );
  assert.equal(tooLarge.status, 413);

  const unauthenticatedDb = createDb();
  const images = createImages();
  const missingToken = await worker.fetch(
    await imageRequest('/api/admin/projects/1/images', { token: undefined }),
    makeEnv({ db: unauthenticatedDb, images }),
  );
  assert.equal(missingToken.status, 401);
  assert.equal(unauthenticatedDb.calls.length, 0);
  assert.equal(images.objects.size, 0);
});

test('public image route serves published project images only and blocks arbitrary keys', async () => {
  const key = 'projects/client-project/550e8400-e29b-41d4-a716-446655440000.png';
  const storedImage = { id: 88, key };
  const images = createImages();
  images.objects.set(key, { bytes: pngBytes(), options: {} });
  const published = await worker.fetch(new Request(`https://portfolio.test/media/${key}`), makeEnv({ db: createDb({ storedImage }), images }));
  assert.equal(published.status, 200);
  assert.equal(published.headers.get('content-type'), 'image/png');
  assert.match(published.headers.get('cache-control'), /max-age=3600/);
  assert.equal((await published.arrayBuffer()).byteLength, 32);

  const draft = await worker.fetch(new Request(`https://portfolio.test/media/${key}`), makeEnv({ db: createDb({ storedImage, projectStatus: 'draft' }), images }));
  assert.equal(draft.status, 404);
  const traversal = await worker.fetch(new Request('https://portfolio.test/media/projects/../wrangler.jsonc'), makeEnv({ images }));
  assert.equal(traversal.status, 404);
  const missing = await worker.fetch(new Request('https://portfolio.test/media/projects/client-project/550e8400-e29b-41d4-a716-446655440001.png'), makeEnv({ db: createDb(), images }));
  assert.equal(missing.status, 404);
  const missingObjectKey = 'projects/client-project/550e8400-e29b-41d4-a716-446655440002.png';
  const missingObject = await worker.fetch(new Request(`https://portfolio.test/media/${missingObjectKey}`), makeEnv({ db: createDb({ storedImage: { id: 89, key: missingObjectKey } }), images }));
  assert.equal(missingObject.status, 404);
  const adminDb = createDb();
  const adminEnv = makeEnv({ db: adminDb, images });
  const adminToken = await tokenFor({ db: adminDb });
  const missingAdminDelete = await worker.fetch(
    await apiRequest('/api/admin/images/999', { method: 'DELETE', token: adminToken, origin: 'https://portfolio.test' }),
    adminEnv,
  );
  assert.equal(missingAdminDelete.status, 404);
});

test('authenticated admin image preview can display draft images without making them public', async () => {
  const key = 'projects/client-project/550e8400-e29b-41d4-a716-446655440000.png';
  const images = createImages();
  images.objects.set(key, { bytes: pngBytes(), options: {} });
  const db = createDb({ storedImage: { id: 88, key }, projectStatus: 'draft' });
  const token = await tokenFor({ db });
  const adminPreview = await worker.fetch(
    await apiRequest('/api/admin/images/88/content', { token }),
    makeEnv({ db, images }),
  );
  assert.equal(adminPreview.status, 200);
  assert.equal(adminPreview.headers.get('cache-control'), 'private, no-store');

  const publicPreview = await worker.fetch(
    new Request(`https://portfolio.test/media/${key}`),
    makeEnv({ db, images }),
  );
  assert.equal(publicPreview.status, 404);
});

test('cover deletion requires confirmation and performs R2 and D1 cleanup', async () => {
  const key = 'projects/client-project/550e8400-e29b-41d4-a716-446655440000.png';
  const db = createDb({ storedImage: { id: 88, key, cover: true } });
  const token = await tokenFor({ db });
  const images = createImages();
  images.objects.set(key, { bytes: pngBytes(), options: {} });
  const denied = await worker.fetch(await apiRequest('/api/admin/images/88', { method: 'DELETE', token, origin: 'https://portfolio.test' }), makeEnv({ db, images }));
  assert.equal(denied.status, 409);
  assert.equal(images.objects.has(key), true);

  const confirmed = await worker.fetch(await apiRequest('/api/admin/images/88', {
    method: 'DELETE', token, origin: 'https://portfolio.test', body: { confirm_cover_removal: true },
  }), makeEnv({ db, images }));
  assert.equal(confirmed.status, 200);
  assert.equal(images.objects.has(key), false);
  assert.ok(db.calls.some((call) => call.sql === 'BATCH'));
});

test('R2 communication failures return service errors without falsely reporting success', async () => {
  const uploadDb = createDb();
  const deleteFailureDb = createDb({ storedImage: { id: 88, key: 'projects/client-project/550e8400-e29b-41d4-a716-446655440000.png' } });
  const metadataFailureDb = createDb({ failImageInsert: true });
  const partialDeleteDb = createDb({ storedImage: { id: 88, key: 'projects/client-project/550e8400-e29b-41d4-a716-446655440000.png' }, failBatch: true });
  const token = await tokenFor({ db: [uploadDb, deleteFailureDb, metadataFailureDb, partialDeleteDb] });
  const uploadFailure = await worker.fetch(
    await imageRequest('/api/admin/projects/1/images', { token }),
    makeEnv({ db: uploadDb, images: createImages({ failPut: true }) }),
  );
  assert.equal(uploadFailure.status, 503);

  const key = 'projects/client-project/550e8400-e29b-41d4-a716-446655440000.png';
  const readFailure = await worker.fetch(
    new Request(`https://portfolio.test/media/${key}`),
    makeEnv({ db: createDb({ storedImage: { id: 88, key } }), images: createImages({ failGet: true }) }),
  );
  assert.equal(readFailure.status, 503);

  const deleteFailure = await worker.fetch(
    await apiRequest('/api/admin/images/88', { method: 'DELETE', token, origin: 'https://portfolio.test' }),
    makeEnv({ db: deleteFailureDb, images: createImages({ failDelete: true }) }),
  );
  assert.equal(deleteFailure.status, 503);
  assert.equal(deleteFailureDb.calls.some((call) => call.sql === 'BATCH'), false);

  const metadataFailureImages = createImages();
  const metadataFailure = await worker.fetch(
    await imageRequest('/api/admin/projects/1/images', { token, fields: { cover: 'true' } }),
    makeEnv({ db: metadataFailureDb, images: metadataFailureImages }),
  );
  assert.equal(metadataFailure.status, 503);
  assert.equal((await metadataFailure.json()).error.code, 'image_metadata_failed');
  assert.equal(metadataFailureImages.objects.size, 0);

  const partialKey = 'projects/client-project/550e8400-e29b-41d4-a716-446655440000.png';
  const partialImages = createImages();
  partialImages.objects.set(partialKey, { bytes: pngBytes(), options: {} });
  const partialDelete = await worker.fetch(
    await apiRequest('/api/admin/images/88', { method: 'DELETE', token, origin: 'https://portfolio.test' }),
    makeEnv({ db: partialDeleteDb, images: partialImages }),
  );
  assert.equal(partialDelete.status, 503);
  assert.equal((await partialDelete.json()).error.code, 'image_delete_partial_failure');
  assert.equal(partialImages.objects.has(partialKey), false);
});
