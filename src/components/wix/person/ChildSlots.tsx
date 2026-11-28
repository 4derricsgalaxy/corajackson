"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { failText, plainError, sendForm } from "@/lib/net";
import { HeicDecodeError, MAX_RAW_BYTES, isHeicFile, preparePhoto } from "@/lib/photos/prepare";
import { FamilyPhotoPicker } from "@/components/photos/FamilyPhotoPicker";

/**
 * Edit mode only, on the pages the signed-in editor may change: "plug and play" slots in the Children section.
 * Every block (one per other parent) ends with ONE empty child slot - photo + name - and the next one appears
 * only once that one is saved. An empty slot is never seen by visitors, and none show while Design is open.
 * A page with no children starts from the "Add children" button, which turns it into the standard page with
 * the first slot: the other parent (photo, name, marital status) and the first child.
 * Everything is saved by /api/family/children.
 */

export const ROLES = ["Mother", "Father", "Spouse", "Partner"];
/** the tiles are 99px wide and the other parent's frame 74px: 1200px is plenty, and keeps two pictures under the request limit */
const SLOT_SIDE = 1200;

type Fields = Record<string, string | Blob | undefined>;
export type Picked = { blob: Blob; name: string; preview: string };

/** a picked file -> an upright JPEG (or the HEIC original when this browser can't read it) + a local preview */
export async function pickPicture(file: File): Promise<Picked> {
  try {
    const p = await preparePhoto(file, SLOT_SIDE);
    return { blob: p.blob, name: p.name, preview: URL.createObjectURL(p.blob) };
  } catch (err) {
    if (err instanceof HeicDecodeError || (await isHeicFile(file))) {
      if (file.size > MAX_RAW_BYTES) throw new Error("This iPhone photo is too big to use here. Save it as a JPG and try again.");
      const name = /\.hei[cf]$/i.test(file.name) ? file.name : `${file.name || "photo"}.heic`;
      // (a File under that name, so the upload carries the .heic name the server recognises it by)
      return { blob: new File([file], name, { type: file.type || "image/heic" }), name, preview: "" };
    }
    throw err;
  }
}

/** what a save answers: the group and/or child it made */
export type Saved = { block?: string; child?: string };

/** Saves on this page go one at a time (two at once could each change the same list, and one would be lost). */
let queue: Promise<unknown> = Promise.resolve();
export function send(path: string, op: string, fields: Fields, verb: string): Promise<Saved> {
  const run = queue.then(() => sendNow(path, op, fields, verb));
  queue = run.catch(() => undefined);
  return run;
}

async function sendNow(path: string, op: string, fields: Fields, verb: string): Promise<Saved> {
  const form = new FormData();
  form.set("path", path);
  form.set("op", op);
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) continue;
    if (v instanceof Blob) form.set(k, v, v instanceof File ? v.name : `${k}.jpg`);
    else form.set(k, v);
  }
  let res: Response;
  try {
    res = await sendForm("/api/family/children", form);
  } catch (err) {
    throw new Error(plainError(err, verb));
  }
  const out = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string } & Saved;
  if (!res.ok || !out.ok) throw new Error(out.error ?? failText(res.status, verb));
  return { block: out.block, child: out.child };
}

/** one save at a time per slot, with its error in plain words; the page re-reads Snackbox afterwards
 *  (and the slot stays "busy" until the updated page is there) */
