---
name: ship
description: >-
  Ships a feature branch through local verification, GitHub PR creation,
  auto-merge on green CI checks, and post-merge gated staging and production
  deployments. Use when the user asks to ship, merge, or deploy changes.
---

# Ship Feature Branch via Gated CI/CD

## Steps

1. **Check branch & working tree**
   - Confirm you are on a feature branch off `origin/main` (never `main`):
     `git status -sb`
   - If unrelated edits are present, stage **only** your task's files explicitly (`git add -- <paths>`).

2. **Run local verification**
   - On Windows PowerShell use `npm.cmd` / `npx.cmd` (`npm.cmd run verify` includes typecheck, Vitest, `npm run lab:check` Open Lab Golden Benchmark & protocol gate, Vite build, and Playwright E2E):
     ```powershell
     npm.cmd run verify
     npm.cmd run check:cloudflare
     ```

3. **Commit & push feature branch**
   - Commit and push: `git push -u origin <branch>`

4. **Open PR & arm auto-merge**
   - Create PR targeting `main` and enable squash auto-merge (GitHub automatically deletes the remote feature branch on merge):
     ```powershell
     gh pr create --base main --head <branch> --title "<title>" --body "<summary>"
     gh pr merge --auto --squash
     ```
   - Watch checks (`gh pr checks --watch`). If the branch falls behind or hits a merge conflict, run `gh pr update-branch` (or rebase onto `origin/main`) and re-verify.

5. **Verify post-merge gated deployment**
   - Once auto-merged, locate and watch the triggered `main` run through `Deploy to Staging` (with live Open Lab smoke check) and `Deploy to Production` (with live Open Lab smoke check):
     ```powershell
     gh run list --branch main --limit 1
     gh run watch <runId> --exit-status
     ```
