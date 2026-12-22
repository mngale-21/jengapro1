# Review and publish manually

The current JengaPro folder did not have a Git repository when inspected. These steps are for the project owner after reviewing the files. They are independent of the local startup and do not deploy the application.

## Confirm the folder

```powershell
Get-Location
git status --short
git rev-parse --show-toplevel
```

If Git reports that this is not a repository, first confirm this is the standalone JengaPro folder and that you intend to start a new history. For a new repository only, run `git init -b main`. If a repository exists, check that its root is this project. Stop if the root belongs to another project. For an existing main branch, start a review branch with `git switch -c feat/local-p0`.

## Inspect and stage reviewed files

```powershell
git status --short --untracked-files=all
git check-ignore .local/demo.json .local/cluster.json apps/api/.env apps/api/uploads/test/x apps/api/dist/src/server.js apps/web/.next/x node_modules/x
git diff --stat
git diff
```

Check that every sample private or generated path above appears in the ignore output. New files are absent from an unstaged diff. Open those separately in VS Code. Review the migrations in sequence and confirm that the CI workflow is appropriate for your GitHub account before including it.

Stage only the groups you have reviewed. Check the status listing first for extra local files inside each directory.

```powershell
git add -- .gitignore .env.example package.json package-lock.json biome.json playwright.config.ts
git add -- AGENTS.md JENGAPRO_SPEC.md JENGAPRO_ADVANCED_FEATURES.md README.md DEVELOPMENT_PROGRESS.md docs
git add -- apps/api/package.json apps/api/tsconfig.json apps/api/prisma.config.ts apps/api/prisma apps/api/src apps/api/tests apps/api/scripts apps/api/seed.ts apps/api/activity.ts
git add -- apps/web/app apps/web/next.config.ts apps/web/package.json apps/web/tsconfig.json apps/web/postcss.config.mjs
git add -- packages/contracts scripts e2e .github/workflows/ci.yml
git diff --cached --name-only
git diff --cached --stat
git diff --cached
```

Keep private files, the blueprint PDF, personal IDE metadata and unrelated directories out of the commit. Check for credentials, logs, generated output, SQL dumps and uploads before continuing. The environment example must contain placeholders only.

## Commit and push

```powershell
git commit -m "feat: implement local JengaPro construction MVP"
git branch --show-current
git remote -v
```

If there is no remote, use a verified, empty private GitHub repository. Replace OWNER and REPOSITORY in `git remote add origin https://github.com/OWNER/REPOSITORY.git`. Verify with `git remote -v` again. If the remote already has history, review that history first. Never force-push.

For a new repository on main, use `git push -u origin main`. For a review branch, use `git push -u origin feat/local-p0` and open a pull request. The included GitHub Actions workflow runs on push and pull request if Actions is enabled. Check your plan and minutes first.
