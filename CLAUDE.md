@AGENTS.md

# Cora Mae Jackson family site: rules for Claude

Live site: https://corajackson.vercel.app (Next.js 16, the "Wix classic" design). `main` is the only branch.
Content lives in Snackbox CMS, project `corajackson`. Use the `snackbox-corajackson` MCP tools (`query`, `get_document`, `patch_document`, `create_documents`, `publish_draft`, `upload_asset_from_url`, `get_schema`, `where_used`). Read `CMS-GUIDE.md` and `HANDOFF.md` first.

## The owner's standing rule: never break anything else
Family members edit the site at the same time as you. The owner is tired of fixes that break other things.
- Before ANY write, say exactly which documents, fields or files will change, and get a yes for anything beyond the one thing asked.
- Back up every document before you patch it: save the full JSON from `get_document` into the chat (or a `backups/` file in the session) so it can be put back.
- Make the narrowest change. No bulk or site-wide edits unless asked. No "while I'm here" cleanups.
- Re-read a document right before patching it. Never overwrite a field whose `updated_by` is a family member's email unless asked.
- Afterwards check the target page AND its neighbors (parent page, sibling pages, same template). Check the `editLog` collection for edits other people made while you were working.
- Finish with a plain list of what changed and how to undo it. If you only looked, say "I changed nothing."

## Content facts
- Collections: `familyMember` (person pages at `/family/<slug>`), `photo`, `story`, `timeline`, `siteSettings`, `pageDesign` (Design-tool layouts per page), `editLog`.
- A parent's `families` list ("Children on this page") decides that parent's Children blocks, order and the child tile photos ON THAT PAGE ONLY. A child's own `portrait` and tree `treePhoto` are separate. A tile photo that differs from the child's portrait is intentional: don't "fix" it.
- Images inside list items are stored as `{_ref, url}`. List items need a `_key`. References in lists are bare `{_ref}`.
- Publishing refreshes the site within seconds. DELETING a document does not: after a delete, ask the owner to open the page, or use the site's `/api/revalidate` route.
- Neither MCP tool can resend an invite email to someone who already has an account. Never use `invite_client` on family members (it changes their role to `client`).
- Members may edit their own page and their children's pages (role "Family member").

## Code changes
- Code edits are allowed in this repo, but pushing to GitHub does NOT update the live site. The live site is updated only by a Vercel deploy (`vercel deploy --prod` from `main`), normally run from the owner's PC.
- Work on a new branch, run `pnpm install`, then `pnpm lint`, `pnpm exec tsc --noEmit` and `pnpm build`, and push the branch. Tell the owner the branch name so the PC can deploy it.
- Only if `VERCEL_TOKEN` is set in the environment and the owner says "deploy": first `vercel deploy --token "$VERCEL_TOKEN" --scope camrens-projects-24b42280` (a preview), show the owner the preview link, and run `vercel promote <preview-url> --token "$VERCEL_TOKEN" --scope camrens-projects-24b42280` only after they approve it. Note the production deployment it replaces so it can be rolled back.
- This is NOT the Next.js in your training data: read `node_modules/next/dist/docs/` before writing Next code.
