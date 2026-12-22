# JengaPro

[Cloudflare Workers, Render Free and Neon private preview](docs/cloudflare-preview.md) uses a separate application, database and credentials. The local setup below continues to use localhost.

See [Local upgrade and verification](docs/local-upgrade.md) for the role checklist, limitations and affected files.

## Email setup

Add these settings to the private `apps/api/.env` and restart the API. Use the same browser origin for both URL settings. The test environment disables outbound SMTP.

```dotenv
APP_ORIGIN=http://localhost:3000
APP_URL=http://localhost:3000
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
SMTP_FROM_NAME=JengaPro
```

For Gmail enter the full sender address in `SMTP_USER`. Enable two-step verification and generate a [Google App Password](https://support.google.com/accounts/answer/185833?hl=en) if permitted. Put that value privately in `SMTP_PASS`. See [Google SMTP settings](https://support.google.com/a/answer/176600?hl=en) and [Nodemailer SMTP](https://nodemailer.com/smtp). Port 587 requires STARTTLS here. For implicit TLS use port 465 and `SMTP_SECURE=true`. A localhost link only opens on the machine running JengaPro.

Open **Email log → Verify SMTP** as Super Admin to test authentication without sending mail. Company administrators can use **Notifications → Email log**. The platform log covers owner invitations, subscriptions and payment messages. Company logs are tenant scoped. Self-service password resets without a company stay private. Missing settings produce `CONFIG_ERROR`. After configuration restart and retry the row. Expired or revoked invitations require a new link. Check uncertain deliveries before retrying. `ACCEPTED` means the SMTP server accepted the message. Check the inbox separately.


Local construction management for contractors in Tanzania. The application uses Next.js App Router, React and Tailwind for the English and Kiswahili interface, Express for the REST API, and Prisma with PostgreSQL for the ledgers and other records. All accounts and examples described here are synthetic.

## Current local login on Windows

This workspace uses the existing PostgreSQL service on `localhost:5432` with database `jengapro`. The configured database user is `postgres`. Use this configuration only locally. The earlier demo cluster and isolated test database remain on port 55432. No transfer of demo companies or accounts is required.

When the app is stopped, run `npm.cmd run dev` from the project root with the local PostgreSQL service running. Open [Sign in](http://localhost:3000/login). Use `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD` from the private `apps/api/.env`. The database password is separate. A platform administrator lands on [/platform](http://localhost:3000/platform) and can select **New company**. Save the company and owner email, record the external transaction under **Payments** and verify the funds independently before **Confirm payment**. This activates the plan and queues the owner invitation. See [manual setup](MANUAL_SETUP.md) and [deployment](DEPLOYMENT.md). An empty list is expected before onboarding the first company. In a second terminal use `npm.cmd run test:admin` to check login, refresh and logout in Chrome.

For a new local database on port 5432, configure `DATABASE_URL` and `MIGRATION_URL` in `apps/api/.env` for the same local database. For example use `postgresql://USERNAME:URL_ENCODED_PASSWORD@localhost:5432/jengapro`. Supply a random `SESSION_SECRET` of at least 32 bytes and the browser settings shown in the template. Configure the two Super Admin variables with a unique email and a separate random password of at least 12 characters and no more than 72 bytes. Keep quotes around values containing spaces or a hash sign. Keep all credentials private and outside cloud sync.

```powershell
npm.cmd run db:migrate:local
npm.cmd run db:seed:admin
npm.cmd run dev
```

The migration command validates the schema, applies pending migrations and generates Prisma Client for the local setup. The seed creates one platform user for the supplied email. Repeating the same seed preserves its password. Changing the password variable cannot overwrite an existing account. Use the application's password recovery flow for an existing account. A new email creates another privileged account. The generic demo seed and demo browser suite below are for the separate demo configuration only.

## Separate demo installation on Windows

Use PowerShell from the folder containing this README. Tested locally with Node.js 24.18.0, npm 11.16.0 and the PostgreSQL 18.4 command-line tools. The default PostgreSQL binary folder is `C:\Program Files\PostgreSQL\18\bin`. To use another installation, set `$env:PG_BIN` to its bin folder in this terminal. Run as an ordinary local user. Chrome is needed for browser checks.

Use a private local folder outside cloud sync whenever possible. This workspace is under OneDrive. The ignored `.local` directory holds passwords, database files and backups. `apps/api/.env` and `apps/api/uploads` contain private material. Git ignore rules cannot prevent file synchronization. Never share these paths.

For a **fresh checkout** with no installed dependencies, run the following.

```powershell
node --version
npm.cmd --version
npm.cmd ci --ignore-scripts --no-fund
npm.cmd run db:setup
npm.cmd run db:seed
npm.cmd run dev
```

For an **already prepared workspace**, use the following after restarting Windows.

```powershell
npm.cmd run db:start
npm.cmd run dev
```

Open [the sign-in page](http://localhost:3000/login). Use the hostname `localhost` because the API checks the exact browser origin. The direct [API liveness endpoint](http://127.0.0.1:4000/healthz) checks that Express responds. The [same-origin health check](http://localhost:3000/healthz) also crosses the web proxy. Successful login and a populated project view exercise the database.

Stop the two application processes with Ctrl+C in their terminal. The project database runs independently of both the application and the existing Windows PostgreSQL service. To shut down only this project's cluster after use, run the following from the root.

```powershell
& 'C:\Program Files\PostgreSQL\18\bin\pg_ctl.exe' -D "$PWD\.local\pgdata" -m smart -w stop
```

## Sign in with a demo account

`npm.cmd run db:seed` creates two companies, role-specific users, a budget and projects. Development also includes an illustrative transaction history and supporting demo PDFs. A repeat run preserves existing users and credentials. Open `.local/demo.json` privately in the editor and match the email to its generated password. There is no shared default password. Never paste this file into chat or issue reports.

| Account | Use |
| --- | --- |
| `owner@jenga.test` | Company owner, all projects, approvals, reports, team management |
| `admin@jenga.test` | Company administration |
| `manager@jenga.test` | Project manager, approvals and publication |
| `engineer@jenga.test` | Requests and site progress |
| `procurement@jenga.test` | Suppliers, quotations and purchase orders |
| `accountant@jenga.test` | Post funding and approved expenses |
| `store@jenga.test` | Stock and transfers across the two assigned sites |
| `supervisor@jenga.test` | Daily reports |
| `other@jenga.test` | Owner of the separate Kijani demo company |
| `platform@jenga.test` | Company onboarding, plan and status only |

Start with the owner and select **Masaki Residence**. Switch to **Kiswahili** in the header. Use separate browser profiles or sign out before changing roles. See the [workflow guide](docs/user-guide.md) for detailed steps.

## Database and settings

- `npm.cmd run db:setup` initializes or starts the project-owned loopback cluster at port 55432, creates separate database roles, writes local settings once and applies reviewed Prisma migrations to both databases. The bootstrap refuses to replace an unrelated existing environment. Leave any pre-existing data intact and inspect the conflict if initialization stops.
- `npm.cmd run db:migrate` regenerates Prisma Client and applies pending migrations. `npm.cmd run db:generate` only generates the client. No reset or schema push is part of setup.
- The API reads `apps/api/.env` from the API workspace. The root [template](.env.example) documents its keys. `DATABASE_URL` targets `jengapro`. The test runner sets `NODE_ENV=test` and uses `TEST_DATABASE_URL` for `jengapro_test`. Migration commands use `MIGRATION_URL` and `TEST_MIGRATION_URL`. Runtime database accounts cannot connect to the other project's database. The URL guard rejects remote hosts, unexpected database names and query overrides.
- `APP_ORIGIN`, `PORT` and `SESSION_SECRET` control browser origin checks, the API port and CSRF protection. The web server uses `API_ORIGIN` from its process environment or `apps/web/.env.local` if provided, defaulting to `http://127.0.0.1:4000`. Restart web and rebuild after changing the proxy target. Do not use public environment variables for secrets.
- The API uses `STORAGE_DRIVER=local` and keeps private objects under `apps/api/uploads/development` or `apps/api/uploads/test`. The restricted R2 download code uses the four R2 variables in the template. Production uploads remain disabled pending a quarantine and scanning workflow.

## Verification

From the project root with the database running, run these commands.

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run db:restore-check
npm.cmd audit
```

Stop the development web process before building. Use `npm.cmd start` to run the compiled API and Next build locally. In a second terminal, run `npm.cmd run test:e2e` against these local servers. Playwright uses installed Chrome. Set `$env:PW_CHANNEL='msedge'` for Edge. Browser scenarios use synthetic accounts. The isolated browser fixture forwards requests to a dedicated test Express process on a temporary loopback port. It reads the separate `.local/test-demo.json` credentials created by the seed. It leaves the payment and its evidence in `jengapro_test` and the private test storage directory. API tests create unique synthetic fixtures in the same test database.

Run `npm.cmd test` before the restore check to create test evidence. Wait for all writers to finish. The restore check copies only the synthetic test database into a new verification database, backs up the matching private test attachments, recovers them into a separate directory and checks the stored lengths and SHA-256 digests. It retains each database, dump and object copy for inspection. The local files are under `.local/jp_restore_*`. It never replaces an existing database or upload. This local rehearsal does not provide offsite recovery.

If a port is occupied, inspect the process before taking action. If the database is offline, run `npm.cmd run db:start`. If the client is stale, run `npm.cmd run db:migrate`. Avoid editing generated files inside `dist`, `.next` and `node_modules`.

## Engineering reference

- [Development progress, verification and open work](DEVELOPMENT_PROGRESS.md)
- [Somo la Kiswahili kuhusu request, transaction na malipo](docs/somo-malipo.md)
- [Owner's manual Git review and push instructions](docs/manual-git.md)
- [Scope](docs/m0-scope.md), [architecture](docs/adr/0001-architecture.md), [logical ERD](docs/erd.md) and [OpenAPI 3.1 route index](docs/openapi.json). Regenerate the API index using `npm.cmd run api:docs`.
- [Product specification](JENGAPRO_SPEC.md) and [post-P0 proposals](JENGAPRO_ADVANCED_FEATURES.md).

This is a supervised local pilot. Staging, real customer data and production services require separate approval.
