function kvImages(kv) {
  const wrap = (key, value, meta) => {
    const contentType = meta?.contentType || 'application/octet-stream';
    return {
      key,
      body: value,
      size: value.byteLength,
      httpEtag: `"${key}"`,
      httpMetadata: { contentType },
      writeHttpMetadata(headers) { headers.set('content-type', contentType); },
      arrayBuffer: async () => value
    };
  };
  return {
    async put(key, value, options = {}) {
      const bytes = value instanceof ArrayBuffer
        ? value
        : ArrayBuffer.isView(value)
          ? value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength)
          : await new Response(value).arrayBuffer();
      const contentType = options.httpMetadata?.contentType || 'application/octet-stream';
      await kv.put(key, bytes, { metadata: { contentType } });
      return { key };
    },
    async get(key) {
      const { value, metadata } = await kv.getWithMetadata(key, 'arrayBuffer');
      return value ? wrap(key, value, metadata) : null;
    },
    async head(key) { return this.get(key); },
    async delete(key) { await kv.delete(key); }
  };
}
const images = (env) => kvImages(env.IMAGES);
const LANGUAGES = ['es', 'pt', 'en'];
const MAX_JSON_BYTES = 64 * 1024;
const SESSION_COOKIE = '__Host-admin_session';
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const LOGIN_WINDOW_SECONDS = 15 * 60;
const LOGIN_MAX_ATTEMPTS = 5;
const DEFAULT_MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_BYTES_LIMIT = 10 * 1024 * 1024;
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;
const MAX_IMAGES_PER_PROJECT = 50;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const IMAGE_KEY_PATTERN = /^projects\/[a-z0-9]+(?:-[a-z0-9]+)*\/[a-zA-Z0-9][a-zA-Z0-9._/-]*$/;
const TECHNOLOGY_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} .+#&()/-]*$/u;
const IMAGE_TYPES = {
  jpg: { mime: 'image/jpeg', signature: (bytes) => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff },
  jpeg: { mime: 'image/jpeg', signature: (bytes) => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff },
  png: { mime: 'image/png', signature: (bytes) => bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value) },
  webp: { mime: 'image/webp', signature: (bytes) => bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP' },
  avif: { mime: 'image/avif', signature: (bytes) => bytes.length >= 12 && ascii(bytes, 4, 4) === 'ftyp' && ['avif', 'avis'].includes(ascii(bytes, 8, 4)) },
};

const encoder = new TextEncoder();

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      ...headers,
    },
  });
}

function errorResponse(status, code, message, headers = {}) {
  return json({ error: { code, message } }, status, headers);
}

function cleanText(value, field, max, { optional = true } = {}) {
  if (value === undefined || value === null) {
    if (optional) return null;
    throw new HttpError(400, 'invalid_input', `${field} is required.`);
  }
  if (typeof value !== 'string') {
    throw new HttpError(400, 'invalid_input', `${field} must be a string.`);
  }
  const result = value.trim();
  if (!optional && !result) {
    throw new HttpError(400, 'invalid_input', `${field} is required.`);
  }
  if (result.length > max) {
    throw new HttpError(400, 'invalid_input', `${field} exceeds the maximum length.`);
  }
  return result || null;
}

function validatedUrl(value, field) {
  const text = cleanText(value, field, 2048);
  if (text === null) return null;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new HttpError(400, 'invalid_input', `${field} must be a valid URL.`);
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new HttpError(400, 'invalid_input', `${field} must use HTTP or HTTPS and cannot contain credentials.`);
  }
  return url.href;
}

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function encodeBase64Url(value) {
  let binary = '';
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function sessionSecret(env) {
  return typeof env.SESSION_SECRET === 'string' && encoder.encode(env.SESSION_SECRET).length >= 32
    ? env.SESSION_SECRET : null;
}

function authConfigured(env) {
  return typeof env.ADMIN_PASSWORD === 'string' && env.ADMIN_PASSWORD.length >= 12 && env.ADMIN_PASSWORD.length <= 1024 && sessionSecret(env);
}

async function hmac(secret, value) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, typeof value === 'string' ? encoder.encode(value) : value));
}

async function opaqueHash(secret, value) {
  return encodeBase64Url(await hmac(secret, value));
}

function cookies(request) {
  return Object.fromEntries((request.headers.get('cookie') || '').split(';').map((item) => {
    const index = item.indexOf('=');
    return index < 0 ? ['', ''] : [item.slice(0, index).trim(), item.slice(index + 1).trim()];
  }).filter(([key]) => key));
}

