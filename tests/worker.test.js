import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import worker from '../src/index.js';

const issuer = 'https://portfolio-team.cloudflareaccess.com';
const audience = 'portfolio-admin-aud';
const adminEmail = 'admin@example.com';
const originalFetch = globalThis.fetch;

let signingKeys;
let jwks;

function base64Url(value) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function tokenFor(overrides = {}, keys = signingKeys) {
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'local-key' }));
  const claims = base64Url(JSON.stringify({
    iss: issuer,
    aud: audience,
    email: adminEmail,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 600,
    ...overrides,
  }));
  const content = `${header}.${claims}`;
  const signature = await webcrypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    keys.privateKey,
    new TextEncoder().encode(content),
  );
  return `${content}.${base64Url(signature)}`;
}

function createDb({ storedImage = null, projectStatus = 'published', failBatch = false, failImageInsert = false } = {}) {
  const calls = [];
  const db = {
    calls,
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

function makeEnv({ access = true, db = createDb(), assets, images, maxImageBytes } = {}) {
  return {
    DB: db,
    IMAGES: images || createImages(),
    R2_MAX_IMAGE_BYTES: maxImageBytes === undefined ? '' : String(maxImageBytes),
    ASSETS: assets || { fetch: async () => new Response('admin asset', { status: 200 }) },
    ACCESS_TEAM_DOMAIN: access ? issuer : '',
    ACCESS_AUD: access ? audience : '',
    ADMIN_EMAIL: access ? adminEmail : '',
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
  if (token) headers.set('Cf-Access-Jwt-Assertion', token);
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
  if (token) headers.set('Cf-Access-Jwt-Assertion', token);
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

before(async () => {
  signingKeys = await webcrypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  jwks = { ...(await webcrypto.subtle.exportKey('jwk', signingKeys.publicKey)), kid: 'local-key', alg: 'RS256', use: 'sig' };
  globalThis.fetch = async (input) => {
    assert.equal(String(input), `${issuer}/cdn-cgi/access/certs`);
    return Response.json({ keys: [jwks] });
  };
});

after(() => {
  globalThis.fetch = originalFetch;
});

test('public list binds the language and queries only published projects', async () => {
  const db = createDb();
  const response = await worker.fetch(new Request('https://portfolio.test/api/projects?lang=pt'), makeEnv({ db }));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.language, 'pt');
  assert.deepEqual(body.projects.map((project) => project.slug), ['public-item']);
  assert.deepEqual(body.projects[0].technologies, ['Django']);
  assert.match(db.calls[0].sql, /WHERE p\.status = 'published'/);
  assert.deepEqual(db.calls[0].values, ['pt']);
});

test('a project lookup uses a prepared slug and returns not found for absent or draft records', async () => {
  const db = createDb();
  const response = await worker.fetch(new Request('https://portfolio.test/api/projects/private-draft'), makeEnv({ db }));
  assert.equal(response.status, 404);
  assert.deepEqual(db.calls[0].values, ['es', 'private-draft']);
  assert.match(db.calls[0].sql, /WHERE p\.status = 'published'/);
});

test('administrative API and assets fail closed until Access settings exist', async () => {
  const db = createDb();
  for (const request of [
    new Request('https://portfolio.test/api/admin/projects'),
    new Request('https://portfolio.test/api/admin/projects/1', { method: 'DELETE' }),
    new Request('https://portfolio.test/admin/'),
  ]) {
    const response = await worker.fetch(request, makeEnv({ access: false, db }));
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, 'access_not_configured');
  }
  assert.equal(db.calls.length, 0);
});

test('direct administrative API and admin page require a token even when Access settings are configured', async () => {
  const db = createDb();
  for (const request of [
    new Request('https://portfolio.test/api/admin/projects'),
    new Request('https://portfolio.test/admin/'),
  ]) {
    const response = await worker.fetch(request, makeEnv({ db }));
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, 'unauthorized');
  }
  assert.equal(db.calls.length, 0);
});

test('admin page assets are served only after Worker-side Access JWT verification', async () => {
  const paths = [];
  const token = await tokenFor();
  const assets = { fetch: async (request) => { paths.push(new URL(request.url).pathname); return new Response('admin asset'); } };
  for (const path of ['/admin/', '/admin/admin.css', '/admin/admin.js']) {
    const response = await worker.fetch(await apiRequest(path, { token }), makeEnv({ assets }));
    assert.equal(response.status, 200);
  }
  assert.deepEqual(paths, ['/admin/', '/admin/admin.css', '/admin/admin.js']);
});

test('Access JWT signature, issuer, audience, expiry, and allowlisted email are enforced', async () => {
  const goodToken = await tokenFor();
  const good = await worker.fetch(await apiRequest('/api/admin/projects', { token: goodToken }), makeEnv());
  assert.equal(good.status, 200);

  const otherKeys = await webcrypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const wrongSignature = await worker.fetch(await apiRequest('/api/admin/projects', { token: await tokenFor({}, otherKeys) }), makeEnv());
  assert.equal(wrongSignature.status, 401);

  for (const claims of [
    { iss: 'https://untrusted.cloudflareaccess.com' },
    { aud: 'wrong-audience' },
    { exp: Math.floor(Date.now() / 1000) - 1 },
  ]) {
    const response = await worker.fetch(await apiRequest('/api/admin/projects', { token: await tokenFor(claims) }), makeEnv());
    assert.equal(response.status, 401);
  }

  const wrongIdentity = await worker.fetch(
    await apiRequest('/api/admin/projects', { token: await tokenFor({ email: 'someone@example.com' }) }),
    makeEnv(),
  );
  assert.equal(wrongIdentity.status, 403);
});

test('malformed and absent Access JWTs are rejected before administrative database access', async () => {
  const db = createDb();
  const missing = await worker.fetch(await apiRequest('/api/admin/projects'), makeEnv({ db }));
  assert.equal(missing.status, 401);

  const malformed = await worker.fetch(
    await apiRequest('/api/admin/projects', { token: 'not.a.jwt' }),
    makeEnv({ db }),
  );
  assert.equal(malformed.status, 401);
  assert.equal(db.calls.length, 0);
});

test('administrative writes require same-origin JSON and reject invalid fields before database access', async () => {
  const db = createDb();
  const token = await tokenFor();
  const payload = {
    slug: 'bad slug', category: 'client', status: 'draft', display_order: 0,
    translations: { es: { title: 'Test' } }, technologies: [],
  };
  const crossOrigin = await worker.fetch(
    await apiRequest('/api/admin/projects', { method: 'POST', body: payload, token, origin: 'https://attacker.test' }),
    makeEnv({ db }),
  );
  assert.equal(crossOrigin.status, 403);

  const invalid = await worker.fetch(
    await apiRequest('/api/admin/projects', { method: 'POST', body: payload, token, origin: 'https://portfolio.test' }),
    makeEnv({ db }),
  );
  assert.equal(invalid.status, 400);
  assert.equal(db.calls.length, 0);
});

test('administrative API rejects OPTIONS and unsupported methods and does not enable CORS', async () => {
  const token = await tokenFor();
  for (const method of ['OPTIONS', 'PATCH']) {
    const response = await worker.fetch(
      await apiRequest('/api/admin/projects', { method, token, origin: 'https://portfolio.test' }),
      makeEnv(),
    );
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
  }
});

test('valid project creation uses bound values for project, translation, and technology writes', async () => {
  const db = createDb();
  const token = await tokenFor();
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
  assert.equal(db.calls[0].sql.includes('VALUES (?, ?, ?, ?, ?, ?, ?)'), true);
  assert.deepEqual(db.calls[0].values, ['new-project', 'client', null, null, null, 'draft', 10]);
  assert.ok(db.calls.some((call) => call.sql.includes('INSERT INTO project_translations') && call.values[2] === 'New project'));
  assert.ok(db.calls.some((call) => call.sql.includes('INSERT INTO project_technologies') && call.values[1] === 'Django'));
});

test('admin API edits multilingual content, technologies, status, ordering, and deletion', async () => {
  const token = await tokenFor();
  const db = createDb();
  const env = makeEnv({ db });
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

  const token = await tokenFor();
  const tooLarge = await worker.fetch(new Request('https://portfolio.test/api/admin/projects', {
    method: 'POST',
    headers: {
      'Cf-Access-Jwt-Assertion': token,
      'Content-Type': 'application/json',
      Origin: 'https://portfolio.test',
      'Content-Length': '70000',
    },
    body: '{}',
  }), makeEnv());
  assert.equal(tooLarge.status, 413);

  const oversizedStream = await worker.fetch(new Request('https://portfolio.test/api/admin/projects', {
    method: 'POST',
    headers: {
      'Cf-Access-Jwt-Assertion': token,
      'Content-Type': 'application/json',
      Origin: 'https://portfolio.test',
      'Content-Length': '1',
    },
    body: JSON.stringify({ large: 'x'.repeat(70 * 1024) }),
  }), makeEnv());
  assert.equal(oversizedStream.status, 413);
});

test('authorized valid image upload stores a generated project key and registers metadata', async () => {
  const token = await tokenFor();
  const db = createDb();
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
  const token = await tokenFor();
  const formats = [
    ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['png', 'image/png'],
    ['webp', 'image/webp'], ['avif', 'image/avif'],
  ];
  for (const [extension, mime] of formats) {
    const response = await worker.fetch(
      await imageRequest('/api/admin/projects/1/images', {
        token, filename: `upload.${extension}`, mime, bytes: imageFixture(extension),
      }),
      makeEnv(),
    );
    assert.equal(response.status, 201, `${extension} should be accepted`);
  }
});

test('image upload rejects invalid content, mismatched MIME, and malicious filenames', async () => {
  const token = await tokenFor();
  for (const input of [
    { bytes: new TextEncoder().encode('<script>'), filename: 'image.png', mime: 'image/png' },
    { bytes: pngBytes(), filename: 'image.png', mime: 'image/jpeg' },
    { bytes: pngBytes(), filename: '../../evil.png', mime: 'image/png' },
  ]) {
    const response = await worker.fetch(
      await imageRequest('/api/admin/projects/1/images', { token, ...input }),
      makeEnv(),
    );
    assert.equal(response.status, 400);
  }
});

test('image upload enforces the configured limit and authorization before storage', async () => {
  const token = await tokenFor();
  const tooLarge = await worker.fetch(
    await imageRequest('/api/admin/projects/1/images', { token, bytes: pngBytes(100), filename: 'large.png', maxImageBytes: 16 }),
    makeEnv({ maxImageBytes: 16 }),
  );
  assert.equal(tooLarge.status, 413);

  const db = createDb();
  const images = createImages();
  const missingToken = await worker.fetch(
    await imageRequest('/api/admin/projects/1/images', { token: undefined }),
    makeEnv({ db, images }),
  );
  assert.equal(missingToken.status, 401);
  assert.equal(db.calls.length, 0);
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
  const missingAdminDelete = await worker.fetch(
    await apiRequest('/api/admin/images/999', { method: 'DELETE', token: await tokenFor(), origin: 'https://portfolio.test' }),
    makeEnv({ db: createDb(), images }),
  );
  assert.equal(missingAdminDelete.status, 404);
});

test('authenticated admin image preview can display draft images without making them public', async () => {
  const key = 'projects/client-project/550e8400-e29b-41d4-a716-446655440000.png';
  const images = createImages();
  images.objects.set(key, { bytes: pngBytes(), options: {} });
  const db = createDb({ storedImage: { id: 88, key }, projectStatus: 'draft' });
  const token = await tokenFor();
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
  const token = await tokenFor();
  const db = createDb({ storedImage: { id: 88, key, cover: true } });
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
  const token = await tokenFor();
  const uploadFailure = await worker.fetch(
    await imageRequest('/api/admin/projects/1/images', { token }),
    makeEnv({ images: createImages({ failPut: true }) }),
  );
  assert.equal(uploadFailure.status, 503);

  const key = 'projects/client-project/550e8400-e29b-41d4-a716-446655440000.png';
  const readFailure = await worker.fetch(
    new Request(`https://portfolio.test/media/${key}`),
    makeEnv({ db: createDb({ storedImage: { id: 88, key } }), images: createImages({ failGet: true }) }),
  );
  assert.equal(readFailure.status, 503);

  const deleteFailureDb = createDb({ storedImage: { id: 88, key } });
  const deleteFailure = await worker.fetch(
    await apiRequest('/api/admin/images/88', { method: 'DELETE', token, origin: 'https://portfolio.test' }),
    makeEnv({ db: deleteFailureDb, images: createImages({ failDelete: true }) }),
  );
  assert.equal(deleteFailure.status, 503);
  assert.equal(deleteFailureDb.calls.some((call) => call.sql === 'BATCH'), false);

  const metadataFailureImages = createImages();
  const metadataFailure = await worker.fetch(
    await imageRequest('/api/admin/projects/1/images', { token, fields: { cover: 'true' } }),
    makeEnv({ db: createDb({ failImageInsert: true }), images: metadataFailureImages }),
  );
  assert.equal(metadataFailure.status, 503);
  assert.equal((await metadataFailure.json()).error.code, 'image_metadata_failed');
  assert.equal(metadataFailureImages.objects.size, 0);

  const partialKey = 'projects/client-project/550e8400-e29b-41d4-a716-446655440000.png';
  const partialImages = createImages();
  partialImages.objects.set(partialKey, { bytes: pngBytes(), options: {} });
  const partialDelete = await worker.fetch(
    await apiRequest('/api/admin/images/88', { method: 'DELETE', token, origin: 'https://portfolio.test' }),
    makeEnv({ db: createDb({ storedImage: { id: 88, key: partialKey }, failBatch: true }), images: partialImages }),
  );
  assert.equal(partialDelete.status, 503);
  assert.equal((await partialDelete.json()).error.code, 'image_delete_partial_failure');
  assert.equal(partialImages.objects.has(partialKey), false);
});
