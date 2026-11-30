# Project Status

**Current phase:** Phase 3 — SamakiOS MVP (in progress)
**Last updated:** 2026-11-26

## Phase 1 — Technical discovery & architecture ✅

Approved by the founder on 2026-11-03. All 15 ADRs in [DECISIONS.md](DECISIONS.md) are **Accepted** (ADR-010 accepted in principle; cloud provider still open). Working assumptions accepted along with them: the beachhead is traders/aggregators + small processors at Lake Victoria landing sites; offline capture of spot purchases is in the MVP; English + Swahili; a team of 2–3 engineers.

## Phase 2 progress

| Increment | Status | Verified by |
|---|---|---|
| 2.1 Monorepo skeleton (pnpm 10.34.9 via Corepack, Turborepo, Prettier, EditorConfig, git) | ✅ Done | `pnpm install` clean, `format:check` passes |
| 2.1 `packages/config` (tsconfig presets: base/node/library/nextjs; ESLint flat config) | ✅ Done | ESLint config module loads; full lint run happens once code exists |
| 2.1 Local services (`infra/docker`): PostGIS 17-3.5, Valkey 8.1, Mailpit | ✅ Done | All 3 healthy; PostGIS 3.5.2; extensions postgis, citext, pg_trgm, btree_gist; `app_migrator`/`app_runtime` created without superuser/BYPASSRLS; runtime login OK; Valkey PONG; Mailpit UI 200 |
| 2.2 `packages/primitives` (UUIDv7 IDs) | ✅ Done | 3 unit tests |
| 2.2 `packages/database`: Drizzle 0.45, schemas `app`/`identity`/`tenancy`/`ref`/`system`/`audit`, RLS + FORCE RLS, composite tenant FKs, partitioned append-only audit log, least-privilege grants, `withTenantContext`/`withUserContext`, reference seeds | ✅ Done | 17 integration tests against a throwaway PostGIS container as `app_runtime`; migrate + seed (run twice) on local DB; build/typecheck/lint pass |
| 2.3a API kernel (`apps/api`): NestJS 12 on Fastify 5, Zod-validated config, pino JSON logs with PII redaction, request IDs, RFC 9457 problem+json errors, Zod validation pipe, AsyncLocalStorage request context, `TenantDatabase` (RLS-scoped transactions), Valkey, `/health/live` + `/health/ready` | ✅ Done | 18 tests (unit + real PostGIS/Valkey containers); production build smoke-tested against local services |
| 2.3b Audit service, transactional outbox, BullMQ relay, worker process (`main.worker.ts`), audit partition maintenance | ✅ Done | 5 integration tests (atomic rollback, relay, failure + retry, worker auto-relay); worker build smoke-tested; full pipeline 12/12 tasks pass |
| 2.4 Authentication & access (`apps/api/src/platform/{identity,tenancy,access}`, `packages/contracts`): Better Auth spike → in-house (ADR-007); phone OTP (HMAC-stored codes, attempt lock, 5-min expiry), Argon2id passwords (`node:crypto`), opaque hashed sessions in HttpOnly/SameSite cookies, `/v1/me`, organisation registration (owner, system roles, pilot subscriptions), invitations + acceptance, AccessGuard (CSRF → session → membership → product → permission), Idempotency-Key replay, Valkey rate limits, CORS allowlist, `trustProxy` | ✅ Done | 57 API tests (incl. 12 OTP/session/password, 12 org/access over HTTP incl. cross-tenant 404s, idempotency replay, route-policy check); database tests; full pipeline 16/16; live sign-up → register → `/me` against the dev server |
| 2.5 Contract-first API (ADR-016): endpoint registry in `@blue/contracts`; routes mounted from it; response validation + field stripping; OpenAPI 3.1 generated (`apps/api/openapi.json`, `/v1/openapi.json` outside production) with breaking-change gate; typed `@blue/api-client` (no codegen) | ✅ Done | 7 contract tests, 9 client unit tests, 5 breaking-change tests, API↔contract consistency tests, client→live API e2e (3), real-Node module-graph test; pipeline 20/20; compiled entry modules load under `node`; live `/v1/openapi.json` on the dev server |
| 2.6 Web foundations: `@blue/ui` (navy/ocean/teal tokens, provenance colours, Inter, Radix menu, app shell, KPI tiles, empty states, inline icon set), `@blue/web-shell` (API + query providers, phone sign-in with local-number normalisation, organisations + invitations + registration, org switcher, members + invite, session/organisation gates, EN + draft SW), `samakios-web` (3000) and `bluedata-web` (3002) on Next.js 16 | ✅ Done | 5 UI + 18 web-shell tests (phone normalisation, sign-in flow incl. new-user path); both production builds; pipeline 34/34; browser checks: sign-up → name → register → dashboard (mobile and 1366px), members + invite form, single sign-on SamakiOS → BlueData, single sign-out, CORS |
| 2.7 Delivery foundations: pnpm build-script allowlist; Playwright e2e (`tests/e2e`, isolated Testcontainers stack, Edge locally / Chromium in CI); Docker images (`infra/docker/api.Dockerfile` — API/worker/migrate roles, non-root; `web.Dockerfile` — Next standalone); GitHub Actions CI (verify, e2e, images) | ✅ Done except staging | 3/3 e2e journeys pass; API image smoke-tested (entry modules, non-root user, migrate job re-run, `/health/ready` against local services); both web images (386 MB each) run as `node` and serve `/sign-in`, assets and security headers; CI workflow passes actionlint but **has not yet run on GitHub** (no remote); pipeline 36/36. **Staging (IaC, registry, deploy) blocked on the cloud provider decision** |
| 2.8 Staging on AWS af-south-1 (ADR-010): OpenTofu `infra/terraform` — state bucket bootstrap; VPC (2 AZs, private workloads, 1 NAT), HTTPS ALB with host routing, ECS Fargate (api, worker, two web apps; migrate and bootstrap-db jobs), RDS PostgreSQL 17 + PostGIS (TLS forced, PITR, deletion protection), ElastiCache Valkey (TLS), Secrets Manager, ECR, CloudWatch, budget alarm, GitHub OIDC deploy role; `deploy-staging.yml` + `infra/deploy/ecs-deploy.sh`; `NODE_ENV=staging`; `bootstrap-db` job; RDS CA bundle in the API image | ✅ Written and validated — **not applied** | `tofu validate` passes for both configurations (AWS provider 6.71.0); `tofu fmt` clean; both workflows pass actionlint; deploy script passes ShellCheck; bootstrap-db: 3 tests (fresh server, idempotent, password rotation, PG* path); config: staging mode tests; API image rebuilt and smoke-tested; pipeline 36/36. **Applying needs the founder's AWS account (af-south-1 opt-in), a domain, and a GitHub repo** |

