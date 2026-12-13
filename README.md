# EventsTracker

Batch event ingestion service — Node.js 20, Express, TypeScript, PostgreSQL (raw SQL via `pg`), OpenTelemetry.

Clients send arrays of events to `POST /log-events`. Master data (tenants, SKUs, users, tenant↔SKU mappings) is loaded once with an import script and kept in sync through idempotent `PUT` endpoints (a RabbitMQ consumer can later call the same services).

## Setup

```bash
npm install
cp .env.example .env   # then set DATABASE_URL / DATABASE_URL_TEST, JWT_SECRET and ADMIN_API_KEYS
createdb events_tracker
createdb events_tracker_test
npm run migrate
npm run import:master -- --dir ./data/sample   # optional sample data
npm run dev
```

| Script                                                    | What it does                                                                   |
| --------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `npm run dev`                                             | Start with reload (tsx)                                                        |
| `npm run build` / `npm start`                             | Compile to `dist/` and run                                                     |
| `npm run migrate` / `npm run migrate:down [-- --steps=N]` | Apply / roll back SQL migrations in `migrations/`                              |
| `npm run import:master -- --dir <folder>`                 | Load `tenants`, `skus`, `users`, `tenant_sku` `.csv`/`.json` files             |
| `npm run test:unit`                                       | Unit tests (no database needed)                                                |
| `npm run test:integration`                                | Integration tests against `DATABASE_URL_TEST` (skipped if unset)               |
| `npm run test:coverage`                                   | Both, with coverage thresholds (100% lines/functions/statements, 95% branches) |
| `npm run lint` / `npm run typecheck` / `npm run format`   | Code quality                                                                   |

Integration tests create a random schema per run in the test database and drop it afterwards.

## API docs (Swagger)

With the server running, open **http://localhost:3000/docs** for Swagger UI, or fetch the raw OpenAPI 3 spec from `/openapi.json`. Click **Authorize** and enter a JWT (for `/log-events`) or an admin key (for the other endpoints) to use "Try it out". Neither docs route needs a key. Set `API_DOCS_ENABLED=false` to turn them off.

The spec lives in `src/docs/openapi.ts`. It reads enums, limits and the ID pattern from the same constants the validators use, so adding a module or event type updates the docs automatically. Tests check that the spec is valid OpenAPI, that its examples pass the real validators, and that every documented route exists.

## API

### Authentication

| Endpoint                              | Header                                                                                                                                     |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /log-events`                    | `Authorization: Bearer <JWT>`. The token payload must contain `user_id` and `tenant_id`, and every event in the batch is stored with them. |
| Sync endpoints and `POST /auth/token` | `x-api-key: <one of ADMIN_API_KEYS>`                                                                                                       |
| `/health`, `/docs`, `/openapi.json`   | none                                                                                                                                       |

Tokens are verified with HS256 and `JWT_SECRET` (at least 32 characters). If `JWT_ISSUER` / `JWT_AUDIENCE` are set, tokens must carry matching `iss` / `aud`. The signing method is isolated in `src/auth/tokenService.ts`, so moving to RS256 or a JWKS endpoint later only changes that file.

#### `POST /auth/token` (testing only)

Mints a token until the real issuer is in place. It is only mounted when `JWT_TOKEN_ENDPOINT_ENABLED=true` and needs an admin key. **Keep it disabled in production**: anyone who can call it can act as any user.

The body is the JWT payload: `user_id` and `tenant_id` are required, other claims are copied in, and `exp`, `iat`, `nbf`, `iss`, `aud` are set by the server.

```bash
curl -X POST localhost:3000/auth/token -H 'x-api-key: <admin key>' \
  -H 'content-type: application/json' -d '{"user_id":"U1","tenant_id":"T1"}'
