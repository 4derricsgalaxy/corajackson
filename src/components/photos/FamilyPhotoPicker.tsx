"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { PHOTO_ACCEPT } from "@/lib/photos/prepare";
import { loadLibrary, type Library, type LibraryPicture } from "@/lib/photos/library";

/**
 * Edit mode: the one place to choose a photo for a spot on a person's page (a child's tile, the other parent's
 * photo). Big pictures, the person's own photos first, and ONE click on a picture saves it - no second step.
 * "From my computer" is still there for a new picture.
 */

const SIZES = [
  { key: "s", label: "Small", px: 140 },
  { key: "m", label: "Medium", px: 210 },
  { key: "l", label: "Large", px: 300 },
] as const;
type SizeKey = (typeof SIZES)[number]["key"];
const SIZE_STORE = "cj-photo-size";
const PAGE = 120;

/** the picture size the editor chose last (kept in this browser) */
export function useThumbSize() {
  // (only ever shown after a click, in the browser, so the saved size can be read straight away)
  const [size, setSize] = useState<SizeKey>(() => {
    try {
      const saved = typeof window === "undefined" ? null : window.localStorage.getItem(SIZE_STORE);
      return saved === "s" || saved === "m" || saved === "l" ? saved : "m";
    } catch {
      return "m";
    }
  });
  const choose = (k: SizeKey) => {
    setSize(k);
    try { window.localStorage.setItem(SIZE_STORE, k); } catch { /* private window: just not remembered */ }
  };
  return { size, px: SIZES.find((s) => s.key === size)!.px, choose };
}

export function SizeButtons({ size, choose }: { size: SizeKey; choose: (k: SizeKey) => void }) {
  return (
    <span className="fp-sizes" role="group" aria-label="Picture size">
      {SIZES.map((s) => (
        <button key={s.key} type="button" aria-pressed={size === s.key} onClick={() => choose(s.key)}>{s.label}</button>
      ))}
    </span>
  );
}

/** is this picture tagged with the person ("Caleb Paul", or "Caleb Paul (Cal)" when they have a nickname)? */
const tagged = (p: LibraryPicture, who: string) => p.p.some((n) => n === who || n.startsWith(`${who} (`));
const firstWord = (s: string) => s.split(/\s+/)[0] ?? s;

