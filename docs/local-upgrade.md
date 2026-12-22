# JengaPro local upgrade

## Start and verify

1. Follow the existing-database instructions in [README](../README.md). Keep `apps/api/.env`, `.local` and uploads out of shared storage, backups without encryption and Git. This workspace is under OneDrive. Git ignore rules do not prevent cloud sync.
2. With the current database, run `npm.cmd run db:migrate:local`, `npm.cmd run build` and `npm.cmd start` from the workspace root. Open http://localhost:3000/login and http://127.0.0.1:4000/healthz. The health endpoint tests HTTP only. Sign in to verify database access.
3. Use the existing Super Admin credentials privately. For first-time setup set `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD` then run `npm.cmd run db:seed:admin`. This preserves existing credentials. Demo users have separate random passwords. For the isolated browser suite, with test URLs configured, run `npm.cmd run db:migrate` and the following in a separate PowerShell terminal.

```powershell
Set-Location apps/api
$env:NODE_ENV='test'
node seed.ts
Remove-Item Env:NODE_ENV
Set-Location ../..
npm.cmd test
npm.cmd run test:e2e
```

Open `.local/test-demo.json` privately for synthetic credentials. Those accounts live on the test database. To add the demo to a dedicated development copy, use `npm.cmd run db:seed` there. It populates both configured databases. Do not run it on a database containing business data.

## Manual acceptance

- [ ] Super Admin registers a synthetic company and invites an owner. Test SMTP in Email log and verify actual receipt using an authorized test mailbox. Confirm reuse and expired links fail. Platform access must exclude tenant records.
- [ ] Owner sets a password, signs in and creates a draft project with a site. Invite, edit, assign, revoke, suspend and reactivate employees. Check the suspended session in a different browser. Verify reset revokes all sessions.
- [ ] Engineer proposes measurements. Manager creates the packages and tasks. Verify incomplete weight drafts save and submission requires 100%. Check dependent tasks, evidence, rejection, rework, completion and reassignment.
- [ ] Manager submits TZS 50 million. Accountant reviews and owner approves baseline and budget. Activate. Confirm an independent reviewer is required. Post TZS 20 million funding.
- [ ] Request 40 cement bags. Manager approves. Storekeeper opens a shortage request. Procurement obtains a quote for 100 at TZS 20,000. Accountant verifies. Owner approves and procurement orders. Post a matching receipt, then pay once with evidence and issue 40.
- [ ] Check stock 60 bags, spending TZS 2 million, budget remaining TZS 48 million and cash TZS 18 million. Verify overspending, duplicate posting and issuing excess stock fail.
- [ ] Supervisor submits measured daily work. Manager approves. Compare weighted progress and report totals, including PDF and Excel. Complete remaining work before submitting for owner closeout.
- [ ] Test a second tenant, restricted sites and role changes. Verify notifications are private and can be marked read. Check EN/SW and mobile layouts. Restart the local app and check previously saved rows.

## Scope and implementation

The local platform role is `PLATFORM_ADMIN`. Company administrators retain delegated company access. Final budget and project completion approval belong to the owner. Module restrictions remove privileges within a role. The API reloads membership and assignments per request. Roles cannot grant themselves access. Overspending requires a reviewed budget revision. A purchase currently takes one exact delivery. Split receipts and partial supplier payments are outside this workflow.

The transactional outbox stores delivery metadata with the business change. The worker signs temporary links with a server secret and checks the stored token hash, expiry and revocation. An interrupted delivery requires reconciliation before retry. No bounce tracking or paid messaging service is included. Production deployment, external client portal, AI, GPS, OCR and offline synchronization remain outside this local pilot.

## Files by area

- Root configuration includes `.env.example`, `package-lock.json` and `apps/api/package.json`. Database changes are in `apps/api/prisma/{schema,projects,operations,tasks,procurement,messaging}.prisma`, migration `202612200001_saas_workflows` and `apps/api/seed.ts`.
- API work in `apps/api/src` includes `app.ts`, `server.ts`, `core.ts`, `auth.ts`, `admin.ts`, `limits.ts`, `sample.ts`, `events.ts`, `mail.ts`, `messages.ts`, `tasks.ts`, `projects.ts`, `attachments.ts`, `operations.ts`, `procurement.ts`, `inventory.ts`, `materialRequests.ts`, `reports.ts` and `dashboard.ts`.
- Web work in `apps/web/app` includes `client.ts`, `shared.tsx`, `Workspace.tsx`, `Dashboard.tsx`, `Administration.tsx`, `TeamManagement.tsx`, `Messages.tsx`, `Tasks.tsx`, `Projects.tsx`, `Operations.tsx`, `Procurement.tsx` and `Reports.tsx`.
- Verification includes `apps/api/tests`, `e2e`, `apps/api/scripts/openapi.mjs`, `docs/openapi.json`, `README.md`, `docs/user-guide.md` and `DEVELOPMENT_PROGRESS.md`. This inventory describes the upgrade areas. A Git baseline was unavailable.

**Zoezi** — Badilisha kiasi cha mifuko iliyotolewa kwenye jaribio la mafunzo. Kabla ya kuendesha test, hesabu salio la stoo na eleza kwa nini gharama ya ununuzi haibadiliki. Angalia jinsi transaction moja inavyoweka rekodi ya uamuzi na taarifa ya mtumiaji pamoja.

Suggested commit after review — `Connect project approvals, team access, procurement, tasks and private notifications`.
