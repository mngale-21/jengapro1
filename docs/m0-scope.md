# JengaPro M0.2 — Scope and review plan

Evodi approved this documentation slice only. Product decisions remain open for review against [the specification](../JENGAPRO_SPEC.md) §§01, 03–04 and 12–19. See [ADR 0001](adr/0001-architecture.md) and the [logical ERD](erd.md).

## Pilot scope (P0)

A contractor can manage several projects and sites in one company. A user may belong to several companies. Every operation on company data must stay within the active membership and its allowed resources.

Use TZS, the Africa/Dar_es_Salaam time zone and English/Kiswahili (EN/SW) for the pilot. Track operational cash separately from approved budgets. Statutory accounting, tax calculation, payment custody and offline transaction sync are outside P0.

## Local workspace on 19 December 2026

The root [package.json](../package.json) declares three npm workspaces (`apps/web`, `apps/api`, `packages/contracts`). The [lockfile](../package-lock.json) is present. Git 2.54.0.windows.1 is installed, but this folder still has no Git repository.

Node.js v24.18.0, npm 11.16.0 and psql 18.4 are available. The PostgreSQL 18 service was running. The README documents two local setups.

- [Current development setup](../README.md#current-local-login-on-windows) uses `localhost:5432/jengapro`.
- [Separate demo setup](../README.md#separate-demo-installation-on-windows) uses port `55432` for the demo and the isolated `jengapro_test` database.

### Initial discovery on 18 December 2026 (M0.1)

The Windows folder held two Markdown documents and a PDF, with no Git repository or package manifest. PowerShell could find neither Docker nor psql on PATH. The PostgreSQL service was running and `C:\Program Files\PostgreSQL\18\bin\psql.exe` reported version 18.4. Database access and the port were unverified then.

## Proposed gates

See [development progress](../DEVELOPMENT_PROGRESS.md) for earlier results and open work. M0.2 checked files, tool versions and service status. This review did not connect to a database, run application tests or verify QA-13.

| Milestone | Scope and evidence required |
| --- | --- |
| M0 · Discovery | Review prerequisites, P0 boundaries, architecture and tenant relationships with Evodi before M1. |
| M1 · Foundation | Bootstrap npm workspaces, then connect the responsive web shell to Express `/healthz`. Verify a fresh local run, lint, typecheck, tests and build. Check local migrations against an isolated test database (QA-13, setup). |
| M2 · Identity | Test invitations, sessions, membership, assignments and revocation with two synthetic companies. Begin isolation and expired invite checks (QA-01, QA-03) and verify seed setup (QA-13). |
| M3 · Projects | PRJ-01–PRJ-07. Check scoped projects and sites, 100% work package weights, budget revisions, independent approval and archival history (QA-01, QA-03). |
| M4 · Finance | FIN-01–FIN-07. Deny unauthorized approvals and self-approval. Test simultaneous approvals and duplicate postings. Reconcile cash, commitments and reversals (QA-01, QA-02, QA-03, QA-05, QA-06). |
| M5 · Inventory | INV-01–INV-07. Verify receipts, issues, returns, adjustments, alerts and transfers. Concurrent issues must never drive stock negative. Retry each transfer step without double counting (QA-04, QA-07). |
| M6 · Progress | PROG-01–PROG-05. Check daily revisions, approved weighted progress and publication flags. Deny foreign, invalid and oversized attachments (QA-01, QA-08, QA-12). |
| M7 · Product polish | Match scoped dashboard, A4 PDF and XLSX totals. Check EN/SW, keyboard access, loading and errors at 360, 768, 1024 and 1440 px (QA-01, QA-09, QA-11). |
| M8 · Pilot | Repeat applicable P0 checks, review security and private storage, rehearse backup restore (QA-13) and verify staging with separate authorization. Require owner sign-off before live data. |

Repeat QA-01 for every new tenant resource, including files and exports. Run relevant checks on each approved slice. Record actual output, skipped checks and blockers, then stop for owner review.

## Deferred work

P1 covers the client portal (QA-10), workforce, advanced approvals, subscription entitlements and notices. P0 permits manual plan/status tracking. Purchase orders, BOQ import and offline sync await separate P1/P2 decisions. BIM, GPS, AI forecasting and native apps are P2.
