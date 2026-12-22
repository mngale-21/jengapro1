# Evodi JengaPro
## Product requirements & engineering blueprint
Construction management SaaS | Project 04 | Evodi Technologies

**Version:** 1.0 · 18 December 2026 · Proposed baseline, pending owner review

**Purpose:** Build a premium, secure, mobile-first construction operations platform for Tanzanian contractors and property owners. This specification is both a product roadmap and a binding working brief for the coding agent, subject to the owner's approval of each implementation step.

**Product promise:** Know what is happening on every construction site, what it costs, what materials are available, and what requires attention, from one reliable workspace.

**Owner:** Evodi Phinince / Evodi Technologies. **Delivery method:** supervised incremental engineering, not an autonomous one-shot build. English is used for engineering instructions; the product supports English and Kiswahili.

**Important:** Proposed requirements, sample data, prices and performance targets are design decisions, not confirmed customer demand, measured market results, or guarantees. Validate with real contractors before commercial launch. No implementation, Git commit, push or deployment is authorized by this document alone.

---
# 01 | Reading guide & implementation contract
## Document map
| Section | Coverage |
|---|---|
| 02–03 | Product vision, target market, release scope |
| 04–05 | Tenant model, roles, end-to-end workflows |
| 06–09 | Projects, finance, materials, workforce, progress and customer portal |
| 10–11 | Premium interface, navigation, dashboard and reporting |
| 12–14 | Architecture, data model, REST API contracts |
| 15–16 | Security, quality, test and release acceptance |
| 17–19 | Milestones, local setup, Git and coding-agent rules |
| 20 | Business validation, deployment decisions and references |

## Priorities and requirement language
- **MVP / P0:** Required before the first controlled customer pilot. Implement only the agreed milestone at a time.
- **P1:** Valuable competitive upgrades after P0 is stable and the owner approves.
- **P2:** Future capabilities; document interfaces when helpful but do not build prematurely.
- **MUST** is an acceptance requirement. **SHOULD** is a preference unless there is a documented reason to diverge.

## Instructions to the coding agent
Read the entire spec and AGENTS.md before touching files. Inspect the actual workspace, installed tools and Git status. Present a short implementation plan, proposed file list, alternatives and risks. Wait for Evodi to authorize a small slice. Do not treat this document as permission to edit everything, install packages, create cloud resources or publish anything.

At the end of every slice, show what changed, what it does, how to run it, actual test outcomes and a small Git diff summary. Explain the syntax and request flow in beginner-friendly language. Stop for the owner's review before the next slice. **Evodi commits and pushes manually.**

---
# 02 | Product vision & competitive positioning
## The problem
Small and mid-sized construction teams often need to reconcile material deliveries, site expenses, approvals, progress photos and client updates across disconnected records. The product hypothesis is that a single accountable workflow will reduce reconciliation effort and make project status clearer. Interview users to establish their real workflow, devices, connectivity and willingness to pay.

| User persona | Job to be done |
|---|---|
| Contractor / owner | See cost overruns, cash availability and progress across sites. |
| Site engineer | Track work packages, submit daily reports and request approvals. |
| Storekeeper | Receive, issue, transfer and count materials accurately. |
| Accountant | Verify receipts, record approved expenses and reconcile funding. |
| Supervisor | Record daily activities, manpower and site blockers. |
| Client / property owner | View approved progress, milestones and selected financial summaries. |
| Platform operator | Onboard companies and manage subscriptions without unrestricted customer access. |

## Competitive product principles
- Built for Tanzania: TZS by default, Africa/Dar_es_Salaam time, EN/SW language, phone-first forms, printable summaries and familiar units (bags, pieces, metres, kg, m³).
- Trustworthy figures: posted expense and inventory ledgers; no unexplained balance changes; every important action traceable.
- Fast daily operations: few clicks for material issue, expense request and progress update; low-bandwidth image uploads and resumable draft entry.
- Client confidence: curated progress timeline with approved photos and clear milestone status, not raw internal financial or employee records.
- Premium quality: consistent interface, useful empty/error states, reliable exports, role-specific dashboards and secure tenant isolation.

**Success measures (pilot targets):** a trained storekeeper can record an issue in under 60 seconds; a manager can find project budget variance within 3 clicks; zero known cross-tenant data leaks; all posted transactions reconcile. Measure these, do not claim achievement before testing.