## Decisions made during Phase 2

- **TypeScript pinned to `~6.0`** (6.0.3), not 7.x: typescript-eslint 8.72 supports only `<6.1`, and NestJS/Next.js support for TS 7 isn't confirmed. Revisit later.
- **pnpm 10** pinned via `packageManager`; pnpm 12 is available (optional upgrade).
- **Object storage emulator deferred** to Phase 3: MinIO stopped publishing community Docker images in late 2025.
- Postgres extensions are installed by the local init script (they need elevated rights); in cloud environments they'll be installed by IaC.
- **Catalogue tables live in `ref`**: products, plans, permissions and organisation types are global, read-only for `app_runtime`, and seeded, so they sit with reference data rather than in `tenancy`.
- **`system.outbox_events` is the one table without RLS**: the relay worker must read every tenant's events. Payloads carry IDs only. A dedicated relay role can tighten this later; the RLS catalogue test allowlists it explicitly.
- **Scope trimmed to what Phase 2 needs**: geo tables, species/units/conversions, FX rates and `api_keys` are deferred to the increments that first use them. `api_keys` needs a pre-authentication lookup design (key → org before any tenant context exists).
- **Tenant helper functions** (`app.current_org_id()`, `app.current_user_id()`, `app.is_active_member()`) are hand-added at the top of the first generated migration; they return NULL on missing/empty settings so policies fail closed.

- **NestJS 12 / Fastify 5 / BullMQ 6 / ioredis 6 / Zod 4** (current majors at install time).
- **Explicit `@Inject(token)` on every constructor parameter.** DI therefore doesn't depend on `emitDecoratorMetadata`, which esbuild (tsx) and Vitest don't emit. Without this rule, tests and `dev` would break silently.
- **`abortOnError: false`** on both bootstraps: Nest otherwise calls `process.abort()` on startup errors, which killed the test worker and hid the real error.
- **Request context via AsyncLocalStorage.** A per-request store is created in a Fastify `onRequest` hook and attached to the request, so 2.4's guards can set the user and organisation before handlers run inside it.
- **Error responses never leak internals.** Unknown errors become an opaque 500 with the request ID; `AppError` carries stable codes. Problem `type` URIs are `urn:blue:problem:<code>` until the docs domain exists.
- **Outbox relay is at-least-once.** BullMQ job ID = event ID (dedupe); `FOR UPDATE SKIP LOCKED` allows several workers; failures record `attempts`/`last_error` and retry on the next poll.
- **Audit partitions** are maintained by the worker on start and daily (a timer for now; moves to a BullMQ job scheduler when more scheduled jobs exist).

