# ADR 0001 — Application architecture

**Proposed for owner review.** [Specification](../../JENGAPRO_SPEC.md) §§04, 12–16 and 18. Related [scope](../m0-scope.md) and [ERD](../erd.md).

## Decision

Use a TypeScript modular monolith in npm workspaces. Keep business rules in the Express API so the web UI, reports and downloads share one authorization policy.

| Boundary | Responsibility |
| --- | --- |
| `apps/web` | Next.js App Router, React and Tailwind CSS. Render accessible EN/SW screens on port 3000 locally. Send requests through the same origin. |
| `packages/contracts` | Share Zod input schemas, types and API error shapes. Keep credentials and database code out of browser bundles. |
| `apps/api` | Node.js LTS and Express on local port 4000. Controllers validate input, policies check access, services enforce rules and repositories require verified scope. Document `/api/v1` with OpenAPI 3.1. |
| `apps/api/prisma` | Maintain the PostgreSQL schema, reviewed migrations and synthetic test data. Only the API accesses the database at runtime. |

## Example request — issuing cement (INV-03)

1. The browser requests a draft via `POST /api/v1/inventory/movements` through the local proxy. Posting later uses `POST /api/v1/inventory/movements/:id/post` with the draft's `expectedVersion`. Each action has its own `Idempotency-Key`.
2. On every request, including retries, Express validates input, checks Origin and the CSRF token, and resolves the user and active membership from the session. It verifies the role, site assignment and material ownership. A foreign resource returns 404 and a forbidden action within an allowed scope returns 403.
3. After authorization, a retry with the same scoped key and payload returns the original result. Reusing that key with changed input returns 409.
4. Creating the draft leaves stock unchanged. On a new posting, the service checks `stock.issue`, the draft version and available quantity. A stale version returns 409. Insufficient stock blocks the issue.
5. One transaction commits the posted movement, balance change, audit entry and retry result. The UI refreshes from that result. For example, issuing 30 of 100 bags leaves 70, even if the phone resends the request.

## Trade-offs and boundaries

- A single API keeps transactions local to PostgreSQL. Separate microservices would require extra coordination. Web and API still need two local processes and a proxy. Production uses an HTTPS gateway.
- Prefer the existing local PostgreSQL installation to avoid a Docker dependency. Verify access first. Keep development and test databases separate and refuse destructive test setup outside the test database.
- Use local storage only in development and private Cloudflare R2 in production. Check file scope before issuing short-lived downloads. Keep the portfolio Worker/D1 and salon project separate.
- Before M1 installation, verify stable versions against the selected Node.js LTS release and pin dependencies with a lockfile. Hosting, credentials and deployment need separate decisions.