---
# 03 | Release scope & commercial direction
| Capability | Release | Boundary |
|---|---|---|
| Company onboarding, sessions, roles, audit | P0 | Invite-based tenants; platform operator administration. |
| Projects, sites, work packages, budgets | P0 | Project lifecycle, baseline and controlled revisions. |
| Funding, expenses, approvals | P0 | Operational cash tracking; not statutory accounting. |
| Inventory, transfers, supplier contacts | P0 | Stock ledger with receipts, issues, returns and adjustments. |
| Daily site reports, progress, basic photos | P0 | Approved reports and private file storage. |
| Dashboards, PDF and spreadsheet exports | P0 | Reconciled figures and permission-filtered views. |
| EN/SW, responsive design | P0 | UI labels, forms, dates, errors and critical flows. |
| Client portal, advanced approvals | P1 | Explicit client assignment, curated reports, thresholds. |
| Workforce, attendance and pay records | P1 | Operational records only; no payroll tax compliance. |
| Subscription entitlements, notices | P1 | Manual invoices first; automatic payments later. |
| Purchase orders, BOQ import, offline sync | P1/P2 | Separate workflow and validation before implementation. |
| BIM, GPS, AI forecasting, native app | P2 | Out of scope until proven demand and security review. |

## MVP boundary
Support a contractor with multiple projects and physical sites. A tenant may have one or more authorized users. Start with one currency per tenant (TZS); no cross-currency aggregation, statutory accounting, tax computation, payment custody, full ERP or offline transactional synchronization. A manually managed demo subscription can be represented by a plan/status record, without billing integrations.

## Product offer hypothesis
Starter: TZS 30,000/month (2 active projects, 5 users); Business: TZS 75,000/month (10 projects, 25 users); Enterprise: indicative TZS 150,000/month, custom limits. These are unvalidated price experiments. Define whether suspended tenants retain read/export access in written customer terms before accepting payment. Do not hard-code marketing prices as permanent business rules.

---
# 04 | Multi-tenancy & authorization
## Identity model
A Company is the tenant; Projects belong to exactly one Company; Sites belong to exactly one Project. A User can have Memberships in several companies. A Membership has one role in P0 and optional project assignments; an owner/admin can access all company projects. A ClientGrant in P1 links a client membership to a project and allowed view. The selected tenant is resolved on the server from a valid session plus active membership, never from a trusted browser-supplied company ID alone.

| Role | Authorized scope & capabilities |
|---|---|
| PLATFORM_ADMIN | Platform company/plan/status management; no implicit site/financial access. |
| OWNER / COMPANY_ADMIN | Company setup, invites, all project scopes, approvals, reports. |
| PROJECT_MANAGER | Assigned projects; budgets, approvals within authority, project reports. |
| SITE_ENGINEER | Assigned sites/projects; work packages, requests, progress reports. |
| STOREKEEPER | Assigned sites; materials and stock movements; no financial approval. |
| ACCOUNTANT | Assigned projects; finance review, posting and financial reports. |
| SUPERVISOR | Assigned sites; daily reports and workforce entries; no posting. |
| CLIENT (P1) | Read-only curated views for specifically granted projects. |

## Non-negotiable enforcement
- Every API operation checks authenticated identity, active tenant, role permission and resource-level assignment. Default deny; UI visibility is not authorization.
- All tenant-owned queries, including joins, counts, exports, file keys and background jobs, carry verified companyId; foreign IDs must belong to the same tenant and correct project/site.
- Use explicit permission names (project.read, expense.submit, expense.approve, expense.post, stock.issue, report.publish). OWNER and ADMIN may approve eligible requests but cannot approve their own requests. PLATFORM_ADMIN is a separate platform scope.
- Cross-tenant references are blocked by composite foreign keys where practical and verified in services. Unauthorized object lookups return a consistent 404; insufficient role permission on a known allowed scope returns 403.
- Membership revocation and tenant suspension take effect on the next request. Audit changes to role, membership, plans, and every financial or stock posting.

---
# 05 | Operational workflows
## Company onboarding (P0)
Platform admin creates company, invite and trial entitlement. Invited owner accepts a single-use, expiring token, sets password and configures company name, timezone, branding and currency. Owner creates a project, adds sites, assigns team, defines baseline budget and work packages. Invitation redemption is atomic; expired/reused links fail.

## The daily site cycle
1. Supervisor opens the assigned site on a phone and creates a daily report draft with work done, blockers and quantities.
2. Storekeeper records a received delivery or authorized issue against the site and material; stock changes only when posted.
3. Engineer submits expense or material request with reason and supporting document. Approver reviews and either approves or rejects with notes.
4. Accountant verifies evidence and records the actual disbursement. A posted expense changes cash/actual figures exactly once.
5. Project manager reviews progress submissions, verifies evidence and approves publication. Dashboard refreshes from committed records; client sees only published items in P1.

## State machines (server-enforced)
| Entity | Allowed progression |
|---|---|
| Project | DRAFT → ACTIVE ↔ ON_HOLD → COMPLETED → ARCHIVED; cancel from draft/active/on hold with reason. |
| Expense | DRAFT → SUBMITTED → APPROVED or REJECTED → POSTED (approved only); rejected draft can be revised and resubmitted. |
| Stock movement | DRAFT → POSTED; posted correction is a linked compensating movement. |
| Progress report | DRAFT → SUBMITTED → APPROVED/PUBLISHED or REJECTED; new revision for corrections. |
| Transfer | DRAFT → IN_TRANSIT → RECEIVED; cancellation before dispatch, reversal/return after dispatch. |

