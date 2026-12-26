# JengaPro · Private preview on the free plans

This is an isolated, synthetic-data preview. The free services depend on plan eligibility, quotas and available capacity. Stop at any billing, plan upgrade or paid-resource prompt. Do not connect the portfolio, salon, local database, existing customer data or real financial records.

## 1. Local checks in PowerShell

Run one command at a time in the JengaPro root. Node 24.18 and npm 11 were used locally. A clean checkout needs `npm.cmd ci --ignore-scripts` first. Keep the current local API and PostgreSQL settings unchanged.

```powershell
npm.cmd run preview:api:build
npm.cmd run preview:web:build
npm.cmd run preview:test
npm.cmd run preview:smoke
npx.cmd --yes wrangler@4.176.0 deploy --dry-run --config deploy/cloudflare/wrangler.jsonc
```

The Chrome smoke test uses the seeded `jengapro_test` database and private `.local/test-demo.json`. It runs the Worker handler with local asset and network adapters. Signed JWTs and HTTPS mail responses have separate isolated tests. A dry run packages assets locally. The cloud commands below are separate manual steps.

## 2. Prepare a new private project

1. Sign in to [Cloudflare](https://dash.cloudflare.com/). Check the intended account and confirm **jengapro-preview** is unused. Stop if it already belongs to another deployment. Never run deployment commands from your portfolio folder. The config has no portfolio routes, DNS, D1 or KV bindings. Use your own Workers account subdomain throughout.
2. Create a new project on [Neon Free](https://console.neon.tech/) and a dedicated database named `jengapro_preview`. Choose a new endpoint. Keep the database empty. Copy the connection strings privately. Select the direct endpoint for migrations. For the API, use the same endpoint with pooling or direct. Prefer a separate least-privilege application role with the required table permissions.
3. In PowerShell run these two commands once. The first creates a new private file in your Windows home directory with random, distinct secrets and a generated preview admin password. It refuses to overwrite an existing file. Keep this file outside OneDrive and Git. Do not copy its contents into chat.

```powershell
npm.cmd run preview:setup -- init
notepad.exe "$HOME\.jengapro-preview.env"
```

Fill only the blank fields. Keep the generated secrets. Use fresh credentials for this preview.

| Field | Value |
|---|---|
| APP_ORIGIN | `https://jengapro-preview.YOUR-SUBDOMAIN.workers.dev` with your actual lowercase subdomain, no trailing slash |
| DATABASE_URL | Neon connection for the preview database, with the exact parameters described below |
| MIGRATION_URL | Same database and direct endpoint with no `-pooler` suffix |
| SUPER_ADMIN_EMAIL | A real mailbox you control, also permitted by the Cloudflare Access policy |

Neon URL format is `postgresql://USER:ENCODED_PASSWORD@ep-EXAMPLE.REGION.aws.neon.tech/jengapro_preview?sslmode=verify-full`. Replace placeholders using the connection dialog. Keep percent-encoded credentials. If Neon includes `&channel_binding=require`, keep it after `sslmode=verify-full`. Remove other query parameters. This preview checks the database name, host, TLS and matching endpoints. [Neon connection guide](https://neon.com/docs/connect/connect-from-any-app).

Run this local validation before connecting to Neon.

```powershell
npm.cmd run preview:setup -- check
```

The following commands change only the configured remote **preview** database. Review the destination first. Do not run these on your existing business database. The first command applies the checked-in migrations. The second creates the preview administrator and refuses to promote an existing user or change an existing password.

```powershell
npm.cmd run preview:setup -- migrate
npm.cmd run preview:setup -- seed
```

Never run the ordinary local demo seed against a hosted database.

## Existing deployment with direct customer login

For an existing private preview, the following steps replace the whole-host Access
requirement and the recipient allowlist below. Keep the existing issuer, audience,
Worker secret and application URLs. Never commit a local Wrangler config containing secrets.

1. Deploy the updated API on Render with `DIRECT_CUSTOMER_LOGIN=true`. Without this
   explicit setting the API continues to require Access for everybody.
2. Deploy the matching Worker with the existing static export and Worker bindings.
   From the project root run `npx.cmd --yes wrangler@4.176.0 deploy --config deploy/cloudflare/wrangler.jsonc`.
3. In Cloudflare Zero Trust edit the existing Access application's public hostname.
   Restrict its path to `admin-login` only, retain the admin allow policy and remove
   any whole-host coverage for this hostname. Keep the same application AUD.
4. Super Admin starts at `/admin-login` for Cloudflare verification, then signs in
   with the matching account. Revisit this URL after logout or proof expiry (at
   most one hour). For an admin reset open the link in that same browser.
5. In a separate private window check that `/login`, `/invite` and `/reset` open
   without Access. Verify a test customer can activate and sign in, while
   `/admin-login` still prompts for Access and direct Render API calls return 403.

To roll back, restore whole-host Access first, then disable direct login on Render.

## 3. Publish the new Worker and require Access

After authorizing publication and completing the local dry run, run the command below. It creates or updates the named Worker in the currently selected Cloudflare account. A missing Cloudflare Access assertion blocks navigation and missing backend secrets block API forwarding. A first visit can show `ACCESS_REQUIRED` until you configure Access.

```powershell
npx.cmd --yes wrangler@4.176.0 deploy --config deploy/cloudflare/wrangler.jsonc
```

In Workers & Pages open **jengapro-preview → Settings → Domains & Routes**. Enable [Cloudflare Access for the deployed workers.dev hostname](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/). Protect the entire hostname including all API paths. Configure an Allow policy for your own email only and [one-time PIN](https://developers.cloudflare.com/cloudflare-one/identity/one-time-pin/). Do not use Everyone or Bypass. Confirm the hostname exactly matches APP_ORIGIN. Copy the team origin and application audience tag from Access for the next step. No other Worker or custom domain is required.

## 4. Connect the Express backend

[Render](https://dashboard.render.com/) needs a Git source or a prebuilt image. The provided [Blueprint](https://render.com/docs/blueprint-spec) uses a Git repository containing the reviewed changes. The owner publishes the repository manually. Never commit environment files, uploads, .local, logs, generated output or credentials. If there is no reviewed remote repository yet, stop before this step.

In Render choose **New → Blueprint**. Select the dedicated JengaPro repository and its root `render.yaml`. Review that there is exactly one Node web service on **Free**. Automatic service deployments are disabled. No background service, paid database or disk should appear. Render generates a separate runtime session secret. Supply the following values privately in Render.

| Render setting | Value |
|---|---|
| APP_ORIGIN and APP_URL | Same exact HTTPS Worker origin as your private file |
| DATABASE_URL | Preview runtime URL from your private file |
| ORIGIN_SECRET | Same private random value used by the Worker |
| CF_ACCESS_ISSUER | Team origin such as `https://YOUR-TEAM.cloudflareaccess.com` without a trailing slash |
| CF_ACCESS_AUD | 64-character application AUD tag from Cloudflare Access |

Never add the admin password or migration URL to Render. After the build succeeds, check `https://YOUR-SERVICE.onrender.com/healthz`. Expect HTTP 200. A direct visit to the Render API at `/api/v1/auth/me` should return 403. The health route intentionally reveals no data and does not test the database.

## 5. Link the services privately

These commands prompt for values. Do not append the values to a command or save them in the repository. Each update changes the preview Worker.

```powershell
npx.cmd --yes wrangler@4.176.0 secret put API_ORIGIN --config deploy/cloudflare/wrangler.jsonc
npx.cmd --yes wrangler@4.176.0 secret put ORIGIN_SECRET --config deploy/cloudflare/wrangler.jsonc
```

For API_ORIGIN enter the exact Render origin starting with https and ending with .onrender.com without any path or trailing slash. For ORIGIN_SECRET use the value in the private preview file. The Worker forwards the application session cookie and Access assertion to this fixed origin. The API verifies the [signed assertion](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/), checks the Worker secret and matches the email to the signed-in account. The usual company, role, CSRF and resource checks still apply.

## 6. Verify and understand limits

- Open your Worker URL ending in `/login` in a private window. Complete Cloudflare Access first. Sign into JengaPro using the preview administrator email and generated password. Check the platform dashboard, refresh and sign out. Test a disallowed email separately. Never send anyone an OAuth link, PIN or password.
- For a test invite, allow the recipient address in Cloudflare Access first. [Render Free](https://render.com/docs/free) blocks SMTP ports 25, 465 and 587. To enable preview mail, configure optional `RESEND_API_KEY` and `RESEND_FROM` privately in Render for an authorized [Resend](https://resend.com/docs/api-reference/emails/send-email) sender. Confirm free quota and sender restrictions first. Check Email log and retry only intended deliveries. A successful connection check cannot prove inbox delivery. Local Nodemailer settings remain separate.
- Render can sleep after 15 idle minutes. First requests and queued email may wait for the next wake-up. Free storage is ephemeral. Hosted uploads and evidence-required workflows remain locked until private object storage and safe file review are set up. Local uploads are unchanged.
- The existing Next.js app uses a shared browser workspace. This preview exports that shell and serves it using [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/). Project data always comes from the API. New server-rendered Next features will need a fresh deployment review.
- To pause external access, remove the Access allow policy or disable the dedicated Worker route and suspend the Render preview. Retain Neon data. Rotate exposed keys using the provider dashboards. Do not reset a database to undo a bad deployment.