# → {"token":"eyJ…","token_type":"Bearer","expires_in":3600}
```

### `POST /log-events`

Body: a JSON array of 1–`MAX_BATCH_SIZE` (default 500) events.

```json
[
  {
    "module": "recruit",
    "submodule": "candidate",
    "source": "web",
    "event_type": "click",
    "subject": "U2",
    "screen": "candidate_list",
    "event_details": { "button": "shortlist" },
    "created_at": "2026-01-01T10:00:00+05:30"
  }
]
```

| Field           | Rules                                                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------- |
| `module`        | required, must be in the module map (`src/config/modules.ts`), case-insensitive, stored lower-case        |
| `submodule`     | optional, ≤ 100 chars (not checked against the map)                                                       |
| `source`        | `mobile`, `web`, `agent`, `admin_portal`, `work_life`, `recruit`                                          |
| `agent_name`    | required when `source` is `agent`, not allowed otherwise, ≤ 100 chars                                     |
| `event_type`    | `page_view`, `click`, `input`, `error`                                                                    |
| `subject`       | optional, 1–64 chars of letters, digits, `_ . : -` — the user affected (e.g. an admin edits another user) |
| `screen`        | optional, ≤ 255 chars                                                                                     |
| `event_details` | optional JSON object, ≤ 16 KB serialized                                                                  |
| `created_at`    | optional ISO-8601 with timezone, stored in UTC, ≤ 5 min in the future; defaults to now                    |

`user_id` and `tenant_id` come from the token; if an event still contains them they are ignored. Any other unknown field is rejected. Responses:

- `201` — all stored: `{ "accepted": 2, "rejected": 0, "errors": [] }`
- `207` — some stored: `{ "accepted": 1, "rejected": 1, "errors": [{ "index": 1, "issues": [{ "field": "module", "message": "unknown module \"x\"" }] }] }`
- `400` — none stored (same shape), or the body is not a non-empty array within the batch limit
- `401` missing, invalid or expired token; `413` body over `BODY_LIMIT`

### Sync endpoints (create or replace, idempotent)

| Endpoint                             | Required                                                  | Optional                                                                          |
| ------------------------------------ | --------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `PUT /tenants/:tenantId`             | `tenant_name`, `status` (`active`/`inactive`)             | `industry`, `region`, `enabled_on` (`YYYY-MM-DD`), `arr` (≥ 0, 2 decimals), `csm` |
| `PUT /skus/:skuId`                   | `sku_name`                                                | `owner`                                                                           |
| `PUT /users/:userId`                 | `first_name`, `tenant_id`, `status` (`active`/`inactive`) | `middle_name`, `last_name`                                                        |
| `PUT /tenants/:tenantId/skus/:skuId` | `status` (`enabled`/`disabled`)                           |                                                                                   |

Omitted optional fields are stored as `NULL`. An id in the body must match the URL. Unknown tenant/SKU references return `422 REFERENCE_NOT_FOUND`.

### `GET /health`

`200 {"status":"ok"}` when the database answers, otherwise `503`.

## Common changes

- **New module**: add it to `MODULES` in `src/config/modules.ts` (the current entries are placeholders).
- **New event type or source**: add it to `EVENT_TYPES` / `SOURCES` in `src/constants/enums.ts`. No migration needed.
- **Schema change**: add `migrations/00N_name.sql` and a matching `00N_name.down.sql`.

## Observability

`src/instrumentation.ts` starts the OpenTelemetry Node SDK before anything else, with auto-instrumentation for HTTP, Express and pg. All logging goes through `src/observability/logger.ts`, which emits OTel log records carrying the active trace id.

- `OTEL_EXPORTER_OTLP_ENDPOINT` set → traces and logs are exported over OTLP/HTTP.
- Not set → logs print to the console (traces are recorded but not exported).
- `OTEL_SDK_DISABLED=true` or `NODE_ENV=test` → OpenTelemetry is off.

## Layout

```
src/
  app.ts, container.ts, server.ts, instrumentation.ts
  config/        env validation, module map
  constants/     enums
  db/            pg pool + transactions, UNNEST upsert builder, migration runner
  middleware/    api key auth, validation, request logging, errors
  modules/       events, tenants, skus, users, tenant-skus (schema, repository, service, routes)
  scripts/       master data import
  cli/           migrate and import entry points
migrations/      plain SQL migrations
tests/unit, tests/integration
```
