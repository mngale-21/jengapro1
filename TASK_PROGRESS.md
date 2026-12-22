# Evodi · JengaPro and portfolio integration

Updated 22 December 2026. Resume from this file. The two products remain independent.

- [x] COMPLETED AND VERIFIED
- [ ] PENDING
- [~] IN PROGRESS
- [M] MANUAL ACTION REQUIRED
- [B] BLOCKED
- [T] TESTING REQUIRED

## 0 · Audit

- [x] Inspected both existing source directories, toolchain and Git status. No Git metadata in either directory. JengaPro uses Next.js, Express and PostgreSQL through Prisma. Portfolio uses a static site with Worker and D1. No replacement systems.
- [x] Source archives in `%LOCALAPPDATA%\JengaPro-Backups\20261221-234210` as jengapro.tar and portfolio.tar. Separate source backups exclude database records and private settings.
- [x] Previous pilot verification in DEVELOPMENT_PROGRESS.md covers login, tenant permissions, role dashboards, employee and project assignment, work packages, budgets, tasks, financial and stock ledgers, procurement, progress, reports, notifications and audits. Reuse those implementations and regression-test affected flows.
- [x] Found real SMTP and preview Resend adapters, single-use activation/reset tokens and retry logs. Found portfolio Resend forwarding, D1 enquiry storage and existing administrator authentication.
- [x] Found gaps in company onboarding before payment, manual subscriptions, isolated public demo, portfolio project action controls and enquiry follow-up.

## Active work

- [x] Local test PostgreSQL 55432 migrated (7 migrations). Prisma generated. Both workspace typechecks passed. Construction and isolation 6/6 passed after correcting confirmation validation. New billing 3/3 passed including concurrent confirmations, PDF, expiry, reversal, tenant isolation and mail failure retry.
- [x] 48/48 API tests passed. Next.js and Express production builds passed. OpenAPI regenerated (105 paths).
- [x] 1–3 · API billing and owner access verified. Local PostgreSQL jengapro on localhost:5432 migrated without reset. 8/8 browser cases passed including company → payment → receipt, owner billing, role checks, construction and finance. Native login smoke exposed a same-tab BroadcastChannel reload race. Fixed by sharing one BroadcastChannel per tab. Chrome local Super Admin sign-in, company list, refresh, logout and 401 all passed after rebuilding.
- [x] Demo build passed. Chrome mobile verified 40% → 42% after manager review, cement 60 → 45, reset and zero API calls.
- [x] 4 · Public browser-only demonstration using sample data.
- [x] 5 · Preview static export and simulated proxy login, dashboard, Tasks and logout passed against local test Postgres. No remote calls.
- [M] 5 · External setup and release remain manual.
- [x] Local portfolio UI connected to worker, CMS revision checks, enquiry inbox, follow-up and links. Chrome + temporary SQLite adapter confirmed link selection, storage and simulated Resend outage. No live services involved.
- [x] 6–8 · Local Wrangler D1 schema executed in .wrangler/jengapro-preview. Sample catalogue added only when empty. HTTP 200 and both local JengaPro URLs verified. Existing public website and remote D1 untouched.
- [x] 9 · Real local Wrangler portfolio → demo → preselected enquiry and Client Login → localhost:3000/login passed in Chrome.
- [x] Final billing browser retest passed 1/1 (26.9s). An earlier run ended before background requests drained. The test now waits for network idle.
- [x] TypeScript checks and local builds passed. Web rebuilt after login fix. Lint 0 errors, 23 warnings. Full 8-test run and preview smoke preceded the broadcast fix. Rebuild preview before release.
- [M] Portfolio local admin needs ADMIN_PASSWORD in the portfolio's private .dev.vars. Local demo links use the dedicated test D1 only. Do not publish the local demo build.
- [T] Remaining live checks include production-safe uploads, domain verification, inbox delivery, reinstating public links only after release, and hosting. The demo uses selected workflows, transient state and sample reports. Portfolio admin UI is English. No subscription expiry scheduler or automatic bank verification.
- [M] External inbox delivery still requires owner setup.
- [x] 10 · DEPLOYMENT.md and MANUAL_SETUP.md added.
- [M] Owner controls external accounts, credentials, domains, personal media and live commands. No private keys or passwords in this file.
- [B] No approved preview Postgres endpoint or linked Render source verified yet. No new deployment or live email confirmed.
