# Worker local API

## Runtime configuration

`wrangler.jsonc` configures one Worker, the existing root files as Static Assets, and a D1 binding named `DB`. R2 is optional and currently unconfigured. Administrative authentication uses Worker Secrets `ADMIN_PASSWORD` and `SESSION_SECRET`; see [admin authentication](./admin-authentication.md). No Access variables or client-supplied identity headers are used.

Do not run Wrangler commands with `--remote` for local work.

## Local commands

```powershell
npx wrangler d1 migrations apply jair-junior-portfolio --local
npx wrangler dev --local --ip 127.0.0.1 --port 8787
# In another terminal, with the local server running:
npm run test:local-d1
```

## Endpoints

Public, read-only endpoints:

- `GET /api/projects?lang=es|pt|en` returns published projects in display order.
- `GET /api/projects/:slug?lang=es|pt|en` returns one published project; drafts and unknown slugs both return `404`.

`POST /api/auth/login`, `POST /api/auth/logout`, and `GET /api/auth/session` manage the administrator's signed eight-hour session. All administrative API endpoints require the valid HttpOnly cookie and a matching unexpired D1 session. Mutating requests require a same-origin `Origin` header and a JSON body.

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
- `GET|HEAD /api/admin/images/:id/content` serves an image for editing/preview, including drafts, only after session verification; responses use `private, no-store`.

See [R2 storage integration](./r2-storage.md) for storage layout and Cloudflare setup. See [administrative panel guide](./admin-panel.md) for use of the UI. A remote bucket has not been created.

The API currently returns `Cache-Control: no-store`; this makes project edits visible immediately and avoids stale public responses.