function useSave() {
  const router = useRouter();
  const [saving, setBusy] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState("");
  const busy = saving || refreshing;
  const run = async (job: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await job();
      startRefresh(() => router.refresh());
      return true;
    } catch (err) {
      setError((err as Error).message || "Something went wrong.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

/** a picture held in the slot until Save: picking it turns it upright and shows it */
function usePicked() {
  const [picked, setPicked] = useState<Picked>();
  const [error, setError] = useState("");
  const [getting, setGetting] = useState(false);
  useEffect(() => () => { if (picked?.preview) URL.revokeObjectURL(picked.preview); }, [picked]);
  const take = async (f: File) => {
    setError("");
    setGetting(true);
    try {
      setPicked(await pickPicture(f));
    } catch (err) {
      setError((err as Error).message || "Couldn't use this picture.");
    } finally {
      setGetting(false);
    }
  };
  return { picked, take, clear: () => setPicked(undefined), error, getting };
}

function Thumb({ picked, getting, label, className }: { picked?: Picked; getting: boolean; label: string; className: string }) {
  return (
    <span className={className} style={picked?.preview ? { backgroundImage: `url(${picked.preview})` } : undefined}>
      {!picked?.preview && <span>{getting ? "Getting it ready…" : picked ? "Photo picked" : label}</span>}
    </span>
  );
}

function Problem({ text }: { text: string }) {
  return text ? <span className="kid-slot-error" role="alert">{text}</span> : null;
}

/* ------------------------------------------------------------------ */

/** the empty child slot at the end of a block: photo + full name, then Save */
export function KidSlot({ path, block, first }: { path: string; block: string; first: boolean }) {
  const photo = usePicked();
  const [name, setName] = useState("");
  const save = useSave();
  // where the photo comes from: the family's photos or this computer/phone (the chooser offers both);
  // a family photo is held here (asset + its picture) until Save, like a picked file
  const [choosing, setChoosing] = useState(false);
  const [family, setFamily] = useState<{ asset: string; url: string }>();
  const ready = name.trim().length > 0 && !photo.getting;

  const submit = () =>
    void save
      .run(() => send(path, "child-add", { block, childName: name.trim(), childPhoto: family ? undefined : photo.picked?.blob, childPhotoAsset: family?.asset }, "add this child"))
      .then((ok) => {
        if (!ok) return;
        setName("");
        photo.clear();
        setFamily(undefined);
      });
  const shown: Picked | undefined = family ? { blob: new Blob(), name: "", preview: family.url } : photo.picked;

  const { spot, wide } = useNextSpot();
  const controls = (
    <>
      <button type="button" className="kid-slot-photo" onClick={() => setChoosing(true)} disabled={save.busy} title="Pick this child's photo: from the family's photos or your computer / phone">
        <Thumb picked={shown} getting={photo.getting} label={first ? "+ Child's photo" : "+ Next child"} className="kid-slot-thumb" />
      </button>
      {choosing && (
        <FamilyPhotoPicker
          title={name.trim() ? `Photo of ${name.trim()}` : "The new child's photo"}
          who={name.trim() || undefined}
          savesNow={false}
          onPick={async (p) => {
            if (!p.a) return;
            photo.clear();
            setFamily({ asset: p.a, url: p.u });
          }}
          onFile={async (f) => {
            setFamily(undefined);
            await photo.take(f);
          }}
          onClose={() => setChoosing(false)}
        />
      )}
      <input
        className="kid-slot-name"
        value={name}
        placeholder="Full name"
        aria-label="Child's full name"
        maxLength={120}
        disabled={save.busy}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && ready) submit(); }}
      />
      {(name || shown) && (
        <button type="button" className="kid-slot-save" onClick={submit} disabled={!ready || save.busy}>
          {save.busy ? "Saving…" : name.trim() ? "Save" : "Type the name"}
        </button>
      )}
      <Problem text={photo.error || save.error} />
    </>
  );
  // wide screens: a small card in the next free spot of the list, scrolling and moving with the children like a photo (see useNextSpot)
  if (wide) {
    return (
      <li className="kid-slot kid-slot-mini" data-drop-newkid={block} ref={spot}>
        {controls}
      </li>
    );
  }
  return <li className="kid-slot" data-drop-newkid={block}>{controls}</li>;
}

/**
 * On a wide screen the empty slot takes no room (the page is laid out as visitors see it) and sits, as a small card,
 * in the spot the next child will take: the next free cell of the 3-across grid, or, when the row is full, right at its
 * end (never down on the next group's photos). It stays inside the children's list, so it scrolls and moves with its group exactly like the photos do.
 * When the children were moved in Design, it takes the move of the child before it, so it lines up with the moved photos. Phones keep the slot in the list.
 */