Transitions require version checks or transactional locking, server-side role checks, timestamps, actor and reason when applicable. No hard delete of posted financial/stock events. Projects cannot be archived with unresolved transactions unless an authorized closeout process is documented. Draft editing never changes ledger balances.

---
# 06 | Projects, sites & budget requirements
## Functional requirements
| ID | Required behavior (P0) |
|---|---|
| PRJ-01 | Create project with generated unique company project code, name, client reference, location, planned dates, currency and status. |
| PRJ-02 | Create physical sites within project; assign authorized staff. Prevent moving a site to another tenant/project after transactions exist. |
| PRJ-03 | Create work packages with description, owner, unit, target quantity, due date and baseline weight. Project weights sum to 100% before activation. |
| PRJ-04 | Add budget categories/lines by project and optional site; line codes unique within a project. Maintain baseline and approved revisions. |
| PRJ-05 | Track planned start/end, milestones, notes, blockers and overdue work. Search/filter active and archived projects. |
| PRJ-06 | Archive rather than delete projects with history; retain scoped reporting. |
| PRJ-07 | Budget changes require documented reason and authorized approval; preserve historic revision values. |

## Financial dashboard definitions
- Approved budget = sum of current approved budget lines. Posted expenditure = sum of posted expense amounts less posted reversals. Budget remaining = approved budget - posted expenditure.
- Approved unpaid commitment = remaining approved expense amounts not posted or cancelled. Available to commit = approved budget - posted expenditure - outstanding commitments.
- Project cash balance = posted incoming funding - posted cash disbursements + posted refunds. This is an operational fund balance, not profit, bank balance or revenue recognition.
- Over-budget submissions may be flagged; approval is blocked if available budget would be exceeded, unless owner/admin records an explicit override with reason. Check again at posting; concurrent requests must not silently overcommit.

**Example:** Budget TZS 80m; funds received 50m; posted expenses 32m; unpaid approvals 5m. Budget remaining 48m; available to commit 43m; project cash balance 18m (assuming all expenses paid from project funding). Track budget and cash separately.

---
# 07 | Expenses, funding & approvals
## Expense and funding rules (P0)
- FIN-01: Create expense draft with project/site, budget line, category, vendor/payee, description, requested amount, currency, date and evidence. Require positive amounts; prevent mismatched project/site/budget line.
- FIN-02: Submit freezes editable monetary fields. Approver reviews budget/cash impact and attachments, records approve/reject reason; requester cannot self-approve. Reject allows a new revision.
- FIN-03: Accountant posts only approved expense after proof of actual payment. P0 supports full settlement only, no split or partial payments; reference and payment method required. Prevent duplicate posting with unique expense reference, idempotency key and atomic transaction.
- FIN-04: Funding entry records actual receipt, source, reference, date, amount and evidence; authorized accountant posts. Funding does not alter approved budget. Reject duplicate references when scoped to the same funding source.
- FIN-05: Correct posted amounts through linked reversals, authorized reason and audit; original records remain unchanged. Enforce one full reversal in P0 and prevent reversal exceeding original amount. No destructive edits.
- FIN-06: Monetary calculations use PostgreSQL numeric(18,2) and decimal arithmetic; send decimal strings over API. Reject unsupported currency, negative input, NaN and excess scale. Never calculate balances with JS float.
- FIN-07: Insufficient project cash blocks disbursement unless owner has explicitly approved a documented financing exception. Show negative projected cash before approval; record override and identity.

## Approval handling
P0 has one independent approval stage for expenses and budget revisions. Approval records store subject, decision, actor, time, comment, approved amount and revision. P1 may add tiered rules by amount/category; rule version captured at submission and decisions recorded separately. Never let notification delivery failure roll back a committed financial transaction.

**Acceptance scenario:** Two accounts try to post the same approved TZS 250,000 expense simultaneously. Only one expense event and one corresponding cash disbursement can exist. Replaying the same idempotency key returns the original result; a different payload with the same key returns 409.

---
# 08 | Inventory & material control
## Material catalogue and transactions (P0)
| ID | Required behavior |
|---|---|
| INV-01 | Company-specific material codes/SKUs, names, category, base unit and low-stock threshold per site. Define quantity scale (18,3); unit conversions explicitly configured, not guessed. |
| INV-02 | Receive delivery with supplier, date, site, quantity, unit cost, reference and evidence; posting increases stock. |
| INV-03 | Issue material to work package/site activity; require positive quantity, authorization, recipient and reason. Posting decreases stock; negative balance forbidden. |
| INV-04 | Return material to site stock linked to original issue; cumulative returns cannot exceed issue. |
| INV-05 | Transfer between sites in the same project (P0); dispatch decreases source, adds in-transit quantity; receive increases destination, closes transfer. Cross-project transfer is P1 with cost allocation rules. |
| INV-06 | Record physical count and propose adjustment; manager approval required. Post signed adjustment with evidence and reason. |
| INV-07 | Low-stock indicator and movement history, filter by item/site/date. Balance is derived from movement ledger or transactionally maintained projection. |

