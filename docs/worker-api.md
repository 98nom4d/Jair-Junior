# Worker local API

## Runtime configuration

`wrangler.jsonc` configures one Worker, the existing root files as Static Assets, a D1 binding named `DB`, and a private R2 binding named `IMAGES`. Worker-first routing is limited to the API, `/admin/`, and `/media/` paths, so the existing public assets can be served directly from the edge while administrative assets are checked before serving.

The D1 ID is an all-zero placeholder. It keeps accidental remote provisioning from the configuration while still giving Wrangler a local binding. Replace it with the real ID only after a D1 database is deliberately created in Cloudflare. Do not run Wrangler commands with `--remote` for local work.

For Access, set these Worker variables after creating the Access application:

- `ACCESS_TEAM_DOMAIN`: team issuer, for example `https://team-name.cloudflareaccess.com`.
- `ACCESS_AUD`: the Access application's Audience tag.
- `ADMIN_EMAIL`: the one email address allowed by the Worker in addition to the Access policy.

For local development, set the same values in an ignored `.dev.vars` file. Leave them empty to keep all administrative routes closed. The Worker does not implement a password login.

See [Cloudflare Access setup and validation](./cloudflare-access.md) for dashboard setup, exact-email policy, JWT checks, and local/remote test procedures. No Access application or remote configuration was created as part of this repository work.

## Local commands

After Wrangler is available in the development environment:

```powershell
node_modules\.bin\wrangler.cmd d1 migrations apply jair-junior-portfolio --local
node_modules\.bin\wrangler.cmd dev --local --ip 127.0.0.1 --port 8787
# In another terminal, with the local server running:
npm run test:local-d1
```

`wrangler dev` uses local resources unless a remote binding is explicitly configured. The migration command above explicitly selects local D1.

## Endpoints

Public, read-only endpoints:

- `GET /api/projects?lang=es|pt|en` returns published projects in display order.
- `GET /api/projects/:slug?lang=es|pt|en` returns one published project; drafts and unknown slugs both return `404`.

Administrative endpoints require a valid `Cf-Access-Jwt-Assertion`, a matching Access issuer and audience, an unexpired RS256 signature, and the configured allowlisted email. Mutating requests also require a same-origin `Origin` header and a JSON body.

- `GET /api/admin/projects`
- `GET /api/admin/projects/:id`
- `POST /api/admin/projects`
- `PUT /api/admin/projects/:id` (full replacement of editable project fields)
- `DELETE /api/admin/projects/:id`
- `PATCH /api/admin/projects/:id/status` with `{ "status": "draft" | "published" }`
- `PATCH /api/admin/projects/:id/order` with `{ "display_order": 0 }`
- `POST /api/admin/projects/:id/images` with `multipart/form-data`: `file` (required), `alt_text`, `display_order`, and optional `cover=true`.
- `DELETE /api/admin/images/:id`; deleting a cover requires JSON `{ "confirm_cover_removal": true }` or `{ "replacement_image_id": 123 }` referencing another image in the same project.

Image uploads use detected content signatures, matching extension/MIME, random UUID object keys under `projects/<slug>/`, and a configurable `R2_MAX_IMAGE_BYTES` limit (5 MiB by default; up to 10 MiB). Files are written to R2 and then registered in `project_images`; compensating cleanup handles D1 failures. Deletes remove R2 first and then update D1 in a batch; a D1 failure returns a retryable partial-failure response. Project deletion returns `409` while image metadata exists.

- `GET|HEAD /media/projects/:slug/:uuid.:ext` serves a DB-registered image only while its project is published. Objects are not exposed through a public R2 bucket or `r2.dev` hostname.
- `GET|HEAD /api/admin/images/:id/content` serves an image for editing/preview, including drafts, only after Access JWT verification; responses use `private, no-store`.

See [R2 storage integration](./r2-storage.md) for storage layout, safety details, Cloudflare setup, and the checkout/billing gate. See [administrative panel guide](./admin-panel.md) for use of the UI. A remote bucket has not been created.

The API currently returns `Cache-Control: no-store`; this makes project edits visible immediately and avoids stale public responses before the public-site integration defines its cache invalidation strategy.