function useNextSpot() {
  const spot = useRef<HTMLLIElement>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 980px)");
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  useEffect(() => {
    const li = spot.current;
    const ul = li?.parentElement;
    if (!wide || !li || !ul) return;
    const place = () => {
      const cs = getComputedStyle(ul);
      const cols = cs.gridTemplateColumns.split(" ").map((v) => parseFloat(v) || 0);
      const colGap = parseFloat(cs.columnGap) || 0;
      const tiles = Array.from(ul.children).filter((c): c is HTMLElement => c instanceof HTMLElement && !c.classList.contains("kid-slot"));
      const n = tiles.length, per = Math.max(1, cols.length), col = n % per, row = Math.floor(n / per);
      const top = row * per < n ? tiles[row * per].offsetTop : 0;
      // a group with no children yet: the card sits just right of its "No Children", inside the group
      const none = ul.previousElementSibling;
      if (!n && none instanceof HTMLElement && none.classList.contains("wix-person-nokids")) {
        const words = document.createRange();
        words.selectNodeContents(none);
        const at = ul.getBoundingClientRect(), text = words.getBoundingClientRect();
        li.style.left = `${text.right - at.left + 10}px`;
        li.style.top = `${text.top - at.top + text.height / 2 - li.offsetHeight / 2}px`;
        return;
      }
      // a full row: the card goes at the end of it, beside the last child, so it never lands on the next group
      if (n && col === 0) {
        const last = tiles[n - 1];
        const [x, y] = movedBy(last);
        li.style.left = `${last.offsetLeft + last.offsetWidth + 6 + x}px`;
        li.style.top = `${last.offsetTop + y}px`;
        return;
      }
      // the neighbour it lines up with: the child to its left
      const [x, y] = col > 0 ? movedBy(tiles[n - 1]) : [0, 0];
      li.style.left = `${cols.slice(0, col).reduce((a, b) => a + b + colGap, 0) + x}px`;
      li.style.top = `${top + y}px`;
    };
    place();
    // the list changing size, and the page's design styles arriving after load or Design closing
    const sizes = new ResizeObserver(place);
    sizes.observe(ul);
    const design = new MutationObserver(place);
    design.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("load", place);
    return () => {
      sizes.disconnect();
      design.disconnect();
      window.removeEventListener("load", place);
    };
  }, [wide]);
  return { spot, wide };
}

/** how far Design moved a child's tile: the tile's own move (older saves) plus its photo's */
function movedBy(tile: HTMLElement): [number, number] {
  let x = 0, y = 0;
  for (const el of [tile, tile.querySelector<HTMLElement>(".wix-person-kid-photo")]) {
    const t = el ? getComputedStyle(el).translate : "none";
    if (!t || t === "none") continue;
    const [a, b] = t.split(" ").map((v) => parseFloat(v) || 0);
    x += a;
    y += b ?? 0;
  }
  return [x, y];
}