## Consistency and costing
Maintain append-only stock movements and a unique balance row for each (company, site, material). Posting validates and updates balance and ledger in a short transaction using row locks, atomic conditional updates or serializable isolation with bounded retries. Lock transfer balance rows in deterministic order. No direct edit of on-hand stock.

P0 displays optional weighted-average valuation for operational information only: value = on-hand quantity × weighted average receipt cost; issues use current average; returns reverse linked issue cost; transfers carry source cost. If valuation cannot be implemented and tested reliably, show quantities only and explicitly defer valuation. Receipts do not automatically create expenses; link purchase evidence to expense to avoid double counting. Financial actuals use posted finance records only.

**Acceptance example:** Receive 100 bags, issue 30, transfer 20 to another site; source on hand = 50, in transit = 20 until receiving site confirms. Two simultaneous issues cannot make stock negative.

---
# 09 | Progress, workforce & client visibility
## Site reports and progress (P0)
- PROG-01: Daily report includes project/site, report date, author, weather (optional), work completed, manpower count, safety notes, blockers, photos and work-package quantity increments. Enforce one submitted report per site/date, with revisions.
- PROG-02: Manager approves only valid increments. Package completion = approved cumulative quantity / target quantity × 100, capped at 100 for display; quantities beyond target require approved scope revision or correction, not silent clipping of source records.
- PROG-03: Project progress = sum of baseline package weight × package completion fraction. Weights total 100; no arithmetic averaging of arbitrary site percentages. Freeze baseline versions; show baseline change separately. If no active baseline, show “Not configured”, not 0%.
- PROG-04: Display milestone status (not started, in progress, overdue, complete), planned versus actual dates, report history, blockers and latest published images. Retain prior revisions and approval history.
- PROG-05: Approved reports may be marked client-visible by authorized manager; unpublished notes, internal photos and employee details never appear in client payloads.

## Workforce (P1)
Company-managed worker records, optional phone, trade, assigned site and pay rate. Record attendance by worker/date/shift, prevent duplicate attendance, track approved pay periods and recorded disbursements. Separate sensitive pay access from general project access. Link recorded payment to finance ledger where relevant; avoid duplicate cash counting. Do not collect national IDs or biometric data for MVP. No employment-law or tax calculations without local review.

## Client portal (P1)
Invite client to a specific project. Provide read-only milestone timeline, progress, approved photos, manager-published summary and explicitly authorized financial summary. Never expose employee rates, supplier details, private notes, other projects or raw internal API results. Support revocation; every access checked on server. No public guessable links. Downloadable client report uses the same allowed-field projection.

---
# 10 | Premium UI & design system
## Visual direction: contemporary construction intelligence
Create a refined, trustworthy business application, not a generic AI dashboard. Use restrained color, generous spacing, crisp tables, thoughtful typography and useful charts. Brand wordmark: JengaPro / by Evodi Technologies. No fake testimonials, fictitious customer logos or unsupported “#1” claims.

| Token | Proposed value |
|---|---|
| Primary | Deep navy #142C40; navigation, headings, primary surfaces |
| Accent | Teal #087F79; key actions and verified progress |
| Secondary | Warm ochre #B7791F; attention accents, not body text |
| Background / surface | #F4F7F9 / #FFFFFF |
| Text / muted | #142C40 / #536577 |
| Danger / success | #B42318 / #16794C; pair with icons and text |
| Typography | Inter or system sans; 14–16px body, 24–32px page titles; tabular numerals |
| Geometry | 8px spacing base; 10–14px card radius; subtle borders; limited shadows |

## Interaction requirements
- Desktop: collapsible sidebar, top tenant/project selector, search, language toggle and account menu. Mobile: compact top bar, drawer or short bottom navigation, stacked cards, touch-friendly controls (target 44px).
- Use consistent buttons, forms, confirmation dialogs, data tables, status badges, breadcrumbs, toast plus inline errors, skeletons, empty states and permission-denied pages.
- Table sort/filter/pagination should work with keyboard; mobile alternatives for wide tables. Forms retain valid input when submission fails; prevent accidental duplicate submits.
- WCAG 2.2 AA is a design target: sufficient contrast, visible focus, labels, keyboard access, accessible chart alternatives and text status labels. Test manually and with tooling.
- EN/SW translations use message keys, no hardcoded mixed-language UI strings. Locale-aware number/date formatting; retain TZS symbol/code and avoid ambiguous dates. Responsive at 360, 768, 1024 and 1440px. Do not require horizontal scrolling of the whole page.