- **Authentication is in-house** (ADR-007 spike outcome): Better Auth stores session tokens and OTP codes in plaintext and duplicates our tenancy tables. Only `node:crypto` is used (Argon2id, HMAC-SHA256, `randomBytes`, `timingSafeEqual`); there are no new dependencies.
- **OTP SMS is sent directly after the challenge commits, not via the outbox**, because the outbox would have to persist the plaintext code.
- **OTP verify takes the phone number again**, because challenges store only an HMAC of the destination.
- **Every route declares `@Public`, `@SignedIn` or `@RequirePermission`**; undeclared routes are refused at runtime and caught by a test that walks every controller.
- **Non-members get 404 for another organisation's routes** (also for malformed IDs), never 403.
- **CSRF**: state-changing requests need an `X-Requested-With` header (plus SameSite=Lax cookies and a CORS allowlist).
- **Idempotency keys** are required on signed-in POSTs and scoped per (organisation, user); failed requests release their key; replays carry `Idempotent-Replayed: true`. `POST /v1/auth/logout` is exempt (`@NoIdempotencyKey`). Sign-in endpoints are exempt because there's no user yet.
- **Pilot subscriptions**: every new organisation gets `trialing` SamakiOS + BlueData pilot subscriptions until pricing is decided. *Confirmed by the founder on 2026-11-03; revisit when commercial plans are defined.*
- **Rwanda stays inactive**: registration in RW is refused (`COUNTRY_NOT_SUPPORTED`) until the residency review.
- **`app.is_active_member` was replaced by `app.is_member`** (migration 0002): invited users can see the organisation that invited them.
- **Production refuses to start** with `SMS_PROVIDER=log` or non-Secure cookies.

- **Endpoint registry instead of a generated client** (ADR-016): one definition drives routes, response validation, OpenAPI and client types.
- **Responses are stripped to their contract in production too**, so undeclared fields (e.g. a hash added to a query by mistake) never reach clients.
- **Bug found and fixed:** an ESM import cycle (`OpenApiController` ↔ controller list) crashed `pnpm dev` and would have crashed production, while every Vitest test passed, because Vitest tolerates such cycles. Fixed by building the list lazily. `module-graph.test.ts` now loads the entry modules in real Node; it fails with the original error if the bug is reintroduced.

- **Shared flows live in `@blue/web-shell`**, framework-agnostic (callbacks, not Next.js imports); apps are thin shells with their own navigation and dashboards (ADR-003).
- **No fake numbers**: KPI tiles take `value={null}` and render an explicit "no data" state; unbuilt modules show as "Soon" in navigation, not as dead pages.
- **Provenance badges** (official, verified, user-submitted, estimate, forecast) use a marker shape as well as colour (forecast = dashed), so they read without colour vision.
- **Phone input accepts what people type** (`0712 345 678`, `254…`, `00254…`) and normalises to E.164.
- **i18n**: a minimal typed English + Swahili catalogue for the shared flows. **The Swahili is a draft and needs native-speaker review before any pilot.** Dashboard copy is English-only for now.
- **MapLibre deferred to Phase 4** (no basemap or layers yet); **Playwright e2e deferred to 2.7** (CI), with UI flows checked by component tests and in the browser pane.
- **BlueData dev port is 3002**: 3001 was taken by another local container.
- **Bugs found in browser testing and fixed**:
  - the "Sign out" button was invisible on navy because two Tailwind colour classes conflicted; fixed with an `inverse` button variant instead of overrides;
  - the country picker was truncated;
  - the code-step links were cramped on mobile;
  - the dev SMS log line printed mojibake in the Windows console.

- **Install scripts are opt-in** (`pnpm-workspace.yaml`): only esbuild may run its postinstall. msgpackr-extract, ssh2, cpu-features and protobufjs are reviewed and ignored.
- **E2E reads sign-in codes from the API log** (the dev SMS line), so the API has no test-only backdoor. The stack uses its own ports and containers and never touches a developer's environment.
- **E2E web servers use `NEXT_DIST_DIR=.next-e2e`**, so they can run alongside a developer's `next dev`.
- **One API image, three roles** (API, worker, migrate). The migrate job applies migrations and upserts reference data, and is safe to re-run.
- **Web images bake `NEXT_PUBLIC_API_URL` at build time**: one image per environment for now. Move to runtime config before staging if that becomes a burden.
- **CI actions are pinned to major versions.** Pinning to commit SHAs (supply-chain hardening) is a Phase 7 task.

- **`NODE_ENV=staging`**: production rules (Secure cookies) but the dev SMS channel is allowed, so **staging holds synthetic data only** until an SMS provider is contracted.
- **RDS bootstrap is an ECS one-off task** (`bootstrap-db`) using the RDS-managed master secret (injected as PG* variables, never assembled into a URL); the first deploy runs it via the workflow's `bootstrap_database` input.
- **Database TLS is verified** (`sslmode=verify-full`) against the RDS CA bundle shipped in the API image.
- **Bugs caught while building this**:
  - the bootstrap job's `format()` call needed explicit `::text` casts;
  - adding the CA bundle under `/etc/ssl` made Docker create directories without the execute bit, so Node couldn't start (OpenSSL couldn't read its config); the bundle now lives in `/app`, and the smoke test re-checked it;
  - the first deploy would have migrated before the database roles existed; fixed with the bootstrap-first option;
  - scripted edits had left CRLF line endings, which would break the deploy script on Linux; normalised to LF;
  - `.terraform/` folders were leaking into the Docker build context; now in `.dockerignore`.