export function FamilyPhotoPicker({ title, who, onPick, onFile, onFiles, onClose, savesNow = true, many = false, skip }: {
  title: string;
  /** several photos, one click each (Memories): the chooser stays open and each picked photo is marked "Added" */
  many?: boolean;
  /** Snackbox asset ids not offered (already in this person's Memories) */
  skip?: string[];
  /** with `many`: the pictures chosen from the computer or phone (several at once); the chooser closes */
  onFiles?: (files: File[]) => void;
  /** false: the choice is only held (the slot saves it later with its Save button) - the words say "pick", not "save" */
  savesNow?: boolean;
  /** the person whose photos come first (their full name as on their page) */
  who?: string;
  /** saves the chosen family photo; throws with the reason in plain words (with `many`: may answer the badge text) */
  onPick: (picture: LibraryPicture) => Promise<void | string>;
  /** saves a picture from the computer or phone */
  onFile?: (file: File) => Promise<void>;
  onClose: () => void;
}) {
  const [lib, setLib] = useState<Library | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [saving, setSaving] = useState<string | null>(null);
  // with `many`: url -> "Added" (or "Already in Memories")
  const [added, setAdded] = useState<Record<string, string>>({});
  const { size, px, choose } = useThumbSize();
  const busy = saving !== null;

  useEffect(() => {
    loadLibrary().then(setLib, (e: Error) => setErr(e.message));
  }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [busy, onClose]);

  // only pictures that can be put on a page (a known Snackbox asset), each once
  const pictures = useMemo(() => (lib?.pictures ?? []).filter((p) => p.a && !skip?.includes(p.a)), [lib, skip]);
  const skipped = useMemo(() => (skip?.length ? (lib?.pictures ?? []).filter((p) => p.a && skip.includes(p.a)).length : 0), [lib, skip]);
  const theirs = useMemo(() => (who ? pictures.filter((p) => tagged(p, who)) : []), [pictures, who]);
  const found = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return null;
    return pictures.filter((p) => words.every((w) => `${p.t} ${p.p.join(" ")}`.toLowerCase().includes(w)));
  }, [pictures, q]);
  const rest = useMemo(() => pictures.filter((p) => !theirs.includes(p)), [pictures, theirs]);

  const pick = async (p: LibraryPicture) => {
    if (busy || added[p.u]) return;
    setSaving(p.u);
    setErr("");
    try {
      const said = await onPick(p);
      if (many) {
        setAdded((a) => ({ ...a, [p.u]: said || "Added" }));
        setSaving(null);
        return;
      }
      onClose();
    } catch (e) {
      setErr((e as Error).message || "Couldn't save this photo.");
      setSaving(null);
    }
  };
  const file = async (f?: File) => {
    if (!f || busy || !onFile) return;
    setSaving("file");
    setErr("");
    try {
      await onFile(f);
      onClose();
    } catch (e) {
      setErr((e as Error).message || "Couldn't use this picture.");
      setSaving(null);
    }
  };

  const grid = (list: LibraryPicture[]) => (
    <div className="fp-grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(${px}px, ${px >= 300 ? 90 : 40}vw), 1fr))` }}>
      {list.map((p) => (
        <button
          key={p.u}
          type="button"
          className="fp-thumb"
          disabled={busy || Boolean(added[p.u])}
          aria-busy={saving === p.u}
          title={p.p.length ? `${p.t}\nTagged: ${p.p.join(", ")}` : p.t}
          onClick={() => void pick(p)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- CMS thumbnail */}
          <img src={p.u} srcSet={p.s} sizes={`${px * 2}px`} alt="" loading="lazy" style={{ height: `min(${Math.round(px * 1.15)}px, ${px >= 300 ? 100 : 46}vw)` }} />
          <span className="fp-thumb-title">{p.t}</span>
          {saving === p.u && <span className="fp-thumb-saving">{many ? "Adding…" : savesNow ? "Saving…" : "Picked"}</span>}
          {added[p.u] && <span className="fp-thumb-saving fp-thumb-added">✓ {added[p.u]}</span>}
        </button>
      ))}
    </div>
  );
  const more = (total: number) =>
    total > shown && (
      <button type="button" className="fp-more" onClick={() => setShown((n) => n + PAGE)}>
        Show more ({total - shown} more)
      </button>
    );

  // (only ever opened by a click, so always in the browser; this just keeps a server render from failing)
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fp-modal" role="dialog" aria-modal aria-label={title} onPointerDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="fp-dialog">
        <div className="fp-head">
          <strong>{title}</strong>
          <SizeButtons size={size} choose={choose} />
          {many && <button type="button" className="fp-done" onClick={onClose} disabled={busy}>Done</button>}
          <button type="button" className="fp-close" onClick={onClose} disabled={busy} aria-label="Close">✕</button>
        </div>
        <div className="fp-tools">
          <input className="fp-search" type="search" placeholder="Search every family photo by name or title…" value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} />
          <label className="fp-file">
            {onFiles ? (
              <input type="file" accept={PHOTO_ACCEPT} multiple hidden disabled={busy} onChange={(e) => { const fs = Array.from(e.target.files ?? []); e.target.value = ""; if (fs.length) { onFiles(fs); onClose(); } }} />
            ) : (
              <input type="file" accept={PHOTO_ACCEPT} hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void file(f); }} />
            )}
            {saving === "file" ? (savesNow ? "Saving…" : "Getting it ready…") : "From my computer / phone"}
          </label>
        </div>
        <p className="fp-hint">
          {many ? (
            <>Click each photo you want — it&apos;s added right away. Press Done when you&apos;re finished.{skipped > 0 && <> ({skipped} photo{skipped > 1 ? "s are" : " is"} already in Memories and not shown.)</>}</>
          ) : savesNow ? (
            <>Click a photo to use it — it&apos;s saved right away.</>
          ) : (
            <>Click a photo to pick it, then press Save on the card.</>
          )}
        </p>
        {err && <p className="fp-err">{err}</p>}
        <div className="fp-body">
          {!lib && !err && <p className="fp-hint">Loading the family photos…</p>}
          {lib && found && (
            <>
              <h3>{found.length ? `${found.length} found` : "Nothing found — try part of a name"}</h3>
              {grid(found.slice(0, shown))}
              {more(found.length)}
            </>
          )}
          {lib && !found && (
            <>
              {who && (!many || theirs.length > 0) && (
                <>
                  <h3>Photos of {firstWord(who)} ({theirs.length})</h3>
                  {theirs.length ? grid(theirs) : <p className="fp-hint">No photos are tagged with {firstWord(who)} yet — search below or use one from your computer.</p>}
                  <h3>All other family photos</h3>
                </>
              )}
              {grid(rest.slice(0, shown))}
              {more(rest.length)}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