---
# 11 | Screens, dashboard & reports
| Screen / route | Essential content |
|---|---|
| /login, /invite/[token] | Sign in, recover access, invitation acceptance, validation. |
| /app/dashboard | KPIs, project health, trends, approvals queue, stock alerts, recent activity. |
| /app/projects, /app/projects/[id] | Grid/list, details tabs: overview, sites, budget, expenses, inventory, progress, reports. |
| /app/finance | Funding, expenses, approvals, budget variance, filters and detail drawer. |
| /app/inventory | Material list, site balances, receiving, issuing, transfers, counts, ledger. |
| /app/progress | Daily reports, work packages, milestone timeline, photo gallery. |
| /app/reports | Select project/date/type, preview, PDF and XLSX export. |
| /app/settings | Company profile, members, access assignments, language, audit history. |
| /platform | Separate platform admin workspace: tenants, status and plan entitlements. |
| /client/[projectId] (P1) | Curated client-facing project progress, published updates and summaries. |

## Dashboard composition
Top bar: active company and selected scope. First row: approved budget, posted spend, cash balance, overall progress (show “not configured” where applicable). Second row: budget vs actual by category, expense trend, progress milestones. Third row: pending approvals, low-stock alerts, recent reports. Role-specific widgets are based on server-filtered data; storekeepers need not see confidential financial KPIs. All figures show scope and as-of date; no hardcoded demo values in production.

## Reporting requirements
P0 reports: project summary, budget vs actual/commitments, posted expense/funding ledger, inventory balance/movement, progress/daily reports and audit trail (authorized only). PDF uses A4, company identity, project, filters, generation time, page numbers, totals and currency. XLSX uses typed date/number cells, headers and totals; prevent formula injection for user-provided text. Use server-authorized queries; export totals must match same-filter dashboard. For large exports, defer to bounded job or limit rows with clear message. No public files.

---
# 12 | Technical architecture & repository structure
## Architecture decision
Use a TypeScript modular monolith: Next.js App Router + React for web UI, Tailwind CSS and accessible components; Node.js LTS + Express REST API for business rules; PostgreSQL + Prisma ORM; Zod or equivalent shared validation. Use stable compatible releases verified at setup, pin versions in lockfile, and document Node/npm versions. Do not guess the latest version. Use private Cloudflare R2 for production attachments (local storage adapter only for local development). No microservices, Redis or message broker by default.

```text
Browser (mobile / desktop)
        | HTTPS, same-origin /api/v1
Reverse proxy / gateway
        |-- Next.js Web UI (port 3000 local)
        |-- Express API (port 4000 local)
                 |-- PostgreSQL / Prisma
                 |-- Private storage adapter -> R2
```

| Workspace | Responsibility |
|---|---|
| apps/web | App Router pages, UI components, client API, locale messages, tests |
| apps/api | Auth, policy middleware, modules, API controllers, services, repositories, tests |
| packages/contracts | Shared types, Zod schemas and API error contracts; no database secrets |
| apps/api/prisma | Schema, migrations, seed script with synthetic data |
| docs | ADRs, OpenAPI, ERD, runbook, learning notes, QA evidence |
| root | npm workspaces, lockfile, scripts, .env.example, .gitignore, CI and AGENTS.md |

Business rules belong in API services; controllers parse validated input, apply policy and map results. Repositories require tenant context, not arbitrary client-supplied filters. Web never connects directly to database. In development, proxy /api to local Express to preserve same origin. In production, use HTTPS gateway/reverse proxy, protected database network and restricted upstreams. Existing Evodi portfolio Worker/D1 is a separate product; do not overwrite or share its database. Cloudflare Workers cannot be assumed to run this Node architecture unchanged.

---
# 13 | Logical data model
All IDs use UUIDs; tenant-owned rows have companyId, createdAt, updatedAt and actor where meaningful. Store timestamps in UTC; calendar dates use date type and display in tenant timezone. Financial and inventory ledgers immutable after posting. Apply foreign keys, unique indexes and check constraints via migrations, including SQL where Prisma cannot express a constraint.

| Entity | Core fields / relationships (non-exhaustive) |
|---|---|
| Company, Plan, Subscription | slug, name, currency, timezone, status; plan limits; active period and status |
| User, Membership, Session, Invite | normalized email unique, passwordHash, membership(companyId,userId,role,status), session token hash/expiry, invite hash/expiry |
| Project, Site, Assignment | project code, status, client, dates; site(projectId); assignment membership + project/site scope |
| WorkPackage, Milestone | projectId, targetQty, unit, weight, baselineVersion, dates, status |
| BudgetRevision, BudgetLine | projectId, version, status, approver; code, amount, site optional; previous revision reference |
| Expense, ExpenseEvent | budgetLineId/logical code, request amount, state, evidence, version; immutable post/reversal, amount, reference |
| FundingEvent | projectId, amount, direction, source, reference, postedAt, reversalOfId |
| Approval | subject type/id or typed FK, revision, decision, approverId, reason, timestamp |
| Material, StockBalance, Movement | SKU, unit; siteId/materialId/onHand/avgCost/version; movement type, qty, cost, source reference |
| Transfer, Supplier | sourceSiteId, destSiteId, state, quantity, materialId; supplier name/contact |
| DailyReport, ProgressEntry | siteId, date, revision, status, notes; workPackageId, qtyDelta, approval/publish flags |
| Attachment, AuditLog | scoped object key, mime, bytes, checksum, state; actor, action, target, safe change summary |
| IdempotencyRecord | companyId, actorId, route, key, requestHash, stored response, expiresAt |
| P1: Worker, Attendance, PayRecord, ClientGrant, Notification | worker/site/date/shift; pay period; grant project fields; scoped notification |