function sessionCookie(value, maxAge = SESSION_TTL_SECONDS) {
  return `${SESSION_COOKIE}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}

async function createSession(env) {
  const now = Math.floor(Date.now() / 1000);
  const sidBytes = crypto.getRandomValues(new Uint8Array(32));
  const sid = encodeBase64Url(sidBytes);
  const payload = encodeBase64Url(encoder.encode(JSON.stringify({ sid, iat: now, exp: now + SESSION_TTL_SECONDS })));
  const signature = encodeBase64Url(await hmac(sessionSecret(env), payload));
  const sessionHash = await opaqueHash(sessionSecret(env), `session:${sid}`);
  await env.DB.prepare('INSERT INTO admin_sessions (session_hash, expires_at) VALUES (?, ?)').bind(sessionHash, now + SESSION_TTL_SECONDS).run();
  return `${payload}.${signature}`;
}

async function verifySession(request, env) {
  const token = cookies(request)[SESSION_COOKIE];
  if (!token || token.length > 2048) return { ok: false, response: errorResponse(401, 'unauthorized', 'A valid admin session is required.') };
  if (!authConfigured(env)) return { ok: false, response: errorResponse(401, 'unauthorized', 'A valid admin session is required.') };
  const parts = token.split('.');
  try {
    if (parts.length !== 2) throw new Error('Malformed token');
    const expected = await hmac(sessionSecret(env), parts[0]);
    const actual = decodeBase64Url(parts[1]);
    let difference = expected.length ^ actual.length;
    for (let i = 0; i < expected.length; i += 1) difference |= expected[i] ^ (actual[i] || 0);
    if (difference) throw new Error('Invalid signature');
    const payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
    const now = Math.floor(Date.now() / 1000);
    if (!/^[A-Za-z0-9_-]{40,50}$/.test(payload.sid) || !Number.isInteger(payload.iat) || !Number.isInteger(payload.exp)
      || payload.iat > now + 60 || payload.exp <= now || payload.exp - payload.iat !== SESSION_TTL_SECONDS || payload.iat > now) {
      throw new Error('Invalid or expired session');
    }
    const hash = await opaqueHash(sessionSecret(env), `session:${payload.sid}`);
    let row;
    try {
      row = await env.DB.prepare('SELECT expires_at FROM admin_sessions WHERE session_hash = ?').bind(hash).first();
    } catch {
      return { ok: false, response: errorResponse(503, 'auth_storage_unavailable', 'Admin session storage is unavailable.') };
    }
    if (!row || !Number.isInteger(row.expires_at) || row.expires_at <= now) throw new Error('Revoked session');
    return { ok: true, hash };
  } catch {
    return { ok: false, response: errorResponse(401, 'unauthorized', 'A valid admin session is required.') };
  }
}

async function loginRateLimit(env, request, now) {
  const source = request.headers.get('CF-Connecting-IP') || 'unknown';
  const sourceHash = await opaqueHash(sessionSecret(env), `login-source:${source}`);
  const row = await env.DB.prepare('SELECT window_started, attempts, blocked_until FROM admin_login_attempts WHERE source_hash = ?').bind(sourceHash).first();
  if (row?.blocked_until > now) return { blocked: true, retryAfter: row.blocked_until - now, sourceHash };
  return { blocked: false, sourceHash, window: now - (now % LOGIN_WINDOW_SECONDS) };
}

async function recordLoginFailure(env, rate, now) {
  const window = now - (now % LOGIN_WINDOW_SECONDS);
  return env.DB.prepare(`INSERT INTO admin_login_attempts (source_hash, window_started, attempts, blocked_until)
    VALUES (?, ?, 1, NULL) ON CONFLICT(source_hash) DO UPDATE SET
    attempts = CASE WHEN window_started = excluded.window_started THEN attempts + 1 ELSE 1 END,
    blocked_until = CASE WHEN (CASE WHEN window_started = excluded.window_started THEN attempts + 1 ELSE 1 END) >= ? THEN excluded.window_started + ? ELSE NULL END,
    window_started = excluded.window_started RETURNING attempts, blocked_until`)
    .bind(rate.sourceHash, window, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_SECONDS).first();
}

async function handleAuth(request, env, pathname) {
  if (pathname === '/api/auth/session') {
    if (request.method !== 'GET') return errorResponse(405, 'method_not_allowed', 'Method not allowed.', { allow: 'GET' });
    const session = await verifySession(request, env);
    if (session.ok) return json({ authenticated: true });
    if (session.response.status === 503) return session.response;
    return json({ authenticated: false });
  }
  if (pathname === '/api/auth/login') {
    if (request.method !== 'POST') return errorResponse(405, 'method_not_allowed', 'Method not allowed.', { allow: 'POST' });
    requireSameOrigin(request);
    if (!authConfigured(env)) return errorResponse(503, 'auth_not_configured', 'Admin authentication is not configured.');
    const body = await readJson(request);
    assertOnlyKeys(body, ['password'], 'login');
    if (typeof body.password !== 'string' || body.password.length < 1 || body.password.length > 1024) throw new HttpError(400, 'invalid_input', 'Enter a valid password.');
    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').bind(now).run();
    await env.DB.prepare('DELETE FROM admin_login_attempts WHERE window_started < ? AND (blocked_until IS NULL OR blocked_until <= ?)').bind(now - LOGIN_WINDOW_SECONDS, now).run();
    const rate = await loginRateLimit(env, request, now);
    if (rate.blocked) return errorResponse(429, 'login_rate_limited', 'Too many failed attempts. Try again later.', { 'retry-after': String(rate.retryAfter) });
    const [provided, expected] = await Promise.all([hmac(sessionSecret(env), body.password), hmac(sessionSecret(env), env.ADMIN_PASSWORD)]);
    let difference = provided.length ^ expected.length;
    for (let i = 0; i < expected.length; i += 1) difference |= provided[i] ^ expected[i];
    if (difference) {
      const result = await recordLoginFailure(env, rate, now);
      if (result?.blocked_until > now) return errorResponse(429, 'login_rate_limited', 'Too many failed attempts. Try again later.', { 'retry-after': String(result.blocked_until - now) });
      return errorResponse(401, 'invalid_credentials', 'The password is incorrect.');
    }
    await env.DB.prepare('DELETE FROM admin_login_attempts WHERE source_hash = ?').bind(rate.sourceHash).run();
    const token = await createSession(env);
    return json({ authenticated: true }, 200, { 'set-cookie': sessionCookie(token) });
  }
  if (pathname === '/api/auth/logout') {
    if (request.method !== 'POST') return errorResponse(405, 'method_not_allowed', 'Method not allowed.', { allow: 'POST' });
    requireSameOrigin(request);
    const clearCookie = { 'set-cookie': sessionCookie('', 0) };
    try {
      if (authConfigured(env)) {
        const session = await verifySession(request, env);
        if (session.response?.status === 503) return errorResponse(503, 'auth_storage_unavailable', 'Admin session storage is unavailable.', clearCookie);
        if (session.ok) await env.DB.prepare('DELETE FROM admin_sessions WHERE session_hash = ?').bind(session.hash).run();
      }
    } catch {
      return errorResponse(503, 'session_revocation_failed', 'The admin session could not be revoked. Try again; this browser cookie has been cleared.', clearCookie);
    }
    return json({ authenticated: false }, 200, clearCookie);
  }
  return errorResponse(404, 'not_found', 'API endpoint not found.');
}

async function readJson(request) {
  const contentType = request.headers.get('content-type') || '';
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    throw new HttpError(415, 'unsupported_media_type', 'Send the request body as application/json.');
  }
  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (declaredLength > MAX_JSON_BYTES) throw new HttpError(413, 'payload_too_large', 'Request body is too large.');
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'invalid_json', 'Request body is required.');
  const chunks = [];
  let byteLength = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    byteLength += value.byteLength;
    if (byteLength > MAX_JSON_BYTES) {
      await reader.cancel();
      throw new HttpError(413, 'payload_too_large', 'Request body is too large.');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let value;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new HttpError(400, 'invalid_json', 'Request body must contain valid JSON.');
  }
  if (!value || Array.isArray(value) || typeof value !== 'object') {
    throw new HttpError(400, 'invalid_json', 'Request body must be a JSON object.');
  }
  return value;
}

function ascii(bytes, start, length) {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

function configuredImageLimit(env) {
  if (env.R2_MAX_IMAGE_BYTES === undefined || env.R2_MAX_IMAGE_BYTES === '') return DEFAULT_MAX_IMAGE_BYTES;
  const limit = Number(env.R2_MAX_IMAGE_BYTES);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_IMAGE_BYTES_LIMIT) {
    throw new HttpError(503, 'image_limit_not_configured', `O limite de upload deve ser um n\u00famero inteiro de 1 a ${MAX_IMAGE_BYTES_LIMIT}.`);
  }
  return limit;
}

async function readBoundedBody(request, maximumBytes) {
  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (declaredLength > maximumBytes) throw new HttpError(413, 'payload_too_large', 'Image upload request is too large.');
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'invalid_upload', 'Image upload body is required.');
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maximumBytes) {
      await reader.cancel();
      throw new HttpError(413, 'payload_too_large', 'Image upload request is too large.');
    }
    chunks.push(value);
  }
  const body = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

async function parseImageUpload(request, env) {
  const maxBytes = configuredImageLimit(env);
  const contentType = request.headers.get('content-type') || '';
  if (!/^multipart\/form-data\s*;\s*boundary=/i.test(contentType)) {
    throw new HttpError(415, 'unsupported_media_type', 'Send the image as multipart/form-data.');
  }
  const body = await readBoundedBody(request, maxBytes + MULTIPART_OVERHEAD_BYTES);
  let form;
  try {
    form = await new Request(request.url, { method: 'POST', headers: request.headers, body }).formData();
  } catch {
    throw new HttpError(400, 'invalid_upload', 'Multipart image data is invalid.');
  }
  const allowedFields = ['file', 'alt_text', 'display_order', 'cover'];
  for (const [field] of form.entries()) {
    if (!allowedFields.includes(field)) throw new HttpError(400, 'invalid_input', 'Upload contains an unsupported field.');
    if (form.getAll(field).length !== 1) throw new HttpError(400, 'invalid_input', `Upload field ${field} must occur once.`);
  }
  const file = form.get('file');
  if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') {
    throw new HttpError(400, 'invalid_input', 'Upload must contain one image file in the file field.');
  }
  if (file.size < 1 || file.size > maxBytes) throw new HttpError(413, 'payload_too_large', 'Image file is empty or exceeds the configured limit.');
  if (!/^[A-Za-z0-9][A-Za-z0-9._ -]{0,119}\.(jpg|jpeg|png|webp|avif)$/i.test(file.name) || /[\\/]/.test(file.name)) {
    throw new HttpError(400, 'invalid_filename', 'Use a simple filename ending in JPG, JPEG, PNG, WebP, or AVIF.');
  }
  const extension = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase();
  const type = IMAGE_TYPES[extension];
  if (file.type.toLowerCase() !== type.mime) throw new HttpError(400, 'invalid_image_type', 'File extension and MIME type do not match an allowed image format.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length !== file.size || !type.signature(bytes)) {
    throw new HttpError(400, 'invalid_image_content', 'File content does not match the declared image format.');
  }

  const altText = cleanText(form.get('alt_text'), 'alt_text', 300);
  const orderValue = form.get('display_order');
  let displayOrder = null;
  if (orderValue !== null) {
    if (!/^\d{1,6}$/.test(orderValue) || Number(orderValue) > 100000) {
      throw new HttpError(400, 'invalid_input', 'display_order must be an integer from 0 to 100000.');
    }
    displayOrder = Number(orderValue);
  }
  const coverValue = form.get('cover');
  if (coverValue !== null && !['true', 'false'].includes(coverValue)) {
    throw new HttpError(400, 'invalid_input', 'cover must be true or false.');
  }
  return { bytes, extension, mime: type.mime, altText, displayOrder, cover: coverValue === 'true' };
}

function publicImageUrl(imageKey) {
  return `/media/${imageKey}`;
}

async function uploadProjectImage(request, env, projectId, project) {
  if (!env.IMAGES) return errorResponse(503, 'r2_not_configured', 'Armazenamento de imagens n\u00e3o configurado.');
  const upload = await parseImageUpload(request, env);
  const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM project_images WHERE project_id = ?').bind(projectId).first();
  if (count?.count >= MAX_IMAGES_PER_PROJECT) return errorResponse(409, 'image_limit_reached', 'This project already has the maximum number of images.');
  if (upload.displayOrder === null) {
    const nextOrder = await env.DB.prepare('SELECT COALESCE(MAX(display_order), -1) + 1 AS next_order FROM project_images WHERE project_id = ?').bind(projectId).first();
    upload.displayOrder = nextOrder?.next_order || 0;
  }

  const filename = `${crypto.randomUUID()}.${upload.extension}`;
  const imageKey = `projects/${project.slug}/${filename}`;
  try {
    await images(env).put(imageKey, upload.bytes, {
      httpMetadata: { contentType: upload.mime, cacheControl: 'public, max-age=3600' },
      customMetadata: { projectSlug: project.slug },
    });
  } catch {
    return errorResponse(503, 'r2_unavailable', 'O armazenamento de imagens est\u00e1 temporariamente indispon\u00edvel.');
  }

  let imageId;
  try {
    const inserted = await env.DB.prepare(
      'INSERT INTO project_images (project_id, image_key, alt_text, display_order) VALUES (?, ?, ?, ?) RETURNING id',
    ).bind(projectId, imageKey, upload.altText, upload.displayOrder).first();
    if (!inserted?.id) throw new Error('D1 did not return the image ID.');
    imageId = inserted.id;
    if (upload.cover) {
      const updated = await env.DB.prepare(
        "UPDATE projects SET cover_image = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
      ).bind(imageKey, projectId).run();
      if (!updated.meta?.changes) throw new Error('Project cover could not be updated.');
    }
  } catch {
    try {
      const cleanup = [env.DB.prepare('DELETE FROM project_images WHERE image_key = ?').bind(imageKey)];
      if (upload.cover) {
        cleanup.push(env.DB.prepare(
          "UPDATE projects SET cover_image = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
        ).bind(project.cover_image || null, projectId));
      }
      await env.DB.batch(cleanup);
      await images(env).delete(imageKey);
    } catch {
      console.error('Image upload reconciliation required.', imageKey);
      return errorResponse(503, 'image_compensation_failed', 'Falha ao compensar o envio no armazenamento de imagens.');
    }
    return errorResponse(503, 'image_metadata_failed', 'N\u00e3o foi poss\u00edvel salvar os metadados; o arquivo enviado foi removido.');
  }
  return json({
    image: { id: imageId, key: imageKey, url: publicImageUrl(imageKey), alt_text: upload.altText, display_order: upload.displayOrder },
  }, 201);
}

async function serveProjectImage(request, env, pathname) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return errorResponse(405, 'method_not_allowed', 'Method not allowed.', { allow: 'GET, HEAD' });
  const match = pathname.match(/^\/media\/projects\/([a-z0-9]+(?:-[a-z0-9]+)*)\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.(jpg|jpeg|png|webp|avif)$/i);
  if (!match) return errorResponse(404, 'not_found', 'Project image not found.');
  if (!env.IMAGES) return errorResponse(503, 'r2_not_configured', 'Armazenamento de imagens n\u00e3o configurado.');
  const imageKey = `projects/${match[1]}/${match[2]}.${match[3].toLowerCase()}`;
  const image = await env.DB.prepare(
    "SELECT img.image_key FROM project_images img INNER JOIN projects p ON p.id = img.project_id WHERE p.slug = ? AND p.status = 'published' AND img.image_key = ?",
  ).bind(match[1], imageKey).first();
  if (!image) return errorResponse(404, 'not_found', 'Imagem do projeto n\u00e3o encontrada.');
  let object;
  try {
    object = request.method === 'HEAD'
      ? await images(env).head(image.image_key)
      : await images(env).get(image.image_key);
  } catch {
    return errorResponse(503, 'r2_unavailable', 'O armazenamento de imagens est\u00e1 temporariamente indispon\u00edvel.');
  }
  if (!object) return errorResponse(404, 'not_found', 'Project image not found.');
  const mime = IMAGE_TYPES[match[3].toLowerCase()].mime;
  const headers = new Headers({
    'content-type': mime,
    'cache-control': 'public, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff',
    'cross-origin-resource-policy': 'same-origin',
  });
  if (object.httpEtag) headers.set('etag', object.httpEtag);
  return new Response(request.method === 'HEAD' ? null : object.body, { status: 200, headers });
}

async function deleteProjectImage(request, env, imageId) {
  if (!env.IMAGES) return errorResponse(503, 'r2_not_configured', 'Armazenamento de imagens n\u00e3o configurado.');
  const image = await env.DB.prepare(
    'SELECT img.id, img.project_id, img.image_key, p.cover_image FROM project_images img INNER JOIN projects p ON p.id = img.project_id WHERE img.id = ?',
  ).bind(imageId).first();
  if (!image) return errorResponse(404, 'not_found', 'Imagem do projeto n\u00e3o encontrada.');

  const isCover = image.cover_image === image.image_key;
  let replacement = null;
  let confirmedCoverRemoval = false;
  if (request.body) {
    const body = await readJson(request);
    assertOnlyKeys(body, ['confirm_cover_removal', 'replacement_image_id'], 'exclus\u00e3o da imagem');
    if (body.confirm_cover_removal !== undefined && typeof body.confirm_cover_removal !== 'boolean') {
      throw new HttpError(400, 'invalid_input', 'confirm_cover_removal deve ser true ou false.');
    }
    confirmedCoverRemoval = body.confirm_cover_removal === true;
    if (body.replacement_image_id !== undefined) {
      const replacementId = body.replacement_image_id;
      if (!Number.isSafeInteger(replacementId) || replacementId <= 0 || replacementId === imageId) {
        throw new HttpError(400, 'invalid_input', 'replacement_image_id deve indicar outra imagem deste projeto.');
      }
      replacement = await env.DB.prepare(
        'SELECT id, image_key FROM project_images WHERE id = ? AND project_id = ?',
      ).bind(replacementId, image.project_id).first();
      if (!replacement) throw new HttpError(400, 'invalid_input', 'replacement_image_id deve indicar outra imagem deste projeto.');
    }
  }
  if (isCover && !replacement && !confirmedCoverRemoval) {
    return errorResponse(409, 'cover_confirmation_required', 'Escolha uma imagem substituta ou confirme a remo\u00e7\u00e3o da capa.');
  }
  if (replacement) {
    try {
      if (!await images(env).head(replacement.image_key)) {
        return errorResponse(409, 'replacement_image_missing', 'A imagem substituta n\u00e3o est\u00e1 dispon\u00edvel no armazenamento de imagens.');
      }
    } catch {
      return errorResponse(503, 'r2_unavailable', 'O armazenamento de imagens est\u00e1 temporariamente indispon\u00edvel.');
    }
  }

  try {
    const statements = [];
    if (isCover) {
      statements.push(env.DB.prepare(
        "UPDATE projects SET cover_image = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
      ).bind(replacement?.image_key || null, image.project_id));
    }
    statements.push(env.DB.prepare('DELETE FROM project_images WHERE id = ?').bind(imageId));
    await env.DB.batch(statements);
  } catch {
    console.error('Image metadata deletion failed.', imageId, image.image_key);
    return errorResponse(503, 'image_delete_partial_failure', 'Os metadados da imagem n\u00e3o puderam ser atualizados.');
  }
  try {
    await images(env).delete(image.image_key);
  } catch (error) {
    console.error('Orphaned image in image storage; D1 metadata was removed.', imageId, image.image_key, error);
  }
  return json({ deleted: true, cover_image: isCover ? (replacement?.image_key || null) : image.cover_image });
}

async function serveAdminProjectImage(request, env, imageId) {
  if (!env.IMAGES) return errorResponse(503, 'r2_not_configured', 'Armazenamento de imagens n\u00e3o configurado.');
  const image = await env.DB.prepare('SELECT image_key FROM project_images WHERE id = ?').bind(imageId).first();
  if (!image) return errorResponse(404, 'not_found', 'Project image not found.');
  const match = image.image_key.match(/^projects\/[a-z0-9]+(?:-[a-z0-9]+)*\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|avif)$/i);
  if (!match) return errorResponse(404, 'not_found', 'Project image not found.');
  let object;
  try {
    object = request.method === 'HEAD'
      ? await images(env).head(image.image_key)
      : await images(env).get(image.image_key);
  } catch {
    return errorResponse(503, 'r2_unavailable', 'O armazenamento de imagens est\u00e1 temporariamente indispon\u00edvel.');
  }
  if (!object) return errorResponse(404, 'not_found', 'Project image not found.');
  return new Response(request.method === 'HEAD' ? null : object.body, {
    status: 200,
    headers: {
      'content-type': IMAGE_TYPES[match[1].toLowerCase()].mime,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      'content-disposition': 'inline',
      ...(object.httpEtag ? { etag: object.httpEtag } : {}),
    },
  });
}

function assertOnlyKeys(value, allowed, field) {
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new HttpError(400, 'invalid_input', `${field} contains unsupported fields.`);
}

function validateTranslations(value) {
  if (!value || Array.isArray(value) || typeof value !== 'object') {
    throw new HttpError(400, 'invalid_input', 'translations must be an object keyed by es, pt, or en.');
  }
  assertOnlyKeys(value, LANGUAGES, 'translations');
  const result = {};
  for (const language of LANGUAGES) {
    const translation = value[language];
    if (translation === undefined || translation === null) {
      result[language] = { title: null, type: null, description: null };
      continue;
    }
    if (Array.isArray(translation) || typeof translation !== 'object') {
      throw new HttpError(400, 'invalid_input', `translations.${language} must be an object.`);
    }
    assertOnlyKeys(translation, ['title', 'type', 'description'], `translations.${language}`);
    result[language] = {
      title: cleanText(translation.title, `translations.${language}.title`, 160),
      type: cleanText(translation.type, `translations.${language}.type`, 160),
      description: cleanText(translation.description, `translations.${language}.description`, 5000),
    };
  }
  if (!LANGUAGES.some((language) => result[language].title)) {
    throw new HttpError(400, 'invalid_input', 'A title in at least one language is required.');
  }
  return result;
}

function validateProject(value) {
  assertOnlyKeys(value, [
    'slug', 'category', 'cover_image', 'live_url', 'repository_url', 'status',
    'display_order', 'translations', 'technologies',
  ], 'project');

  const slug = cleanText(value.slug, 'slug', 80, { optional: false });
  if (!SLUG_PATTERN.test(slug)) throw new HttpError(400, 'invalid_input', 'slug must contain lowercase letters, numbers, and single hyphens.');

  const category = value.category === undefined || value.category === null || value.category === ''
    ? null
    : value.category;
  if (category !== null && !['client', 'own'].includes(category)) {
    throw new HttpError(400, 'invalid_input', 'category must be client, own, or null.');
  }

  const status = value.status === undefined ? 'draft' : value.status;
  if (!['draft', 'published'].includes(status)) throw new HttpError(400, 'invalid_input', 'status must be draft or published.');

  const displayOrder = value.display_order === undefined ? 0 : value.display_order;
  if (!Number.isInteger(displayOrder) || displayOrder < 0 || displayOrder > 100000) {
    throw new HttpError(400, 'invalid_input', 'display_order must be an integer from 0 to 100000.');
  }

  const coverImage = cleanText(value.cover_image, 'cover_image', 500);
  if (coverImage !== null && (!IMAGE_KEY_PATTERN.test(coverImage) || coverImage.split('/').some((part) => !part || part === '.' || part === '..'))) {
    throw new HttpError(400, 'invalid_input', 'cover_image must be a safe image key for this project.');
  }

  const technologyInput = value.technologies === undefined ? [] : value.technologies;
  if (!Array.isArray(technologyInput) || technologyInput.length > 30) {
    throw new HttpError(400, 'invalid_input', 'technologies must be an array with at most 30 items.');
  }
  const technologies = technologyInput.map((item) => {
    const technology = cleanText(item, 'technology', 50, { optional: false });
    if (!TECHNOLOGY_PATTERN.test(technology)) throw new HttpError(400, 'invalid_input', 'technology contains unsupported characters.');
    return technology;
  });
  if (new Set(technologies.map((item) => item.toLowerCase())).size !== technologies.length) {
    throw new HttpError(400, 'invalid_input', 'technologies cannot contain duplicates.');
  }

  return {
    slug,
    category,
    cover_image: coverImage,
    live_url: validatedUrl(value.live_url, 'live_url'),
    repository_url: validatedUrl(value.repository_url, 'repository_url'),
    status,
    display_order: displayOrder,
    translations: validateTranslations(value.translations),
    technologies,
  };
}

async function validateProjectCover(env, projectId, project) {
  if (!project.cover_image) return;
  const image = await env.DB.prepare(
    'SELECT id FROM project_images WHERE project_id = ? AND image_key = ?',
  ).bind(projectId, project.cover_image).first();
  if (!image) throw new HttpError(400, 'invalid_input', 'cover_image must refer to an image belonging to this project.');
}

function idFromPath(value) {
  if (!/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function languageFromRequest(request) {
  const url = new URL(request.url);
  const requested = url.searchParams.get('lang');
  if (requested && LANGUAGES.includes(requested)) return requested;
  const acceptLanguage = request.headers.get('accept-language') || '';
  for (const segment of acceptLanguage.split(',')) {
    const code = segment.trim().split(';')[0].toLowerCase().split('-')[0];
    if (LANGUAGES.includes(code)) return code;
  }
  return 'es';
}

function parseJsonArray(value) {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function publicProjectSql(whereClause) {
  return `SELECT p.slug, p.category, p.cover_image, p.live_url, p.repository_url,
      p.display_order,
      COALESCE(t.title, es.title, pt.title, en.title) AS title,
      COALESCE(t.type, es.type, pt.type, en.type) AS type,
      COALESCE(t.description, es.description, pt.description, en.description) AS description,
      (SELECT json_group_array(technology) FROM project_technologies tech WHERE tech.project_id = p.id) AS technologies,
      (SELECT json_group_array(json_object('id', img.id, 'key', img.image_key, 'alt_text', img.alt_text, 'display_order', img.display_order))
         FROM project_images img WHERE img.project_id = p.id) AS images
    FROM projects p
    LEFT JOIN project_translations t ON t.project_id = p.id AND t.language = ?
    LEFT JOIN project_translations es ON es.project_id = p.id AND es.language = 'es'
    LEFT JOIN project_translations pt ON pt.project_id = p.id AND pt.language = 'pt'
    LEFT JOIN project_translations en ON en.project_id = p.id AND en.language = 'en'
    WHERE p.status = 'published' ${whereClause}`;
}

function mapPublicProject(row) {
  const images = parseJsonArray(row.images)
    .sort((a, b) => (Number(a.display_order) || 0) - (Number(b.display_order) || 0) || Number(a.id) - Number(b.id))
    .map(({ id, ...image }) => ({ ...image, url: publicImageUrl(image.key) }));
  return {
    slug: row.slug,
    category: row.category,
    cover_image: row.cover_image,
    cover_image_url: row.cover_image ? publicImageUrl(row.cover_image) : null,
    live_url: row.live_url,
    repository_url: row.repository_url,
    display_order: row.display_order,
    title: row.title,
    type: row.type,
    description: row.description,
    technologies: parseJsonArray(row.technologies),
    images,
  };
}

async function getPublishedProjects(env, language) {
  const rows = await env.DB.prepare(`${publicProjectSql('ORDER BY p.display_order, p.id')}`).bind(language).all();
  return (rows.results || []).map(mapPublicProject);
}

async function getPublishedProject(env, language, slug) {
  const row = await env.DB.prepare(`${publicProjectSql('AND p.slug = ? LIMIT 1')}`).bind(language, slug).first();
  return row ? mapPublicProject(row) : null;
}

async function loadAdminDetails(env, rows) {
  if (!rows.length) return [];
  const translations = await env.DB.prepare(
    'SELECT project_id, language, title, type, description FROM project_translations ORDER BY language',
  ).all();
  const technologies = await env.DB.prepare(
    'SELECT project_id, technology FROM project_technologies ORDER BY id',
  ).all();
  const images = await env.DB.prepare(
    'SELECT id, project_id, image_key, alt_text, display_order FROM project_images ORDER BY display_order, id',
  ).all();
  const translationsByProject = new Map();
  const technologiesByProject = new Map();
  const imagesByProject = new Map();
  for (const item of translations.results || []) {
    const values = translationsByProject.get(item.project_id) || {};
    values[item.language] = { title: item.title, type: item.type, description: item.description };
    translationsByProject.set(item.project_id, values);
  }
  for (const item of technologies.results || []) {
    const values = technologiesByProject.get(item.project_id) || [];
    values.push(item.technology);
    technologiesByProject.set(item.project_id, values);
  }
  for (const item of images.results || []) {
    const values = imagesByProject.get(item.project_id) || [];
    values.push({
      id: item.id,
      key: item.image_key,
      url: publicImageUrl(item.image_key),
      admin_url: `/api/admin/images/${item.id}/content`,
      alt_text: item.alt_text,
      display_order: item.display_order,
    });
    imagesByProject.set(item.project_id, values);
  }
  return rows.map((row) => ({
    ...row,
    translations: translationsByProject.get(row.id) || {},
    technologies: technologiesByProject.get(row.id) || [],
    images: imagesByProject.get(row.id) || [],
  }));
}

async function adminList(env) {
  const rows = await env.DB.prepare(
    'SELECT id, slug, category, cover_image, live_url, repository_url, status, display_order, created_at, updated_at FROM projects ORDER BY display_order, id',
  ).all();
  const projects = await loadAdminDetails(env, rows.results || []);
  return {
    projects,
    totals: {
      all: projects.length,
      published: projects.filter((project) => project.status === 'published').length,
      draft: projects.filter((project) => project.status === 'draft').length,
      latest: [...projects].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5),
    },
  };
}

async function adminProject(env, id) {
  const row = await env.DB.prepare(
    'SELECT id, slug, category, cover_image, live_url, repository_url, status, display_order, created_at, updated_at FROM projects WHERE id = ?',
  ).bind(id).first();
  if (!row) return null;
  return (await loadAdminDetails(env, [row]))[0];
}

async function existsProject(env, id) {
  return Boolean(await env.DB.prepare('SELECT id FROM projects WHERE id = ?').bind(id).first());
}

function requireSameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin || origin !== new URL(request.url).origin) {
    throw new HttpError(403, 'origin_forbidden', 'Administrative changes must come from this site.');
  }
}

function insertProjectStatements(env, projectId, project) {
  const statements = [];
  for (const language of LANGUAGES) {
    const translation = project.translations[language];
    if (translation.title || translation.type || translation.description) {
      statements.push(env.DB.prepare(
        'INSERT INTO project_translations (project_id, language, title, type, description) VALUES (?, ?, ?, ?, ?)',
      ).bind(projectId, language, translation.title, translation.type, translation.description));
    }
  }
  for (const technology of project.technologies) {
    statements.push(env.DB.prepare(
      'INSERT INTO project_technologies (project_id, technology) VALUES (?, ?)',
    ).bind(projectId, technology));
  }
  return statements;
}

async function createProject(env, project) {
  const insert = await env.DB.prepare(
    'INSERT INTO projects (slug, category, cover_image, live_url, repository_url, status, display_order) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id',
  ).bind(project.slug, project.category, project.cover_image, project.live_url, project.repository_url, project.status, project.display_order).first();
  if (!insert?.id) throw new Error('Database did not return the new project ID.');
  try {
    const statements = insertProjectStatements(env, insert.id, project);
    if (statements.length) await env.DB.batch(statements);
  } catch (error) {
    await env.DB.prepare('DELETE FROM projects WHERE id = ?').bind(insert.id).run();
    throw error;
  }
  return adminProject(env, insert.id);
}

async function updateProject(env, id, project) {
  const statements = [env.DB.prepare(
    "UPDATE projects SET slug = ?, category = ?, cover_image = ?, live_url = ?, repository_url = ?, status = ?, display_order = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
  ).bind(project.slug, project.category, project.cover_image, project.live_url, project.repository_url, project.status, project.display_order, id)];
  statements.push(env.DB.prepare('DELETE FROM project_translations WHERE project_id = ?').bind(id));
  statements.push(env.DB.prepare('DELETE FROM project_technologies WHERE project_id = ?').bind(id));
  statements.push(...insertProjectStatements(env, id, project));
  await env.DB.batch(statements);
  return adminProject(env, id);
}

async function handleProjectAdmin(request, env, segments) {
  const method = request.method;
  if (segments.length === 0) {
    if (method === 'GET') return json(await adminList(env));
    if (method === 'POST') {
      requireSameOrigin(request);
      const body = await readJson(request);
      const project = validateProject(body);
      await validateProjectCover(env, null, project);
      try {
        return json({ project: await createProject(env, project) }, 201);
      } catch (error) {
        if (String(error?.message || '').includes('UNIQUE constraint failed: projects.slug')) {
          throw new HttpError(409, 'slug_conflict', 'A project with this slug already exists.');
        }
        throw error;
      }
    }
    return errorResponse(405, 'method_not_allowed', 'Method not allowed.');
  }

  const id = idFromPath(segments[0]);
  if (!id) return errorResponse(404, 'not_found', 'Project not found.');
  if (segments.length === 1) {
    if (method === 'GET') {
      const project = await adminProject(env, id);
      return project ? json({ project }) : errorResponse(404, 'not_found', 'Project not found.');
    }
    if (method === 'PUT') {
      requireSameOrigin(request);
      if (!await existsProject(env, id)) return errorResponse(404, 'not_found', 'Project not found.');
      const project = validateProject(await readJson(request));
      await validateProjectCover(env, id, project);
      try {
        return json({ project: await updateProject(env, id, project) });
      } catch (error) {
        if (String(error?.message || '').includes('UNIQUE constraint failed: projects.slug')) {
          throw new HttpError(409, 'slug_conflict', 'A project with this slug already exists.');
        }
        throw error;
      }
    }
    if (method === 'DELETE') {
      requireSameOrigin(request);
      if (!await existsProject(env, id)) return errorResponse(404, 'not_found', 'Project not found.');
      const imageCount = await env.DB.prepare('SELECT COUNT(*) AS count FROM project_images WHERE project_id = ?').bind(id).first();
      if (imageCount?.count) {
        return errorResponse(409, 'r2_cleanup_required', 'Remova as imagens do armazenamento antes de excluir este projeto.');
      }
      await env.DB.prepare('DELETE FROM projects WHERE id = ?').bind(id).run();
      return json({ deleted: true });
    }
  }

  if (segments.length === 2 && segments[1] === 'status' && method === 'PATCH') {
    requireSameOrigin(request);
    const body = await readJson(request);
    assertOnlyKeys(body, ['status'], 'status');
    if (!['draft', 'published'].includes(body.status)) throw new HttpError(400, 'invalid_input', 'status must be draft or published.');
    const result = await env.DB.prepare(
      "UPDATE projects SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
    ).bind(body.status, id).run();
    if (!result.meta?.changes) return errorResponse(404, 'not_found', 'Project not found.');
    return json({ project: await adminProject(env, id) });
  }

  if (segments.length === 2 && segments[1] === 'order' && method === 'PATCH') {
    requireSameOrigin(request);
    const body = await readJson(request);
    assertOnlyKeys(body, ['display_order'], 'order');
    if (!Number.isInteger(body.display_order) || body.display_order < 0 || body.display_order > 100000) {
      throw new HttpError(400, 'invalid_input', 'display_order must be an integer from 0 to 100000.');
    }
    const result = await env.DB.prepare(
      "UPDATE projects SET display_order = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
    ).bind(body.display_order, id).run();
    if (!result.meta?.changes) return errorResponse(404, 'not_found', 'Project not found.');
    return json({ project: await adminProject(env, id) });
  }

  if (segments.length === 2 && segments[1] === 'images' && method === 'POST') {
    requireSameOrigin(request);
    const project = await env.DB.prepare('SELECT id, slug, cover_image FROM projects WHERE id = ?').bind(id).first();
    if (!project) return errorResponse(404, 'not_found', 'Project not found.');
    return uploadProjectImage(request, env, id, project);
  }
  return errorResponse(405, 'method_not_allowed', 'Method not allowed.');
}

async function handleAdmin(request, env, pathname) {
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    if (!env.ASSETS) return errorResponse(404, 'not_found', 'Administrative interface not found.');
    return env.ASSETS.fetch(request);
  }
  const identity = await verifySession(request, env);
  if (!identity.ok) return identity.response;
  if ((request.method === 'POST' || request.method === 'PUT' || request.method === 'PATCH' || request.method === 'DELETE') && pathname.startsWith('/api/admin/')) {
    requireSameOrigin(request);
  }

  const segments = pathname.slice('/api/admin/projects'.length).split('/').filter(Boolean);
  if (pathname === '/api/admin/projects' || pathname.startsWith('/api/admin/projects/')) {
    return handleProjectAdmin(request, env, segments);
  }

  if (pathname === '/api/admin/images' || pathname.startsWith('/api/admin/images/')) {
    const match = pathname.match(/^\/api\/admin\/images\/(\d+)(\/content)?$/);
    if (match) {
      const imageId = idFromPath(match[1]);
      if (!imageId) return errorResponse(404, 'not_found', 'Project image not found.');
      if (request.method === 'DELETE' && !match[2]) return deleteProjectImage(request, env, imageId);
      if ((request.method === 'GET' || request.method === 'HEAD') && match[2]) return serveAdminProjectImage(request, env, imageId);
      return errorResponse(405, 'method_not_allowed', 'Method not allowed.', { allow: match[2] ? 'GET, HEAD' : 'DELETE' });
    }
  }
  return errorResponse(404, 'not_found', 'API endpoint not found.');
}

async function routeApi(request, env, pathname) {
  if (pathname === '/api/auth/login' || pathname === '/api/auth/logout' || pathname === '/api/auth/session') {
    return handleAuth(request, env, pathname);
  }
  if (pathname === '/api/projects') {
    if (request.method !== 'GET') return errorResponse(405, 'method_not_allowed', 'Method not allowed.');
    const language = languageFromRequest(request);
    return json({ language, projects: await getPublishedProjects(env, language) });
  }

  const publicProjectMatch = pathname.match(/^\/api\/projects\/([a-z0-9]+(?:-[a-z0-9]+)*)$/);
  if (publicProjectMatch) {
    if (request.method !== 'GET') return errorResponse(405, 'method_not_allowed', 'Method not allowed.');
    const language = languageFromRequest(request);
    const project = await getPublishedProject(env, language, publicProjectMatch[1]);
    return project ? json({ language, project }) : errorResponse(404, 'not_found', 'Project not found.');
  }

  if (pathname === '/api/admin' || pathname.startsWith('/api/admin/')) {
    return handleAdmin(request, env, pathname);
  }
  return errorResponse(404, 'not_found', 'API endpoint not found.');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        return await routeApi(request, env, url.pathname);
      }
      if (url.pathname.startsWith('/media/')) {
        return await serveProjectImage(request, env, url.pathname);
      }
      if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) {
        return await handleAdmin(request, env, url.pathname);
      }
      return env.ASSETS.fetch(request);
    } catch (error) {
      if (error instanceof HttpError) return errorResponse(error.status, error.code, error.message);
      if (url.pathname.startsWith('/api/auth/')) return errorResponse(503, 'auth_storage_unavailable', 'Admin authentication storage is unavailable.');
      if (String(error?.message || '').includes('UNIQUE constraint failed: projects.slug')) {
        return errorResponse(409, 'slug_conflict', 'A project with this slug already exists.');
      }
      console.error('Portfolio Worker request failed.', error?.name || 'Error');
      return errorResponse(500, 'internal_error', 'The request could not be completed.');
    }
  },
};
