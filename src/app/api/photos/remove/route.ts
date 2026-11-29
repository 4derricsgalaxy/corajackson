import { revalidatePath, revalidateTag } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { requireEditor } from "@/lib/cms/editor-auth";
import { actorFor, fromPage, logMutation } from "@/lib/cms/edit-log";
import { mayChangeFor, notYours, pageAccess } from "@/lib/cms/page-access";
import { cacheTags } from "@/lib/cms/sdk";

// "✕ Remove from Memories" on a person's page (edit mode): takes ONE photo off that person's Memories strip.
// Nothing is deleted - the picture stays in the family's photos and on everyone else's pages:
//   item = "photo:<Photos entry id>"  -> this person is taken off the photo's "People pictured"
//   item = "gallery:<asset id>"       -> the picture is taken out of this person's own "Extra Memories" list
// Only a signed-in editor, on a page they may change (requireEditor + pageAccess).

export const runtime = "nodejs";

const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
type Raw = Record<string, unknown>;
const refOf = (v: unknown) => (v && typeof v === "object" ? ((v as { _ref?: string; _id?: string })._ref ?? (v as { _id?: string })._id) : undefined);
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(req: NextRequest) {
  const editor = await requireEditor("photos");
  if (editor instanceof NextResponse) return editor;
  const { api, auth, project } = editor;
  const form = await req.formData().catch(() => null);
  const person = form?.get("person");
  const item = form?.get("item");
  if (typeof person !== "string" || !ID_RE.test(person) || typeof item !== "string") return fail("Nothing to remove was received.", 400);
  const m = /^(photo|gallery):([A-Za-z0-9_.:-]{1,80})$/.exec(item);
  if (!m) return fail("This photo can't be removed here.", 400);
  const [, kind, id] = m;

  try {
    const access = await pageAccess(editor.email, (a) => mayChangeFor(a, person));
    if (!mayChangeFor(access, person)) return fail(notYours(access), 403);
  } catch (err) {
    return fail(`Could not check which page is yours: ${(err as Error).message}`, 502);
  }

  const read = (docId: string) =>
    fetch(`${api}/doc/${encodeURIComponent(docId)}`, { headers: auth, cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ result?: Raw | null }>) : null))
      .then((j) => j?.result ?? null)
      .catch(() => null);
  const mutate = (mutations: unknown[], published: boolean) =>
    fetch(`${api}/mutate`, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ mutations, actor: actorFor(editor, "Remove from Memories"), ...(published ? { perspective: "published" } : {}) }),
      cache: "no-store",
    }).catch(() => null);

  const member = await read(person);
  const name = typeof member?.title === "string" ? member.title : "";
  if (!member || !name) return fail("Couldn't find this person in Snackbox.", 404);

  let res: Response | null;
  if (kind === "photo") {
    const photo = await read(id);
    if (!photo) return fail("Couldn't find that photo in Snackbox. Reload the page and try again.", 404);
    const people = Array.isArray(photo.people) ? (photo.people as Raw[]) : [];
    const left = people.filter((r) => refOf(r) !== person);
    if (left.length === people.length) return NextResponse.json({ ok: true, already: true });
    // a family-line photo tagged with nobody else would still show on the line's head's page
    if (!left.length && refOf(photo.lineage) === person)
      return fail(`This photo is in ${name}'s family album, so it would still show here. In Snackbox → Photos, tag the people who are in it instead.`, 409);
    const title = typeof photo.title === "string" ? photo.title : "Photo";
    res = await mutate(
      [
        { patch: { id, set: { people: left } } },
        logMutation(editor, { tool: "Remove from Memories", page: fromPage(req), entries: [id], detail: `Took "${title}" off ${name}'s Memories (untagged ${name}; the photo was kept)` }),
      ],
      true,
    );
  } else {
    const gallery = Array.isArray(member.gallery) ? (member.gallery as Raw[]) : [];
    const at = gallery.findIndex((g) => refOf(g) === id);
    if (at < 0) return NextResponse.json({ ok: true, already: true });
    res = await mutate(
      [
        { patch: { id: person, set: { gallery: gallery.filter((_, i) => i !== at) } } },
        logMutation(editor, { tool: "Remove from Memories", page: fromPage(req), entries: [person], detail: `Took a picture (${id}) out of ${name}'s Extra Memories (the picture was kept)` }),
      ],
      false,
    );
  }
  if (!res?.ok) {
    if (res) console.warn("[photos/remove] Snackbox refused:", res.status, (await res.text().catch(() => "")).slice(0, 300));
    return fail(res ? `Snackbox did not save it (it answered ${res.status}). Try again in a moment.` : "Snackbox didn't answer. Try again in a moment.", 502);
  }
  revalidateTag(cacheTags.type(project, "photo"), { expire: 0 });
  revalidateTag(cacheTags.type(project, "familyMember"), { expire: 0 });
  revalidatePath("/", "layout");
  return NextResponse.json({ ok: true });
}