**Constraints:** unique (companyId, projectCode), (companyId, SKU), (companyId, siteId, materialId), (companyId, userId) membership and (companyId, projectId, budgetVersion, lineCode). Composite FKs enforce same-tenant links; use stable budget line code across revisions. Unique posted event per expense and one reversal per original (P0). Index tenant + project/site + status/date for list filters. Prevent orphan attachments and unbounded cascading deletes.

---
# 14 | REST API contracts
Base path `/api/v1`. OpenAPI 3.1 is the source of API documentation. All endpoints authenticated unless health/login/invite/reset; scope is server-resolved. Route names below are proposed; maintain consistency and document changes as ADRs.

| Method / path | Operation |
|---|---|
| POST /auth/login, /logout | Session creation/revocation; rate limit login. |
| GET /auth/me; POST /auth/switch-company | Current identity, allowed memberships; validate switch and rotate session context. |
| POST /auth/invites/accept; POST /auth/reset/request, /confirm | Single-use token flows; generic reset responses. |
| GET/POST /platform/companies; PATCH /platform/companies/:id | Separate platform-only tenant onboarding/status. |
| GET/POST /projects; GET/PATCH /projects/:id | Filtered list, create, view and draft/status updates. |
| GET/POST /projects/:id/sites, /work-packages | Scoped site and work package creation/list. |
| GET/POST /projects/:id/budgets; POST /budgets/:id/approve | Draft revisions, baseline approvals. |
| GET/POST /expenses; POST /expenses/:id/submit, /approve, /reject, /post, /reverse | Explicit state transitions with reasons and idempotency. |
| GET/POST /funding; POST /funding/:id/post, /reverse | Funding drafts and immutable posting/corrections. |
| GET/POST /materials; GET /inventory/balances | Catalog and scoped stock balance. |
| POST /inventory/movements; POST /inventory/movements/:id/post | Draft and post receipt/issue/adjustment/return. |
| POST /transfers; POST /transfers/:id/dispatch, /receive | Atomic transfer workflow. |
| GET/POST /daily-reports; POST /daily-reports/:id/submit, /approve, /reject | Daily reports and controlled progress. |
| POST /attachments; GET /attachments/:id/download | Authorized private file upload/download. |
| GET /dashboard; GET /reports/:type; POST /reports/:type/export | Scoped metrics and generated exports. |

Standard success: `{ "data": {...}, "meta": {...} }`. Errors: `{ "error": { "code": "VALIDATION_ERROR", "message": "...", "fieldErrors": {}, "requestId": "..." } }`. Lists use cursor or bounded page/pageSize (default 25, max 100), stable ordering and allowlisted filters. HTTP 400 validation, 401 no valid session, 403 role, 404 out-of-scope/not found, 409 stale version/conflict/idempotency mismatch, 429 throttled. Never leak stack traces. Monetary and quantity values use decimal strings. State-changing retries use `Idempotency-Key`; versioned edits require expectedVersion and return 409 if stale.

---
# 15 | Authentication, privacy & security
## Identity and session requirements
Use established maintained password hashing (Argon2id or vetted bcrypt configuration), cryptographically random opaque session IDs stored hashed in DB, HttpOnly Secure SameSite cookies in production, short idle/absolute lifetime and explicit logout/revocation. Use same-origin API; enforce CSRF protection on state-changing requests (validated Origin plus CSRF token); no access tokens in localStorage. Invite/reset tokens are hashed, expiring, single-use and rate-limited. No default admin passwords in production. MFA for platform admin before real customer onboarding (or restrict platform access until implemented).

## Defense in depth
- Tenant context and permissions enforced for every record access, not just lists. Separate platform administration from tenant endpoints. Add negative tests for cross-company object IDs and unauthorized exports.
- Validate input via allowlisted schemas; use parameterized queries; escape displayed user content; enforce security headers, TLS, strict allowed origins, upload limits and rate limiting. Reject unsafe MIME types; check actual file signature.
- Attachment P0: allow JPG/PNG/PDF only, max 10 MB each, generate random tenant/project-scoped keys; private bucket, no public ACL. Server checks permission before issuing short-lived signed download. Validate upload before making it available; quarantine/scan production uploads or restrict upload feature until a safe review process exists. Never expose object credentials or arbitrary user-supplied keys.
- Secrets live in env/secret manager, never Git, screenshots, client bundles or logs. Use separate credentials per environment; rotate exposed keys. Restrict DB role and storage credentials; encrypt traffic. Audit event payloads redact tokens, password hashes, private document content and excessive personal data.
- Document retention, access, correction, deletion and backup policies with customers. Review Tanzania data protection requirements and lawful handling of employee/client information before commercial launch; this spec is not a legal compliance certification.

