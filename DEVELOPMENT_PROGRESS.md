# JengaPro local P0 progress

## 21 December 2026 · Option A preview preparation

**Local preparation verified. No live deployment.** [PowerShell steps and limits](docs/cloudflare-preview.md).

- Cloudflare Workers Free uses an independent `jengapro-preview` Worker and a static Next.js export of the same interactive workspace. The export stages only selected UI files under `.local/preview-web`. Existing local Next routes stay available. API requests use a fixed HTTPS Render origin, forward the JengaPro cookie and check Cloudflare Access before access to the preview API.
- The Render Free Blueprint starts Express, binds the Render port and requires explicit preview settings. The preview requires a separate verified Neon endpoint and database named `jengapro_preview`. Production platform restrictions remain in place outside this gated preview. Cloudflare Access JWT verification uses pinned `jose@6.3.1`. Testing and development retain the local DB guards.
- Updated root and API package scripts, lockfile and ignores. New Worker and tests are under `deploy/cloudflare`. Preview scripts are `scripts/build-preview.mjs`, `scripts/check-preview.mjs` and `scripts/preview-setup.mjs`. Server changes cover Prisma configuration, preview access, authentication, admin, session, messaging, mail, environment, startup and the admin seed. The web workspace shows preview limitations and supports the alternative email transport.
- Verified the API preview build, Next.js export, both type checks and lint (23 warnings). Wrangler 4.176.0 dry-run found 48 assets and the ASSETS binding. 11 preview checks and 10 identity, team and messaging regressions passed. The setup helper passed isolated initialization, overwrite refusal and synthetic configuration checks. Chrome passed login, dashboard reload, direct task navigation and logout with the real test API on local PostgreSQL. The preview harness substitutes the Worker asset binding, test assertion and network destination. Access signature tests and simulated Resend responses run separately. The existing pg concurrency deprecation warning remains.
- Pending external checks include real Access authentication, an authorized remote migration and seed, delivery from a verified sender and hosted cold-start behavior. No real emails, remote DB changes, Git operations that modify history or cloud resources were created. The local project has no Git metadata. A reviewed Git source is required for the Render Blueprint. Render Free sleeps and blocks common SMTP ports, so the optional preview transport uses Resend HTTPS. No hosted upload or evidence-dependent workflow is enabled pending durable private storage and safe review. These checks do not certify production readiness.

## 20 December 2026 · Connected workflows

- Inspected existing Express routes, Prisma relations and Next.js screens. Preserved the workspaces and local database targets. No repository metadata was available for an exact Git diff.
- Applied `202612200001_saas_workflows` on local `jengapro_test` and `jengapro`. Kept existing tenant constraints and data, broadened the role check, added new tables and generated Prisma Client 7.10.1. Repeated the synthetic test seed with an additive procurement user. No demo seed was applied to the personal 5432 database.
- Added PENDING onboarding, reset and session controls, company-scoped team profiles, activity, assignments and module restrictions. Stored transactional mail and notifications with business writes. Delivery retries require administrator access. SMTP credentials are missing. The disabled transport path, scoped logs, activation tokens and single-use reset flow passed local tests. Actual Gmail delivery and provider rejection remain unverified.
- Integrated task dependencies, assignment and review, manager planning, accountant recommendations, owner sign-off and closeout. Task title and description autosave in the current tab. Saved records go to PostgreSQL. Files and approval decisions require deliberate submission.
- Connected material shortages to quotes, financial checks, approval, order, full receipt and payment. One order supports one complete matching delivery. Project completion, procurement and employee activity reports support PDF and Excel.
- The initial API pass returned 34/35. The team-size assertion predated the procurement role. After adjusting the fixture expectation and budget queue, four focused checks passed. The full rerun with Node test concurrency 2 returned **37 passed, 0 failed, 0 skipped**. The connected test reconciled TZS 50m approved, 2m spent, 48m remaining budget, 18m cash, 60 bags in stock and 10% verified work.
- A fresh Node process queried persisted test data through Express. All three new reports returned rows and exported both PDF and XLSX. The PostgreSQL driver warned about concurrent queries on one client during some Prisma relation reads. Review before updating to pg 9. No failed reads or posting discrepancies were observed.
- Final verification passed `npm.cmd run typecheck` and `npm.cmd run build` for both workspaces. After starting the compiled services, the health endpoint and login page returned HTTP 200. The isolated Playwright suite passed **7/7** in 11 minutes, including responsive access, EN/SW, procurement, planning and payment. The dashboard accessibility scan reported no violations on that screen.
- The first local Chrome Super Admin check failed during authentication while the separate browser suite was starting. Direct authentication via the web proxy returned 200 with PLATFORM_ADMIN, and profile, companies, mail log and logout returned 200. Repeating `npm.cmd run test:admin` on its own passed browser login, /platform, reload, logout and the expected 401 afterward. No credentials were changed.
- Remaining manual checks include a real SMTP mailbox with authorized credentials, interrupted mail delivery recovery, a full stop/start with a newly created business record, and checking draft restoration in a new task form. No external mail, staging, live customer data or deployment was used.
- OpenAPI regeneration indexed 98 paths. Lint passed with 24 warnings. [Setup, changes and acceptance checklist](docs/local-upgrade.md) and [workflow guide](docs/user-guide.md) cover the upgrade. Earlier entries below describe earlier snapshots.


