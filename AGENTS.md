# JengaPro - supervised coding instructions

Read `JENGAPRO_SPEC.md` completely. It is the product requirements and engineering baseline. Treat proposed decisions as reviewable, not authorization for all work.

## Workflow (mandatory)
1. First inspect the actual workspace, Git status and tool versions using read-only commands. Identify whether it is an empty/new repo. Never modify the salon or portfolio repo.
2. Start M0 only. Give Evodi a small plan (requirement IDs, exact files, commands, tests, risks, alternatives). Wait for explicit approval before creating/editing files, installing dependencies or moving to another slice.
3. Implement only the approved slice. If scope expands, stop and request approval. Prefer small, understandable changes over generating the whole system.
4. Explain key syntax, purpose and request flow in simple Kiswahili with English technical terms. Show the actual diff and include new files, actual test output, known blockers, a short practice exercise and suggested commit message.
5. Stop for review. Evodi stages, commits and pushes manually. Never run git add/commit/push, create remotes, merge PRs, reset, force push, delete untracked files, deploy, change production data or create paid resources. No destructive actions or global installations without specific approval.

## Architecture and quality
- Next.js App Router + TypeScript/Tailwind UI; Node.js LTS/Express REST API; PostgreSQL/Prisma; npm workspaces. Check compatibility and pin dependencies. Private R2 storage adapter for production, local-only dev storage. Separate from existing Cloudflare portfolio.
- Enforce tenant, role and resource scope on server for every query, export and file. No implicit platform-admin tenant access. Immutable posted financial/inventory ledgers, decimal arithmetic, atomic transactions, idempotency, version checks and negative tests.
- Follow P0 scope, milestone gates, premium responsive design system, EN/SW and acceptance tests in spec. No mock output presented as real, no fabricated test results, no secrets in Git or logs. No default passwords or live customer data in seeds.
- Before completion, run relevant lint/typecheck/tests/build if authorized, disclose failures/unrun checks, and update docs. Do not mark incomplete features done.

## Start prompt
Read the spec. Inspect only; propose M0 and the first small slice. Do not edit anything until Evodi explicitly approves.
