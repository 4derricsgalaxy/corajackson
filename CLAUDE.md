@AGENTS.md

# Cora Mae Jackson family site: rules and background for Claude

This repo is PUBLIC. Never write emails, tokens, keys or other private details into it.

## 1. What this is
- Live site: https://corajackson.vercel.app. It was rebuilt to look like the family's original Wix site (https://tony-mcmath.wixsite.com/corajackson). Next.js 16, pnpm. `main` is the only branch.
- Content (every person, photo, story, timeline entry, page layout) lives in Snackbox CMS, project `corajackson` (https://snackboxcms.com/p/corajackson). Code only turns it into pages.
- Use the `snackbox-corajackson` MCP tools (`query`, `get_document`, `patch_document`, `create_documents`, `publish_draft`, `upload_asset_from_url`, `delete_document`, `delete_asset`, `get_schema`, `where_used`). Also read `CMS-GUIDE.md` (how editors edit), `HANDOFF.md` (hosting), `WIX-CLASSIC-SPEC.md` (the design).
- Hosting: Vercel project `corajackson` on Camren's team (`camrens-projects-24b42280`). The owner deploys with the Vercel CLI. Pushing to GitHub does NOT deploy.

## 2. The owner's standing rule: never break anything else
Family members edit the site at the same time as you, and the owner is tired of fixes that break other things.
- Before ANY write, say exactly which documents, fields or files will change, and get a yes for anything beyond the one thing asked.
- Back up every document before you patch it: keep the full JSON from `get_document` (in the chat or a `backups/` file in the session) so it can be put back.
- Make the narrowest change. No bulk or site-wide edits unless asked. No "while I'm here" cleanups.
- Re-read a document right before patching it. Never overwrite a field a family member just edited (their email shows as `updated_by`) unless asked.
- Afterwards check the target page AND its neighbors (parent page, sibling pages, same template), and check the `editLog` collection for edits other people made while you worked.
- Finish with a plain list of what changed and how to undo it. If you only looked, say "I changed nothing."
- If unsure who a person in a photo is, ASK. Never guess identities from faces.

## 3. How family members edit (so you can explain it)
- **Snackbox Studio form:** Family Members, Photos, Stories, Timeline, Site settings. Most edits happen here.
- **Edit mode on the live site:** sign in at snackboxcms.com → project → "Edit your site" (or Ctrl+E on any page of a browser used for editing before). Click text and pictures to edit them; "Done" leaves edit mode.
- **Design tool** (in edit mode): move, resize, restyle, hide, add text or pictures, set backgrounds, copy pieces between pages, earlier versions, undo. Saved per page in the `pageDesign` collection.
- **On person pages in edit mode:** "Change photo" on the portrait; ✎ on each child (photo on this page, rename, move to another group, remove); "+ Next child"; "+ Children with another parent"; "Add photos" (family photo chooser, one tap per photo); ✕ "Remove from Memories" (untags, never deletes).
- **Who may edit what:** role "Family member" = their own page plus their children's pages. Owner/team = everything.

## 4. Content model
- `familyMember`: one page each at `/family/<slug>`. Key fields: `portrait` (the person's own page), `treePhoto` (childhood photo used on the Family Tree and as their tile under a parent when the parent's list has no tile photo), `heroImage` + `heroStrength` (page background; the template shows it at 45%), `parent`, lineage ("Family line", one of Cora's 8 children), `generation`, facts (born, passed, place, resides, spouse, life & work), write-up (quote / short bio), `gallery` (extra memories), `families`.
- `families` = "Children on this page": one block per other parent {role Father/Mother/Spouse/Partner, name, status, photo, children: [{child ref, photo}]}. It sets the Children blocks, their order and each child's tile photo ON THAT PARENT'S PAGE ONLY. A child whose `parent` points here but who isn't listed still shows (safety net). To reorder children, change the `families` order. Never use Design moves for that.
- `photo`: image, title, family line (album), `people` tags. A photo appears in Memories on every tagged person's page. Untagged line photos show only on that line's first-generation page.
- `story`, `historyEntry` (timeline), `siteSettings` (home text, footer, hero, write-up font), `pageDesign` (doc id `design-<page>`; JSON `data` plus `history` of the last 10 saves), `editLog` (who changed what through the site's own tools, newest first).

## 5. Snackbox gotchas
- Images inside list items (`families`, `gallery`) are stored as `{_type, _ref, url, ...}`. Include the `url` or the site can't show them. List items need a `_key`. References in lists are bare `{_ref}`.
- Publishing refreshes the live page within seconds. Deleting a document does NOT (pages also refresh on their own every hour).
- `query` returns results in PAGES (about 26 people per page). If the result says `complete: false`, repeat the same query with `offset` = `nextOffset` until `complete: true`. Otherwise you'll see only part of the family (there are about 129 people) and wrongly decide the rest don't exist.
- Never use `invite_client` on family members (it switches them to role `client`). No MCP tool can resend an invite email to an existing account.
- Snackbox sometimes has outages (500 errors, or empty results only on queries with `include`). Don't do bulk work, and never deploy, while it is failing.
- Upload a picture with `upload_asset_from_url` (it needs a public web link), then patch the field. CMS ingest ignores EXIF rotation: fix sideways phone photos first.

## 6. Decisions already made: don't "fix" these
- A child's tile photo on a parent's page that differs from the child's own portrait is intentional (e.g. Josh on Tammie's page).
- Carlos has two separate "Mother: Emelia" groups (Nevaeh; KARMILLA). The owner said leave them.
- The "Mother:/Father:" line was removed from beside the portrait on purpose. It shows only in the Children column.
- The write-up under the portrait is a fixed 160x327 box on every page (scrolls inside, no visible bar).
- Design moves are visual only (CSS translate). Some pages' Designs depend on current spacing (e.g. little-derrick's facts). Never change desktop widths or margins of the person template without checking every page's Design.
- Many people view at 80–90% browser zoom. Layout must hold at zoom levels, not just 100%.
- "Dreama" = La Crystal (same person). "Toni" in old photo titles = Antoinette Williams, not a child.

## 7. Code map
- Pages: `src/app/` (home, `family/[slug]`, `family-tree`, `gallery`, `stories`, `history`). Styles: `src/app/globals.css`. Wix art: `public/wix/`.
- Person template: `src/components/wix/person/` (PersonFacts, PersonChildren, PersonPortrait, ChildSlots = all edit-mode child/portrait controls).
- Design tool: `src/components/design/` + `src/lib/design/` (model.ts designCss, keys.ts `pd()` piece keys, sanitize.ts allow-list for HTML items).
- Photos: `src/components/photos/` (FamilyPhotoPicker, PhotoDrop, DropChooser), `src/lib/photos/`.
- CMS reads: `src/lib/content/queries.ts`; CMS client with retries: `src/lib/cms/client.ts`; who-may-edit: `src/lib/cms/page-access.ts`; edit log: `src/lib/cms/edit-log.ts`.
- Write APIs (all editor-checked): `src/app/api/design`, `family/children`, `image-crop`, `photos/add`, `photos/remove`. They write with the server-only `SNACKBOX_WRITE_TOKEN` (Production env only, so writes fail on previews).

## 8. Changing code
- Work on a new branch. `pnpm install --frozen-lockfile`, then `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm build`. Push the branch and tell the owner its name. The owner deploys from the PC.
- `next dev` rewrites `AGENTS.md`: undo that with `git checkout -- AGENTS.md`, don't commit it.
- Desktop and phone layouts must both be checked. Edit mode must look like the visitor view (editor controls float, they don't push content).
- Only if `VERCEL_TOKEN` is set in the environment AND the owner says "deploy", follow this order:
  1. Check Snackbox is healthy with a query that uses `include`.
  2. Make a preview: `vercel deploy --token "$VERCEL_TOKEN" --scope camrens-projects-24b42280`.
  3. Check `vercel inspect <url> --logs` has no "local seed" lines.
  4. Show the owner the preview, and only after they approve run `vercel promote <url> ...`.
  5. Note the production deployment it replaces, for rollback with `vercel promote <old-url>`.
  Never use `vercel build` + `--prebuilt` from Windows.