18 December 2026 · Evodi authorized local development through M8. No staging environment, live data, Git publishing or paid services are part of this run.

## Local PostgreSQL and Super Admin

The current development target is `localhost:5432/jengapro` with the verified PostgreSQL user `postgres`. The public schema started empty. Prisma validated the existing 27 models and applied all three additive migrations. Client generation and migration status checks passed. The 55432 demo cluster and test URLs were retained. No demo users or companies were copied. The API and frontend already supported the platform role, the login endpoint and the /platform redirect.

The local bootstrap reads `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD`, hashes the password with bcrypt cost 12 and records account creation in the same transaction. Two seed runs produced one platform account and one creation event. No existing user is elevated. Use the [current login instructions](README.md#current-local-login-on-windows).

Verification on the new target used `npm.cmd run test:admin`. Chrome signed in, received the platform role without a tenant, opened /platform, loaded the company list, reloaded the session and signed out. The next profile request returned 401. All four identity integration tests passed separately on the isolated test database. Additional seed checks rejected a short password, a conflicting password and production mode. Lint passed on all three changed scripts.

The earlier full demo verification below uses the original demo setup on port 55432. The dedicated admin check works with the new setup without importing those demo records.

## Implementation and verification

| Stage | Local implementation | Evidence |
| --- | --- | --- |
| M0 | Discovery, architecture decision and ERD | Read the three briefs and compared text from all 21 pages of the blueprint. |
| M1 | Three private npm workspaces, TypeScript, Express, Next App Router, Tailwind, Zod and Prisma | Node 24.18.0, npm 11.16.0, PostgreSQL tools 18.4. Health, missing route and wrong-method tests pass. |
| M2 | Opaque cookie sessions, CSRF, rate limits, invitations, password reset, tenant switching, members, site/project assignments and separate platform admin | Integration tests cover expired and reused invites, concurrent redemption, revocation, inactive tenant, inactive session, reset, role restrictions and cross-company access (QA-01–03). |
| M3 | PRJ-01–07. Projects, sites, work packages, milestone dates, versioned edits, closure and budget snapshots | Real database tests cover company FKs, assignments, date checks, activation weights, approval separation and revision history. |
| M4 | FIN-01–07. Funding, payment evidence, submissions, approval decisions, over-budget and cash exceptions, immutable events and full reversals | Tests include decimal reconciliation, concurrent posting, replays with changed payloads, competing approvals and direct attempts to edit events (QA-02, QA-03, QA-05, QA-06). |
| M5 | INV-01–07. Suppliers, catalogue, site thresholds, receipts, issues, returns, counts, transfers and movement history | Concurrent issues, excessive returns, duplicate dispatch/receipt and stale physical count tests pass (QA-04, QA-07). Operational quantities only. Optional stock valuation is deferred. |
| M6 | PROG-01–05. Drafts, submissions, approvals, revisions, publication flags, private evidence and weighted progress | Tested incomplete baselines, approved increments, concurrent excess quantities, oversize or malformed files and cross-site and cross-tenant downloads (QA-01, QA-08, QA-12). |
| M7 | Role-specific UI, EN/SW, project dashboard, PDF and XLSX exports, browser tests | QA-09 reads totals from an actual PDF and workbook. QA-11 covers layout at 360/768/1024/1440 px, selected keyboard actions, language change, a PDF download and axe rules on the dashboard. |
| M8 | Local rehearsal only | Created two isolated databases, applied additive migrations, reran setup and seed and compared a fresh database and attachment restore against the synthetic test source (local part of QA-13). Live release gates remain open. |

## Reproduction

The [README](README.md) contains startup commands. The [operator guide](docs/user-guide.md) describes workflows. Run the following from the root after setup. Start both services before the browser tests. Avoid concurrent database mutations during the snapshot check.

| Command | Observed result |
| --- | --- |
| `npm.cmd ci --dry-run --ignore-scripts --no-fund` | Verified the locked dependency tree using a separate copy of the workspace manifests. No Git repository was present for a fresh clone. |
| `npm.cmd run db:setup` | Initial tables, tenant/ledger constraints and company version migrations applied to both databases. A repeat showed no pending migrations. |
| `npm.cmd run db:seed` | Synthetic companies and accounts created. Reruns preserve passwords. |
| `npm.cmd run api:docs` | Generated 64 OpenAPI paths. Zod schemas in source define the detailed per-command payloads. |
| `npm.cmd run lint` | Exit 0. 22 warnings about CSS specificity, reduced-motion overrides and direct private image rendering. |
| `npm.cmd run typecheck` | Both workspaces passed. |
| `npm.cmd test` | 24 passed across health, identities, isolation, finance, inventory, projects, progress, file access and reports. |
| `npm.cmd run build` | Combined Express TypeScript and Next production build passed. |
| `npm.cmd start` | HTTP 200 on Express /healthz, the web proxy /healthz and /login. |
| `npm.cmd run test:e2e` | 5 Chrome scenarios passed in 50.3 seconds. The dashboard axe scan reported no violations. Four scenarios use the development proxy. Browser writes for the payment scenario go to an isolated Express test process. |
| `npm.cmd run db:restore-check` | Restored into a separate, newly named database. Company, membership, project and audit counts and aggregate ledger and inventory values matched. All 46 private test attachments present at the time matched their database lengths and SHA-256 checksums after recovery. |
| `npm.cmd audit` | Initial report had 11 findings. After targeted updates of effect, glob, unzipper and uuid, npm reported 0 known vulnerabilities. |

## Browser coverage and learning notes

- QA-09 posts TZS 100.50 of funding and TZS 15.25 of spend. Cash of TZS 85.25 and spend agree between the dashboard and finance summary. The single-page finance PDF total row and numeric XLSX cells agree with the finance summary. The PDF check reads PDFKit text for this fixture and does not assess long reports visually.
- The owner switches to Kiswahili, opens project search by keyboard, checks empty and populated results, clears the query and closes the dialog. A mobile sign-in check verifies loading, retry and the Kiswahili error message. The other read checks exercise storekeeper and platform restrictions.
- The engineer uploads an attachment and submits a TZS 25.50 request. A manager approves. The accountant posts funding and proof of payment. The browser test verifies the change in cash, recorded spend, commitments and available budget. [Follow the code in Kiswahili](docs/somo-malipo.md).
- Early test failures came from reading logs as a port number, treating a search field's first Escape as dialog dismissal, and matching the Next.js announcement region alongside the form error. The fixes use Node IPC for the ephemeral server port, exercise both keyboard actions and check the alert inside the form.
- This workspace had no Git history. [Review and publish manually](docs/manual-git.md) after checking the files and private paths.

## Decisions and remaining limits

- The API owns authorization. Each tenant command takes a transaction-scoped lock on its company row, checks fresh access and stores the idempotency result with the write. This simple strategy serializes concurrent writes within a tenant. Load and latency targets have not been measured.
- Development attachments are outside the public web tree. R2 signing code and production upload quarantine are unverified. Production upload and platform administration are restricted. Add scanning and platform MFA before enabling live onboarding.
- Recovery links use a private local outbox. No external email provider, mobile payments, OCR, offline synchronization, workforce payroll or client portal was implemented. QA-10 belongs to P1.
- The local recovery check keeps the database and both file copies on the same machine. An offsite database and file recovery rehearsal, access review, customer retention policy, security review, full manual keyboard and accessibility checks, stakeholder feedback and owner sign-off are still needed before a live pilot.
- Keep credentials and private files out of sync and source control. Browser checks cover selected paths. They do not certify all role and device combinations. The CI definition is local and has not been executed by a remote runner.

## 22 December 2026 · Local integration

Manual subscriptions, owner invitation after verified payment, receipt PDFs, expiry access controls and reversals now use PostgreSQL transactions. Both local databases migrated. The independent demo and Evodi portfolio use configurable links. See TASK_PROGRESS.md, MANUAL_SETUP.md and DEPLOYMENT.md for scope and resume steps.

API 48/48 and browser 8/8 passed. After correcting same-tab session refresh, Super Admin Chrome login, reload, logout and billing retest passed. Local portfolio links passed in Chrome. Temporary SQLite tests retained enquiries on simulated mail failure. Typecheck and builds passed. Lint reported 23 warnings and no errors. Hosted release, live mail and production upload validation remain open.