## Phase 3 progress (SamakiOS MVP)

| Increment | Status | Verified by |
|---|---|---|
| 3.1 Trading vocabulary: exact decimal/quantity/money primitives; `ref.species` (+ local names), `ref.product_forms`, `ref.units`; `ops` schema with `catalogue_items` and per-organisation `catalogue_item_units` (RLS, FORCE RLS, composite tenant FKs); `GET /v1/ref/vocabulary`; catalogue list/create/update/archive with unit-weight rules, duplicate and stale-version protection, audit and events; SamakiOS **Catalogue** page; permissions `samakios.catalogue.read/manage` | ✅ Done | 10 primitives tests (exact arithmetic, rounding, UGX/RWF minor units); 11 catalogue API tests (vocabulary, unit rules, contract validation, duplicates, 412 on stale edits, archiving, viewer read-only, cross-tenant 404, `PRODUCT_NOT_ENTITLED`); RLS catalogue check extended to `ops`; browser: added "omena, sun-dried, 1 basin = 18.5 kg" through the UI; pipeline 36/36; e2e 3/3 |
| 3.2 Trading partners: `ops.trading_partners` (one record per party; supplier / buyer / transporter flags; kinds individual, business, cooperative, BMU; optional E.164 phone unique per organisation; production type; free-text landing site) and `ops.partner_species` (RLS, FORCE RLS, composite tenant FK); list with `role`, `speciesId`, `q` (name or phone digits) and `includeArchived` filters; create (idempotent), edit with version check, archive / restore; audit entries carry field names only, never names or phone numbers; SamakiOS **Suppliers & buyers** page (search, filters, add, edit, archive); permissions `samakios.partners.read/manage` | ✅ Done | 11 partner API tests (multi-role create, validation, duplicate phone 409 naming the existing partner, same person in two organisations, filters and literal `%` search, 412 on stale edits, clearing fields, archive, idempotent replay, audit log holds no personal data, viewer read-only, cross-tenant 404); browser: added a BMU by local number, saw the duplicate-phone message, searched by name and phone; e2e journey extended; pipeline 36/36 (99 API tests); e2e 3/3 |
| 3.3 Supply records: `ops.supply_records` (supplier, catalogue item, wild/farmed origin, quantity as entered and in kg via the organisation's unit weights, available from/until, asking price per unit in minor units of the organisation's currency, free-text location, status available / reserved / purchased / withdrawn; composite tenant FKs to partners and items; RLS, FORCE RLS); expiry derived from `available_until` in the organisation's timezone (no scheduled job); list (`state` open/closed/all, item, supplier, origin), record, edit, reserve, release, withdraw; SamakiOS **Supply** page with "available now" kg per item | ✅ Done | 10 supply API tests (basin → kg conversion and defaults, fixed mass factors, refusing units without a weight and sub-gram quantities, supplier/item/origin/date rules, UGX without decimals, status changes with 412/409, `purchased` not settable by users, open/closed filters and expiry, viewer read-only, cross-tenant isolation incl. borrowing another tenant's partner, timezone-correct "today"); browser: recorded 3 basins → 55.5 kg at KES 1,800 per basin, reserved it; e2e journey extended (catalogue item → supply → reserve); pipeline 36/36 (109 API tests); e2e 3/3 |
| 3.3a UI refresh (founder's reference design): soft blue-grey canvas; dark slate sidebar floating with a blue brand header, blue active item and collapsible groups; transparent top bar with a pill organisation menu; white rounded panels; one action blue for both products; outlined blue secondary buttons; folder-style tabs (`FolderTabs`, keyboard arrows); inline filter bars (`Field layout="inline"`); gradient action cards (`ActionCard`, original glass artwork) on both dashboards — BlueData's are previews with no buttons until each module exists; partners and supply use tabs for role / open-closed | ✅ Done | Browser at 1366 px and 375 px (dashboard, supply, partners, sign-in, BlueData overview, mobile drawer); tabs by mouse and arrow keys; UI tests updated; pipeline 36/36; e2e 3/3 |
| 3.4 Purchases → batches → inventory: `ops.purchases` (per-organisation numbers `PO-YYYY-NNNNNN` from `system.document_sequences`; draft / confirmed / cancelled; total in minor units of the organisation's currency), `purchase_lines` (quantity as entered and in kg, price per entered unit, exact line total, optional supply offer), `batches` (`B-YYYY-NNNNNN`, origin, supplier, catch/harvest and received dates, kg and cost), `inventory_movements` (append-only stock ledger: no UPDATE/DELETE for the runtime role) and `inventory_balances` (kg per batch, `CHECK >= 0`); spot purchase received in one transaction (batch + receipt movement + balance per line, offers marked purchased, audit, outbox), drafts confirmed or cancelled later with version checks; an offer can be on only one open purchase; stock summary (kg and cost on hand per item, purchases in the last 7 days); shared trading rules module (kg conversion, currency precision, organisation "today") now used by supply and purchases; SamakiOS **Purchases** (tabs, multi-line form with live exact totals, receive/cancel drafts) and **Inventory** (figures and batches) pages, **Buy** on supply offers (pre-filled purchase), dashboard figures, recent purchases and stock by item from real data | ✅ Done | 10 purchase API tests (two-line spot purchase with exact totals, kg, sequential PO and batch numbers, cost per kg, stock summary; ledger receipt per batch; UGX whole amounts; drafts out of stock until confirmed once, 412/409; cancel drafts only; offer take-up carries unit, origin and landing date and blocks reuse; a draft holds an offer until cancelled; validation with nothing half-saved; viewer read-only; cross-tenant isolation); database: ledger and batches append-only (privilege check), RLS on all new tables; browser: bought a supply offer (3 basins → 55.5 kg, KES 5,400, PO-2026-000001 / B-2026-000001), saw it on Inventory and the dashboard; e2e journey extended (offer → Buy → receive → stock); pipeline 36/36 (119 API tests); e2e 3/3 |
| 3.4a MVP access and hosting (ADR-019): **sign-in without SMS** — `SMS_PROVIDER=none` (OTP refused with 503 `SMS_UNAVAILABLE`), `GET /v1/auth/methods`, one-time **setup links** (`identity.setup_tokens`: 256-bit token in the URL #fragment, only an HMAC stored, single use, 72 h, a new link replaces the old one), redeemed on a new `/setup` page (choose password, confirm name; signs out other sessions; accepts the inviting organisation's invitation); owners/admins create links from **Members → Setup link** (copy / share on WhatsApp) only for people who have never signed in, so no one can take over an account that belongs to another organisation; operator command for first owners and password resets (`setup-link` script); sign-in page switches to phone + password when SMS is off. **Pilot stack on the founder's laptop** (`infra/pilot`): separate Compose project (own Postgres + PostGIS, Valkey, API, worker, both apps, production mode), Caddy proxy (one address per app, `/v1` to the API, visitor IP from Cloudflare), two Cloudflare quick tunnels, `pilot.ps1` (init with random secrets, up, update with backup first, urls, link, backup with off-machine copy and retention, restore, nightly scheduled backup), runbook | ✅ Done | 8 setup-link API tests (methods; SMS off; invite → link → inspect (masked) → password → joined and signed in; single use; only the latest link works; no links for people who already signed in or for other organisations' members; permission; expiry; operator reset signs out other sessions; malformed tokens); 2 new sign-in UI tests (password-only mode; switching methods); pilot stack built and running: migrations + reference data applied, all services healthy, both tunnels live; setup page loaded through the public HTTPS address; link → password → signed in → signed out → password sign-in on the pilot; backup written and verified (44 tables), test account and test backup removed afterwards; pipeline 36/36 (127 API tests); e2e 3/3 |
| 3.5 Inventory: `ops.storage_locations` (cold room, freezer, store, ice box, vehicle; one default per organisation, created as "Main store" on the first receipt; archive only when empty and not default); stock is now **per batch per location** (`inventory_balances` keyed by batch + location; hand-written migration moves existing stock into a default "Main store", lifting forced RLS only for the backfill, inside the migration's transaction); the ledger gains `storage_location_id`, `loss_reason` (spoilage, rejection, damage, theft, shrinkage_drying, weighing_variance, other) and `note`, with CHECKs that losses always carry a reason and that each movement type has the right sign; **losses** with a reason, **stock counts** (the difference becomes an adjustment gain/loss, note required, refused when nothing changed), **transfers** between locations (both sides in the ledger, locks taken in a fixed order), a batch's **movement history**; purchases receive into a chosen or the default location; permission `samakios.inventory.manage`; Inventory page: where each batch is, Record loss / Count / Move / History, a locations panel (add, make default, archive), location filter; purchase form "Receive into" | ✅ Done | 10 inventory API tests (default location from the first receipt; receiving into a chosen location; moving the default; duplicate names; archive rules; loss with reason reduces stock and its value pro rata; loss larger than stock (409) or without a reason (400) changes nothing; counts record gains and losses and need a note; two simultaneous write-offs can't go below zero; two simultaneous moves into a new place both land; transfers keep the total and record both sides; viewer read-only; cross-tenant batches, locations and history refused); all purchase tests still pass with location-aware receipts; migration verified on the dev database (existing stock moved to "Main store", forced RLS restored); browser: added a cold room, moved 20 kg, recorded a 1.5 kg spoilage loss with a note, saw 54 kg at KES 5,254.05 and the full history; pipeline 36/36 (137 API tests); e2e 3/3 |
| 3.6 Sales and invoices: `ops.sales_orders` (`SO-YYYY-NNNNNN`; quoted / fulfilled / cancelled, `confirmed` reserved for deliveries; total, and cost once fulfilled), `sales_lines` (quantity as entered and in kg, price per unit, exact total, optional named batch, cost), `sale_batch_allocations` (which batch and location each line took, with the cost of those kilograms; append-only), `invoices` (`INV-YYYY-NNNNNN`, issue and due dates, append-only: never edited); a spot sale is fulfilled at once, a quote later (version-checked) or cancelled; a quote keeps its agreed due date for the invoice (due on receipt if it has passed by delivery), and a delivered sale is dated the day the fish left; fulfilment takes stock **oldest catch first** (or from the named batch, or from one location only) through the ledger (`sale_issue`), refuses to oversell (409 with what is available), and locks all the sale's stock rows up front in a fixed order so concurrent sales can neither oversell nor deadlock; margin = sale total − cost of the kilograms taken (pro rata from each batch's purchase cost); stock summary adds sales and margin for the last 7 days; shared document numbering; SamakiOS **Sales** page (tabs, multi-line form with available kg, optional batch and location, live total, Deliver/Cancel quotes) and a **printable invoice** (sidebar and top bar hidden when printing; marked as not registered with a tax authority); dashboard sales figures; permissions `samakios.sales.read/manage` | ✅ Done | 14 sales API tests (oldest-first allocation across batches with exact cost 12,600 and margin 5,400 on a 40 kg sale; overselling refused with nothing changed; several lines sharing stock; selling by the basin; named batch and wrong-item batch; one location only; quote takes no stock until fulfilled once, 412/409, cancel; a quote that no longer fits stays a quote; buyer, date and due-date rules; two simultaneous sales can't sell the same fish; four mixed-order multi-item sales at once all succeed; invoice and sale numbering; viewer read-only; cross-tenant); database: invoices and allocations append-only; browser: sold 1 basin of omena at KES 2,000 (18.5 kg, margin KES 200, 10%), opened and checked the printable invoice; e2e journey extended (sell 15 kg → invoice → stock 25 kg); pipeline 36/36 (150 API tests); e2e 3/3 |
| 3.7 Payments, advances and balances: `ops.payments` (money in `RCT-YYYY-NNNNNN` / out `PAY-YYYY-NNNNNN`; cash, mobile money with its transaction code, or bank; never edited or deleted: reversed once, with a reason, enforced by column privileges and a trigger; the same transaction code can't be recorded twice while the first stands) and `payment_allocations` (exactly one invoice or purchase; append-only; allocations of a reversed payment stop counting); a payment settles the partner's oldest unpaid invoices (in) or received purchases (out) first, or exactly the documents given, part-payments included; what is left is credit: a buyer's deposit or an **advance to a fisher**, used later against new documents; paid on the spot with a spot purchase or sale (or on receipt / delivery), in full or in part; amounts paid are derived, never stored, so a reversal reopens exactly what it settled; allocation locks the payment, then the documents in id order, so concurrent payments can't settle the same amount twice; purchases and sales show paid / part paid / unpaid; **who owes whom** (owed to you, overdue, you owe, advances, buyers' credit, net per partner) and a **partner account** with open items and a running statement; SamakiOS **Payments** page (record money in or out with a preview of what it settles, use credit, reverse), pay-now fields on the purchase and sale forms, dashboard "Owed to you"; permissions `samakios.payments.read/manage` (pay-now also needs `manage`) | ✅ Done | 14 payments API tests (oldest-first part-payment across two invoices, overdue figures; overpayment kept as credit then used, nothing left 409; supplier paid oldest first; advance to a fisher recovered from a later purchase with a statement whose running balance equals the net; pay on the spot in full and in part; more than the total refused with nothing recorded; payment with a quote refused, on delivery accepted; paid on arrival when a planned purchase is received, dated that day; over-allocation 409 and wrong-document / other-buyer / no-code / future-date 400; duplicate M-Pesa code 409 until the first is reversed; reversal 412/409 and reopens the invoice; two simultaneous payments for one invoice: one 201, one 409; simultaneous oldest-first payments share the debt and keep the rest as credit; viewer read-only; cross-tenant); database: allocations append-only, payments insert-only except a one-time reversal (edit, delete and un-reverse refused); browser: received KES 2,500 by mobile money against a KES 2,000 invoice (KES 500 credit), paid a supplier KES 3,000 in cash, recorded a spot purchase part-paid on the spot, and checked the partner statement adds up; API 166 tests; e2e 3/3 |
| 3.7a Landing page: one public page for both products (`EcosystemLanding` in `@blue/web-shell`, laid out by `LandingPage` in `@blue/ui`), shown at `/` on either site to visitors who are not signed in (and when the API is unreachable); signed-in users still go straight to their organisation. Explains why: problems fish businesses and the sector face today and how each product answers them; what each product does (modules marked Available or Coming); an interactive **guided tour** (`GuidedTour`) of a first week with SamakiOS in six steps, each with where to go in the app, what to do, what you get, a tip, and a worked example labelled as such whose figures add up across the steps; using BlueData today; who it is for; benefits; how to start; 10 common questions (cost, phones, offline, privacy, mistakes, staff, countries and units, M-Pesa, access); how data is handled. Buttons open each product's sign-in: on the same site directly, on the other through `SAMAKIOS_PUBLIC_URL` / `BLUEDATA_PUBLIC_URL`, read at request time (the pilot script keeps them in step with the tunnels) | ✅ Done | 4 component tests (tour steps by click, next/previous and arrow keys; examples labelled; button addresses; no button without an address); browser: phone and desktop (no sideways scroll; the phone step strip keeps the chosen step in view without moving the page; FAQ opens); e2e: the page on both sites, button addresses, a tour step and a cross-site click (e2e 4/4) |
| 3.8 Expenses; margins after costs | ⏳ Next | |
| 3.9 Dashboard and core reports, exports | Pending | |
| 3.10 Offline capture of spot purchases (PWA) | Pending | |
| 3.11 Deliveries | Pending | |

Phase 3 decisions so far:
- **No invented container weights** (ADR-017).
- **System role permissions come from code** (ADR-018).
- **Species local names need local review:**

  | Species | Names seeded |
  |---|---|
  | Nile perch | mbuta / mputa / sangara |
  | Nile tilapia | ngege / sato |
  | Silver cyprinid | omena / mukene / dagaa |
  | African catfish | kambale |
  | Marbled lungfish | kamongo / mamba |
  | Haplochromines | fulu / nkejje / furu |

  These need confirmation by people at the landing sites before any pilot.

## What the isolation tests prove (packages/database/test/tenant-isolation.test.ts)

- A tenant sees only its own rows, even when querying another tenant's ID directly.
- With no tenant context, tenant tables return nothing.
- A signed-in user with no organisation selected sees only their own memberships and organisations.
- Tenant context never leaks across pooled connections.
- Inserting a row for another tenant, or moving a row into another tenant, is rejected by RLS.
- Updates and deletes cannot reach another tenant's rows.
- Composite foreign keys reject references to another tenant's records.
- Overlapping live subscriptions are rejected (exclusion constraint).
- The audit log is append-only, visible only to its own tenant, and its partitions can't be read directly.
- Reference data is read-only for the runtime role, and currency minor units are correct (UGX/RWF = 0).
- A catalogue check fails if any table in `tenancy`/`system`/`audit` lacks enabled + forced RLS and a policy.

## Commands

```bash
corepack pnpm install
```

```bash
corepack pnpm services:up
```

```bash
corepack pnpm db:migrate
```

```bash
corepack pnpm db:seed
```

```bash
corepack pnpm test
```

## Known issues / risks

- Docker Compose reads its defaults from the compose file, not the root `.env`; changing ports in `.env` needs `--env-file .env` (to be wired into scripts with the API).
- Data-protection legal opinion still outstanding (KE, UG, TZ, RW).
- No confirmed external data sources yet.
- On Windows, `localhost` may try IPv6 (`::1`) before IPv4 while the API listens on `0.0.0.0`; clients with very short timeouts (≤ 2 s) can time out on first connect. Use `127.0.0.1` or a longer timeout locally.
- No real SMS provider yet: codes appear only in the API log (`[DEV SMS - not delivered]`). Choose a provider before any pilot.
- Invitations don't notify the invitee yet (no SMS on invite); they see it on their next sign-in. Comes with the notifications module.
- Rate limiting fails closed: if Valkey is down, sign-in returns errors rather than going unthrottled.
- Idempotency edge case: if storing a response fails after the work committed, a retry within 60 s gets `409 in progress`, and a retry after that re-executes the request. Logged when it happens.
- MFA (TOTP for owners/admins) and API keys are not built yet; they were planned for 2.4 in ADR-007 and are deferred to before the pilot.
- Partner landing site is free text until the geographic registry exists (Phase 4); the planned `home_site_id` and the consented `linked_organisation_id` link are not built yet.
- Partner search is a plain substring match (name, or 3+ phone digits). Fuzzy matching (`pg_trgm`) and pagination come when an organisation has enough partners to need them; the list currently returns all matches.
- Partner statements are on screen only (`/partners/{id}/account`); no printable or SMS/WhatsApp statement yet.
- Supply records can't yet be edited from the UI (quantity, dates, price); the API supports it. Their location is free text until the geographic registry (Phase 4), and farmed origin isn't checked against a farm site yet.
- A supply record's kilograms use the item's unit weight at the time it was recorded; changing the catalogue weight later doesn't rewrite existing offers (intended: it is what was offered).
- The supply list returns every matching record; pagination comes when volumes need it.
- Taking up a supply offer marks the whole offer purchased, even if less was bought; partial take-up comes when someone needs it.
- Draft purchases can't be edited, only received or cancelled (then recorded again).
- Confirmed purchases can't be corrected yet; returns and stock adjustments arrive in 3.5.
- Batch cost is the line total only; transport, ice and levies are added as expenses (3.8) and are not yet in cost per kg.
- Stock is one balance per batch; storage locations and transfers between them come in 3.5.
- Stock value and 7-day totals count only the organisation's own currency (no exchange rates).
- Purchase and stock lists return everything; pagination comes when volumes need it.
- Pilot: Cloudflare quick tunnels give random addresses that change on every restart, have no uptime guarantee and limit simultaneous requests; a domain on Cloudflare (named tunnel) fixes the addresses and restores one sign-in across both apps.
- Pilot: until a domain is added, SamakiOS and BlueData each need their own sign-in (separate addresses).
- Pilot: setup links prove identity only as well as the person who sends them; acceptable while every pilot user is known personally. Phone numbers set up this way are not marked verified.
- Pilot: an organisation owner can't reset a staff member's forgotten password; the operator does it with `pilot.ps1 link`.
- Pilot: the laptop is a single point of failure; backups are nightly (no point-in-time recovery).
- Stock adjustments have no approval step yet; large write-offs are not held for an owner to confirm (planned with roles beyond owner/admin/viewer).
- Losses can't carry photos or an inspector's name yet (`loss_details` in the plan).
- Draft purchases are received into the default location; choosing another location applies to spot purchases only (the API accepts it for drafts too).
- Storage locations are not tied to branches yet (`branch_id` comes with branches in the UI).
- Sales: quotes can't be edited, only delivered or cancelled; no partial deliveries or returns yet (returns and credit notes come later).
- Sales: cost per kg is the purchase price only (transport, ice and levies come with expenses in 3.8), and allocation costs are rounded per allocation, so a batch sold in many small pieces can differ from its purchase cost by a few cents in total.
- Invoices are commercial documents only: not registered with KRA eTIMS, URA EFRIS or TRA EFD (integrations are a later decision), and numbering is monotonic per year, not proven gap-free for tax purposes (DATABASE.md open question).
- The invoice is printed from the browser ("Save as PDF"); there is no server-generated PDF or sending by SMS/WhatsApp yet.
- Payments are recorded by hand: no M-Pesa / MoMo / bank integration, so transaction codes are not verified with the provider.
- A partner's credit only settles documents of the same direction: a buyer's credit can't pay what you owe them as a supplier, and a fisher repaying an advance in cash shows as both an advance and a credit (the net is right). Netting the two is a later feature.
- Payments are in the organisation's currency only; no refunds, write-offs or credit notes yet.
- If two people create an organisation's very first storage location at the same moment, one gets an error and must retry (both would become the default). Rare; not worth a lock yet.
- Fixed: CI typecheck of a web app could fail when Turborepo ran `next build` and `next typegen` for it at the same time (both write `.next/types`). `apps/*/turbo.json` now makes each app's typecheck wait for its build.
- On phones, wide tables (partners, supply, catalogue) scroll sideways inside their panel; card-style rows for small screens would read better and are a later polish.
- The reference design's search and notification icons were left out on purpose: there is no global search or notifications yet, and the UI should not show controls that do nothing.
- `module-graph.test.ts` exceeded its 60 s budget once when the whole pipeline was building alongside it; the budget is now 180 s.
- No dark mode yet; light theme only.
- Web apps check the session client-side; the API is the real gate. Server-side rendering of signed-in pages is not needed for SamakiOS and is deferred for BlueData's public pages (Phase 4).
- Slow network on the dev machine: first-time installs and image pulls take several minutes.

- Fixed: root scripts (`db:migrate`, `db:seed`) and Turborepo failed with "'pnpm' is not recognized" because pnpm was only reachable through `corepack pnpm`. pnpm 10.34.9 is now also a pinned root dev dependency; keep it in sync with `packageManager`.
- pnpm 10 blocked optional install scripts (esbuild, ssh2, cpu-features, protobufjs). Everything works without them (esbuild ships platform binaries); decide an `onlyBuiltDependencies` allowlist before CI.
- `subscriptions.product_code` is denormalised from the plan for the exclusion constraint. Nothing yet enforces that it matches the plan's product; the billing service must set it (or add a trigger).

## Next recommended step

**Before inviting pilot users** (founder): turn on BitLocker / Device encryption, set `OFFSITE_BACKUP_DIR` in `infra/pilot/.env.pilot`, back up `.env.pilot` privately, run `pilot.ps1 schedule-backup`, and try one restore (`infra/pilot/README.md`).

**Increment 3.8: expenses and margins after costs.** Record expenses (transport, ice, levies, wages, rent) paid by cash, mobile money or bank, optionally against a purchase, batch or sale; landed cost per kg that includes purchase-related costs; margin after costs per sale and for the period. Then 3.9 dashboard and reports.

The AWS staging configuration stays unapplied until funding (ADR-019); the pilot will run on the founder's laptop.