**Operational security gate:** no known critical/high exploitable issues, successful tenant-isolation tests, private storage checks, restore test and owner sign-off before live customer data. No claim of full security based only on automated scans.

---
# 16 | Quality, testing & release acceptance
| Test ID | Scenario / expected result |
|---|---|
| QA-01 | Tenant A attempts to access tenant B project, expense, file or export by ID; deny without revealing contents. |
| QA-02 | Storekeeper calls expense approval API directly; 403; no side effects. |
| QA-03 | Same requester attempts approval, expired invite or revoked membership; deny. |
| QA-04 | Two simultaneous stock issues against insufficient combined stock; only allowable issue posts; never negative. |
| QA-05 | Duplicate/replayed expense posting; one ledger/cash event only; conflicting payload rejected. |
| QA-06 | Parallel approvals and revised budget; prevent unauthorized overspend, correct override audit. |
| QA-07 | Transfer dispatch/receive twice; one debit and credit, in-transit stock reconciles. |
| QA-08 | Weighted progress from known package quantities; correct formula, revision history retained. |
| QA-09 | Dashboard, PDF and XLSX totals agree for same filters, tenant, status and period. |
| QA-10 | Unpublished client report/photos and employee pay excluded from client responses (P1). |
| QA-11 | Mobile 360px, EN/SW, keyboard navigation, errors and loading states work; no whole-page overflow. |
| QA-12 | Invalid/oversized upload rejected; file retrieval and signed URL scoped; no public access. |
| QA-13 | Fresh clone setup, migration and seed work with test DB; staging backup restore verified. |

Use Vitest (or equivalent) for unit tests, Supertest for Express API integration with isolated PostgreSQL, Playwright for browser end-to-end, and axe plus manual accessibility review. Test real database constraints and concurrency, not only mocks. CI runs lint, typecheck, test and build; failures block merge. Synthetic seed includes two companies, separate users and sample projects for isolation tests. Never use real customer data for demos.

**Proposed performance targets:** p95 ordinary scoped API reads <500ms and writes <1s at 20 concurrent pilot users on documented staging setup; useful dashboard content within 3s on representative mobile connection; export up to 5,000 rows with bounded resource use. Measure, report failures and tune; not guaranteed. Use indexes, pagination, compressed thumbnails, bounded upload, no N+1 queries. Track error rate, latency, failed jobs and storage usage without logging personal data.

---
# 17 | Delivery roadmap & milestone gates
| Milestone | Deliverable / acceptance gate |
|---|---|
| M0: Discovery | Inspect workspace, prerequisites, ADRs, approved scope and ERD sketch. No code until owner approves. |
| M1: Foundation | npm workspaces, TypeScript, lint/test scripts, local DB, Next/Express skeleton, /healthz, premium shell. Fresh local run verified. |
| M2: Identity | Company, user, membership, invite, session, roles; 2-tenant seeds and negative authorization tests. |
| M3: Projects | CRUD, sites, assignment, work packages, budget drafts/revisions; scoped UI and APIs; tests. |
| M4: Finance | Funding, expense request/approve/post/reverse, idempotency, reconciled balances and audit tests. |
| M5: Inventory | Materials, balance/ledger, receipts/issues/returns/transfers/counts; concurrency tests. |
| M6: Progress | Daily reports, approved quantities, weighted progress, attachment adapter and approval history. |
| M7: Product polish | Dashboards, reports, EN/SW, responsive and accessibility checks, staging demo. |
| M8: Pilot release | Security review, test report, backup/restore, staging smoke, owner approval and pilot feedback. |
| M9+: P1 | Client portal, workforce, subscription rules, tiered approvals; prioritize from pilot evidence. |

Each milestone is several small reviewable slices; do not implement the whole row at once. Every slice has its own approval and test outcome. A suggested first slice is documentation plus workspace bootstrap only, after inspection and authorization. Second slice is a minimal end-to-end health route and UI connection; only then introduce database/auth.

## Definition of done (every slice)
Requirement IDs mapped; approved changes only; TypeScript compiles; relevant tests actually run; error/loading/permission behavior covered; migration reviewed; no secrets; no unrelated edits; README and API docs updated where needed; Git diff reviewed by Evodi. Note unrun tests and reasons. Stop for owner sign-off. No fictitious tests, fake backend or silent placeholders marked complete.

---
# 18 | Local setup & environment plan
## Windows-first workflow
The owner uses Windows and a code editor. Inspect before installing: `node --version`, `npm --version`, `git --version`, `psql --version`, `git status --short`, `dir`. A fresh folder such as `jengapro` is preferred; never modify the existing salon or Evodi portfolio repository. Do not delete untracked files or reset existing changes. If Docker is not installed, use a local PostgreSQL installation instead; choose one setup path after owner review.

