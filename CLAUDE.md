# Personal Dashboard: Agent Instructions

## Live data

The server's checkout runs the live dashboard on port 8787, and its `data/` holds edits the owner keeps making while agents work.

- Run every manual test on a copy: copy `data/` to a scratch folder and start a second instance with `DATA_DIR` set to the copy and `PORT` set to a free port. Point test browsers at that port, never at 8787 or the tailnet URL.
- `npm run dev` uses the live `data/` and port 8787 unless `DATA_DIR` and `PORT` are set, so always set both.
- Never write to, restore, or copy over the live `data/`. A restore once overwrote the owner's newer edits, which could not be recovered.
- Deploys rebuild the code only and reuse the live `data/` as is.
- Never print `secrets.json`.

## Release tags

After deploying a release, create its annotated Semantic Versioning tag `vMAJOR.MINOR.PATCH` on the merge commit (MINOR for new features that keep stored data and backups compatible, PATCH for fixes only, MAJOR when stored data or backups would no longer load in the previous version; the root and workspace package.json versions and `/api/health` match it), check that it points at the expected commit, run `git push origin <tag>`, and report the result. The owner has approved this push for every release, so don't ask. The approval covers release tags only, not merges, force-pushes, or other outward actions.