/** the ✎ on a child already on the page: their photo here, their name, or (if added by mistake) take them off */
export function KidTools({ path, child, name, hasPagePhoto, removable, follow, block, groups }: {
  path: string; child: string; name: string; hasPagePhoto: boolean; removable: boolean; follow?: string;
  /** the group (other parent) they are in now, and every group on the page, for "Move to" */
  block: string; groups: { key: string; label: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(name);
  const others = groups.filter((g) => g.key !== block);
  const [moveTo, setMoveTo] = useState(others[0]?.key ?? "new");
  const save = useSave();
  const busyRef = useRef(false);
  useEffect(() => { busyRef.current = save.busy; }, [save.busy]);
  const box = useRef<HTMLSpanElement>(null);
  const done = (ok: boolean) => { if (ok) setOpen(false); };
  const [choosing, setChoosing] = useState(false);
  const router = useRouter();
  // the photo chooser saves on its own (one click) and shows its own errors; then the page re-reads Snackbox
  const sendPhoto = async (fields: Fields) => {
    await send(path, "child-photo", { child, ...fields }, "change this photo");
    router.refresh();
  };

  // one menu at a time: a click anywhere else closes it
  useEffect(() => {
    if (!open) return;
    // (not while it is saving: its answer, or the reason it failed, shows in the menu)
    const away = (e: PointerEvent) => { if (!busyRef.current && !box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !busyRef.current) setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <span className="kid-tools" ref={box} data-follow={follow}>
      <button type="button" className="kid-tools-open" onClick={() => setOpen((v) => !v)} aria-expanded={open} title={`Change ${name}'s photo or name`}>
        {save.busy ? "…" : "✎"}
      </button>
      {choosing && (
        <FamilyPhotoPicker
          title={`Photo of ${name} on this page`}
          who={name}
          onPick={(p) => sendPhoto({ asset: p.a })}
          onFile={async (f) => {
            const p = await pickPicture(f);
            if (p.preview) URL.revokeObjectURL(p.preview);
            await sendPhoto({ file: p.blob });
          }}
          onClose={() => setChoosing(false)}
        />
      )}
      {open && (
        <span className="kid-tools-menu">
          <button type="button" onClick={() => { setOpen(false); setChoosing(true); }} disabled={save.busy}>Change photo</button>
          {hasPagePhoto && (
            <button type="button" disabled={save.busy} onClick={() => void save.run(() => send(path, "child-photo", { child, remove: "1" }, "remove this photo")).then(done)}>
              Use their own photo
            </button>
          )}
          <label>
            Full name
            <input value={text} maxLength={120} onChange={(e) => setText(e.target.value)} disabled={save.busy} />
          </label>
          <button
            type="button"
            className="kid-slot-save"
            disabled={save.busy || !text.trim() || text.trim() === name}
            onClick={() => void save.run(() => send(path, "child-name", { child, childName: text.trim() }, "rename this child")).then(done)}
          >
            Save name
          </button>
          <label>
            Move to
            <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} disabled={save.busy}>
              {others.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
              <option value="new">A new group (a different other parent)</option>
            </select>
          </label>
          <button type="button" disabled={save.busy} onClick={() => void save.run(() => send(path, "child-move", { child, block: moveTo }, "move this child")).then(done)}>
            Move {name.split(" ")[0]}
          </button>
          {removable && (
            <button
              type="button"
              className="kid-tools-remove"
              disabled={save.busy}
              onClick={() => {
                if (window.confirm(`Take ${name} off this page? Their page will be deleted too.`)) void save.run(() => send(path, "child-remove", { child }, "remove this child")).then(done);
              }}
            >
              Remove (added by mistake)
            </button>
          )}
          <Problem text={save.error} />
        </span>
      )}
      {!open && save.error && <span className="kid-tools-error"><Problem text={save.error} /></span>}
    </span>
  );
}

/** edit mode: a small "Change photo" button on the person's own main photo (top-left corner) -> the family photo chooser.
 *  It sits in a 0-high block placed just before the portrait, so it takes no room and the page lays out as before. */
export function PortraitTools({ path, name }: { path: string; name: string }) {
  const [choosing, setChoosing] = useState(false);
  const router = useRouter();
  const sendPhoto = async (fields: Fields) => {
    await send(path, "portrait", fields, "change the main photo");
    router.refresh();
  };
  return (
    <span className="portrait-tools">
      <button type="button" className="portrait-tools-open" data-follow="portrait" onClick={() => setChoosing(true)} title={`Change ${name}'s main photo`}>
        ✎ Change photo
      </button>
      {choosing && (
        <FamilyPhotoPicker
          title={`${name}'s main photo`}
          who={name}
          onPick={(p) => sendPhoto({ asset: p.a })}
          onFile={async (f) => {
            const p = await pickPicture(f);
            if (p.preview) URL.revokeObjectURL(p.preview);
            await sendPhoto({ file: p.blob });
          }}
          onClose={() => setChoosing(false)}
        />
      )}
    </span>
  );
}

/** the other parent's photo frame in the block's gutter: an empty slot to fill, or a small Change button on the photo */
export function PartnerSlot({ path, block, filled, follow, who }: { path: string; block: string; filled: boolean; follow?: string; who?: string }) {
  const save = useSave();
  const [choosing, setChoosing] = useState(false);
  const router = useRouter();
  const sendPhoto = async (fields: Fields) => {
    await send(path, "parent-photo", { block, ...fields }, "save this photo");
    router.refresh();
  };
  return (
    <>
      <button type="button" className={filled ? "partner-slot-change" : "partner-slot"} data-drop-parent={block} data-follow={filled ? follow : undefined} onClick={() => setChoosing(true)} disabled={save.busy} title="The other parent's photo">
        {save.busy ? "Saving…" : filled ? "Change" : "+ Their photo"}
      </button>
      {choosing && (
        <FamilyPhotoPicker
          title={who ? `Photo of ${who}` : "The other parent's photo"}
          who={who}
          onPick={(p) => sendPhoto({ asset: p.a })}
          onFile={async (f) => {
            const p = await pickPicture(f);
            if (p.preview) URL.revokeObjectURL(p.preview);
            await sendPhoto({ file: p.blob });
          }}
          onClose={() => setChoosing(false)}
        />
      )}
      {save.error && <span className="partner-slot-error"><Problem text={save.error} /></span>}
    </>
  );
}

/** the words of a block's other parent: "Mother: Tacia Bond / Marital Status: married" */
function ParentFields({ role, name, status, onRole, onName, onStatus, disabled }: {
  role: string; name: string; status: string; disabled: boolean;
  onRole: (v: string) => void; onName: (v: string) => void; onStatus: (v: string) => void;
}) {
  return (
    <span className="parent-slot-fields">
      <select value={role} onChange={(e) => onRole(e.target.value)} disabled={disabled} aria-label="They are the children's…">
        <option value="">They are the children&apos;s…</option>
        {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
      </select>
      <input value={name} placeholder="Other parent's full name" aria-label="Other parent's full name" maxLength={120} onChange={(e) => onName(e.target.value)} disabled={disabled} />
      <input value={status} placeholder="Marital status (married, divorced…)" aria-label="Marital status" maxLength={120} onChange={(e) => onStatus(e.target.value)} disabled={disabled} />
    </span>
  );
}

/** "✎ Other parent" under a block's note (or "+ Other parent" when the block has none) */
export function ParentEdit({ path, block, role, name, status, empty, canRemove, follow }: { path: string; block: string; role: string; name: string; status: string; empty: boolean; canRemove: boolean; follow?: string }) {
  const [open, setOpen] = useState(false);
  const [r, setR] = useState(role);
  const [n, setN] = useState(name);
  const [s, setS] = useState(status);
  const save = useSave();
  if (!open) {
    return (
      <button type="button" className="parent-slot-open" data-follow={empty ? undefined : follow} onClick={() => setOpen(true)}>
        {empty ? "+ Other parent's name" : "✎ Other parent"}
      </button>
    );
  }
  return (
    <span className="parent-slot-form" data-follow={empty ? undefined : follow}>
      <ParentFields role={r} name={n} status={s} onRole={setR} onName={setN} onStatus={setS} disabled={save.busy} />
      <span className="parent-slot-buttons">
        <button
          type="button"
          className="kid-slot-save"
          disabled={save.busy}
          onClick={() => void save.run(() => send(path, "parent", { block, role: r, name: n.trim(), status: s.trim() }, "save the other parent")).then((ok) => ok && setOpen(false))}
        >
          {save.busy ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={() => { setOpen(false); setR(role); setN(name); setS(status); }} disabled={save.busy}>Cancel</button>
        {canRemove && (
          <button type="button" className="kid-tools-remove" disabled={save.busy} onClick={() => void save.run(() => send(path, "block-remove", { block }, "remove this group"))}>
            Remove this group
          </button>
        )}
      </span>
      <Problem text={save.error} />
    </span>
  );
}

/** a photo held on a card until Save, picked in the family photo chooser: one of the family's photos (`asset`)
 *  or a picture from this computer/phone (`picked.blob`) */
function useHeldPhoto(title: () => string, who: () => string | undefined) {
  const file = usePicked();
  const [choosing, setChoosing] = useState(false);
  const [family, setFamily] = useState<{ asset: string; url: string }>();
  const shown: Picked | undefined = family ? { blob: new Blob(), name: "", preview: family.url } : file.picked;
  const el = choosing ? (
    <FamilyPhotoPicker
      title={title()}
      who={who()}
      savesNow={false}
      onPick={async (p) => {
        if (!p.a) return;
        file.clear();
        setFamily({ asset: p.a, url: p.u });
      }}
      onFile={async (f) => {
        setFamily(undefined);
        await file.take(f);
      }}
      onClose={() => setChoosing(false)}
    />
  ) : null;
  return {
    shown,
    /** what Save sends: the uploaded picture, or the family photo's id */
    blob: family ? undefined : file.picked?.blob,
    asset: family?.asset,
    getting: file.getting,
    error: file.error,
    open: () => setChoosing(true),
    el,
    clear: () => { file.clear(); setFamily(undefined); },
  };
}

/**
 * A new block: the other parent (photo, name, status) + the first child, saved together. On a page that has
 * children it waits as one dashed "+ Children with another parent" line; Cancel folds it away again.
 */
export function NewBlock({ path, starter, onCancel, follow }: { path: string; starter?: boolean; onCancel?: () => void; follow?: string }) {
  const [open, setOpen] = useState(Boolean(starter));
  const [role, setRole] = useState("");
  const [name, setName] = useState("");
  const [status, setStatus] = useState("");
  const [kid, setKid] = useState("");
  const parentPhoto = useHeldPhoto(() => (name.trim() ? `Photo of ${name.trim()}` : "The other parent's photo"), () => name.trim() || undefined);
  const kidPhoto = useHeldPhoto(() => (kid.trim() ? `Photo of ${kid.trim()}` : "The child's photo"), () => kid.trim() || undefined);
  const save = useSave();
  const hasSomething = Boolean(kid.trim() || name.trim() || role || parentPhoto.shown);
  const tooBig = (parentPhoto.blob?.size ?? 0) + (kidPhoto.blob?.size ?? 0) > MAX_RAW_BYTES;

  if (!open) {
    return (
      <button type="button" className="block-slot-open" data-follow={follow} onClick={() => setOpen(true)}>
        + Children with another parent
      </button>
    );
  }
  const cancel = () => {
    setOpen(false);
    setRole(""); setName(""); setStatus(""); setKid("");
    parentPhoto.clear();
    kidPhoto.clear();
    onCancel?.();
  };
  const submit = () =>
    void save
      .run(() =>
        send(path, "block-new", {
          role, name: name.trim(), status: status.trim(), parentPhoto: parentPhoto.blob, parentPhotoAsset: parentPhoto.asset,
          childName: kid.trim(), childPhoto: kid.trim() ? kidPhoto.blob : undefined, childPhotoAsset: kid.trim() ? kidPhoto.asset : undefined,
        }, "save the children"),
      )
      .then((ok) => {
        if (!ok) return;
        // the new group shows on the page; the card empties (and folds away, except on a page that had no children)
        setRole(""); setName(""); setStatus(""); setKid("");
        parentPhoto.clear();
        kidPhoto.clear();
        if (!starter) setOpen(false);
      });

  return (
    <div className="wix-person-group block-slot">
      <div className="wix-person-group-note block-slot-note">
        <ParentFields role={role} name={name} status={status} onRole={setRole} onName={setName} onStatus={setStatus} disabled={save.busy} />
      </div>
      <div className="wix-person-group-body">
        <button type="button" className="partner-slot partner-slot-picked" onClick={parentPhoto.open} disabled={save.busy} title="The other parent's photo: from the family's photos or your computer / phone">
          <Thumb picked={parentPhoto.shown} getting={parentPhoto.getting} label="+ Their photo" className="partner-slot-thumb" />
        </button>
        {parentPhoto.el}
        <ul className="wix-person-kids">
          <li className="kid-slot">
            <button type="button" className="kid-slot-photo" onClick={kidPhoto.open} disabled={save.busy} title="Pick the child's photo: from the family's photos or your computer / phone">
              <Thumb picked={kidPhoto.shown} getting={kidPhoto.getting} label="+ Child's photo" className="kid-slot-thumb" />
            </button>
            {kidPhoto.el}
            <input className="kid-slot-name" value={kid} placeholder="Child's full name" aria-label="Child's full name" maxLength={120} onChange={(e) => setKid(e.target.value)} disabled={save.busy} />
          </li>
        </ul>
      </div>
      <p className="block-slot-buttons">
        <button type="button" className="kid-slot-save" onClick={submit} disabled={!hasSomething || save.busy || parentPhoto.getting || kidPhoto.getting || tooBig}>
          {save.busy ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={cancel} disabled={save.busy}>Cancel</button>
        {tooBig && <span className="kid-slot-hint">These two photos are too big together: save with one, then add the other.</span>}
        {!tooBig && kidPhoto.shown && !kid.trim() && <span className="kid-slot-hint">Type the child&apos;s name to save their photo.</span>}
      </p>
      <Problem text={parentPhoto.error || kidPhoto.error || save.error} />
    </div>
  );
}

/**
 * A page with no children: the "+ Add children" button (bottom right, over "Add photos"). Pressing it turns the
 * page into the standard page right away and opens the first slot in the Children column; Cancel puts it back.
 */
export function ChildrenStart({ path, first }: { path: string; first: string }) {
  const [active, setActive] = useState(false);
  const [column, setColumn] = useState<Element | null>(null);

  // the page's own layout class: standard while the slot is open, solo again after Cancel
  useEffect(() => {
    document.querySelector(".wix-person-body")?.classList.toggle("wix-person-solo", !active);
  }, [active]);
  const start = () => {
    setColumn(document.querySelector(".wix-person-right"));
    setActive(true);
  };

  let form: ReactNode = null;
  if (active && column) {
    form = createPortal(
      <section className="wix-person-children kid-slot-start" aria-label="Children">
        <h2 className="wix-h2 wix-person-children-h">Children</h2>
        <NewBlock path={path} starter onCancel={() => setActive(false)} />
      </section>,
      column,
    );
  }
  return (
    <>
      {!active && (
        <button type="button" className="pd-ui children-add-launch" onClick={start} title={`Add ${first}'s children (and the other parent) to this page`}>
          <span aria-hidden>＋</span> <strong>Add children</strong>
        </button>
      )}
      {form}
    </>
  );
}

/**
 * The slot controls float where their piece is laid out, but the Design tool moves pieces only visually (a
 * `translate`). Each control names the piece it belongs to (`data-follow` = its data-pd key: the child's photo, the
 * other parent's note or photo, the last group) and takes over that piece's move, so it stays on it instead of being
 * left behind under some other moved piece. (The list never scrolls or clips in edit mode: it is laid out exactly
 * as visitors see it, and the floating controls sit above everything.)
 */
export function ChildrenFit() {
  useEffect(() => {
    const fit = () => {
      for (const el of document.querySelectorAll<HTMLElement>("[data-follow]")) {
        const piece = document.querySelector(`[data-pd="${CSS.escape(el.dataset.follow ?? "")}"]`);
        const moved = piece ? getComputedStyle(piece).translate : "none";
        el.style.translate = moved && moved !== "none" ? moved : "";
      }
    };
    let frame = 0;
    const sizes = new ResizeObserver(() => later());
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // (again each time: a group added or moved after the page loaded is a new element to watch)
        const list = document.querySelector(".wix-person-children");
        if (list) for (const child of Array.from(list.children)) sizes.observe(child);
        fit();
      });
    };
    later();
    // Design opening or closing, the page's design styles arriving after load, and groups added, moved or removed
    const design = new MutationObserver(later);
    design.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const groups = new MutationObserver(later);
    const listEl = document.querySelector(".wix-person-children");
    if (listEl) groups.observe(listEl, { childList: true, subtree: true });
    window.addEventListener("resize", later);
    window.addEventListener("load", later);
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      design.disconnect();
      groups.disconnect();
      window.removeEventListener("resize", later);
      window.removeEventListener("load", later);
    };
  }, []);
  return null;
}
