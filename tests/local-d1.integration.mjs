import assert from 'node:assert/strict';

const origin = process.env.WORKER_LOCAL_URL || 'http://127.0.0.1:8787';

async function get(path) {
  return fetch(new URL(path, origin));
}

const homepage = await get('/');
assert.equal(homepage.status, 200, 'the existing homepage should be served by Static Assets');
assert.match(await homepage.text(), /<html lang="es">/);
for (const path of ['/styles.css', '/script.js', '/assets/favicon.svg']) {
  const response = await get(path);
  assert.equal(response.status, 200, `${path} should be served as a static asset`);
}

for (const path of ['/src/index.js', '/wrangler.jsonc', '/.dev.vars', '/.dev.vars.example']) {
  const response = await get(path);
  assert.notEqual(response.status, 200, `${path} must not be exposed as a public asset`);
}
const clientScript = await (await get('/script.js')).text();
assert.doesNotMatch(clientScript, /ADMIN_PASSWORD|SESSION_SECRET|localStorage|sessionStorage|Cf-Access-Jwt-Assertion/);

for (const language of ['es', 'pt', 'en']) {
  const response = await get(`/api/projects?lang=${language}`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.language, language);
  assert.deepEqual(body.projects.map((project) => project.slug), ['sar', 'sav', 'vem-de-la', 'dni-security']);
  assert.ok(body.projects.every((project) => !('status' in project) && !('repository_id' in project)));
}

const dniResponse = await get('/api/projects/dni-security?lang=pt');
assert.equal(dniResponse.status, 200);
const dni = (await dniResponse.json()).project;
assert.equal(dni.category, 'client');
assert.equal(dni.live_url, 'https://dni-security.jbarros848.workers.dev/');
assert.equal(dni.title, 'DNI Security');
assert.equal(dni.description, null);
assert.deepEqual(dni.technologies, []);
assert.deepEqual(dni.images, []);

assert.equal((await get('/api/projects/proyecto-datos-bi')).status, 404, 'the BI draft must remain private');
assert.equal((await get('/api/projects/missing-project')).status, 404);
const unavailableImage = await get('/media/projects/dni-security/550e8400-e29b-41d4-a716-446655440000.png');
assert.equal(unavailableImage.status, 503, 'image delivery should fail cleanly while R2 is unconfigured');
assert.equal((await unavailableImage.json()).error.code, 'r2_not_configured');

const adminList = await get('/api/admin/projects');
assert.equal(adminList.status, 401, 'admin API requires a session');
assert.equal((await adminList.json()).error.code, 'unauthorized');
const adminPage = await get('/admin/');
assert.equal(adminPage.status, 200, 'admin serves only the login structure without a session');
assert.equal((await get('/admin/admin.js')).status, 200, 'login UI is served without a session');
assert.equal((await get('/api/auth/login')).status, 405, 'login accepts POST only');

const deniedWrite = await fetch(new URL('/api/admin/projects', origin), {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin },
  body: JSON.stringify({
    slug: 'must-not-be-created', status: 'published', category: 'client',
    translations: { en: { title: 'Denied' } }, technologies: [],
  }),
});
assert.equal(deniedWrite.status, 401);
assert.equal((await (await get('/api/projects')).json()).projects.length, 4, 'unauthenticated writes must not change D1');

console.log('PASS: local D1 public list/detail in ES/PT/EN, published-only filtering, DNI data, static assets without Worker credentials, and fail-closed admin routes.');