Root scripts to implement and document: `npm run dev`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run db:migrate`, `npm run db:seed`. Local web at http://localhost:3000, API at http://localhost:4000. DB on local 5432 or approved port. Scripts are proposed interfaces, not working commands until agent creates and tests them.

```dotenv
# .env.example - placeholders only, never actual secrets
NODE_ENV=development
PORT=4000
APP_ORIGIN=http://localhost:3000
DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/jengapro
SESSION_SECRET=REPLACE_WITH_RANDOM_SECRET
STORAGE_DRIVER=local
R2_ACCOUNT_ID=
R2_BUCKET=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
```

Agent must document exact env file locations and which process consumes each variable; no secrets in NEXT_PUBLIC_* variables. Use separate test database, e.g. jengapro_test, and refuse destructive test setup on non-test DB. `.gitignore` covers `.env*` (except examples), node_modules, build outputs, local uploads and logs. Database migrations must be reviewable, reproducible and committed only by owner. Run development migration on local DB only; production uses reviewed deployment migrations and backup. No `prisma migrate reset` or schema push to live environments.

---
# 19 | Agent supervision & Git workflow
## Mandatory stop-and-review protocol
Before editing: state requirement IDs, goal, files to add/change, commands, expected tests, risks and one short design choice. Ask Evodi for approval of the proposed slice. After approval, modify only listed files; if scope expands, ask again. Never run destructive commands, deploy, create paid resources, change permissions or install global dependencies without specific authorization.

After editing, show: (1) files and relevant diff, (2) what the code does, (3) key syntax explained in simple Kiswahili with English technical terms, (4) command outputs/test results or blockers, (5) one exercise Evodi can do, (6) recommended commit message and proposed next slice. Then stop. Never run `git add`, `git commit`, `git push`, `git reset --hard`, force push, remote creation or PR merge on Evodi's behalf.

## Owner's manual Git review (CMD)
```cmd
git status --short
git diff --stat
git diff
REM Inspect new untracked files in the editor as well.
REM Replace placeholders with actual reviewed file paths:
git add <reviewed-file-1> <reviewed-file-2>
git diff --cached
git commit -m "feat: scaffold project workspace"
REM Only after verifying repository and branch:
git push -u origin <your-branch>
```
Use feature branches (e.g. `feat/m1-foundation`); owner creates branch and remote after checking `git remote -v`. Commit only tested, reviewed changes and avoid staging secrets. Never push an existing project to the wrong remote. Do not paste passwords or tokens into AI chats. Review VS Code Source Control diff, including newly created files. Prefer small commits, meaningful names and GitHub PR review before merging main.

## Learning standard
Evodi should be able to explain request → validation → authentication → authorization → service → database → response → UI. The agent should teach one small feature at a time and not move forward when the owner explicitly asks for explanation. Use existing code and tests to demonstrate, not invented output.

---
# 20 | Validation, deployment & technical references
## Customer and release strategy
Interview at least five contractors/site managers and one storekeeper or accountant if available. Ask how expenses, cement/nondo, approvals, project progress and client communication work today; request a redacted example of existing forms; ask which task is painful, who approves spending and what they would pay for a pilot. Do not ask for confidential customer records. Build a synthetic demo, get written feedback, and adjust the backlog before adding P1. Compare alternatives on workflow, mobile usability, reconciliation, support and price rather than unsupported superiority claims.

Pilot deployment: separate staging/production databases, environment secrets, private attachment storage, TLS, migration plan, database backup and documented restore rehearsal. Proposed pilot RPO <=24h and RTO <=4h, confirm feasibility and cost with hosting provider. Start with a small Node-capable host and managed PostgreSQL (or other approved durable DB). Choose actual provider, plan and recurring costs later; verify limits. No deployment to the existing portfolio Worker without an architecture review. Maintain structured error logs, health checks, monitoring, incident runbook and rollback to previous application version; schema rollback requires tested migration strategy.

## Reference links (engineering guidance, not market validation)
- OWASP Multi Tenant Security: https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html
- OWASP API object authorization: https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/
- Express production security: https://expressjs.com/en/advanced/best-practice-security/
- Prisma transactions: https://www.prisma.io/docs/orm/fundamentals/transactions
- Next.js self-hosting: https://nextjs.org/docs/app/guides/self-hosting
- Cloudflare R2 presigned URLs: https://developers.cloudflare.com/r2/api/s3/presigned-urls/

## First message to the agent (copy/paste)
Read AGENTS.md and JENGAPRO_SPEC.md in full. Start M0 only. Inspect this workspace and installed tools without editing, installing, committing or pushing. Explain the architecture and the first small implementation slice in simple Kiswahili, list proposed files/commands/tests and wait for my approval. I will review all changes in the editor and commit/push Git myself. Build toward the premium design and exact acceptance criteria in the spec; do not build all modules at once.
