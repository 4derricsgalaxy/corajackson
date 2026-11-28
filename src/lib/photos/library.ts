import { failText, plainError, timeoutSignal } from "@/lib/net";

/** every family picture the site knows (edit mode): t = title, p = people tagged in it, u = url, a = Snackbox asset id;
 *  and every page of the site (for the Design tool's "Copy design to other pages") */
export type LibraryPicture = { t: string; p: string[]; u: string; s?: string; w?: number | null; h?: number | null; a?: string };
export type Library = { pictures: LibraryPicture[]; pages: { path: string; title: string; group: string }[] };

let libraryCache: Promise<Library> | null = null;

/** loaded once per page visit (the Design tool and the photo chooser share it) */
export const loadLibrary = () =>
  (libraryCache ??= fetch("/api/design/library", { signal: timeoutSignal(45_000) })
    .then(async (r) => {
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? failText(r.status, "load the family pictures"));
      return (await r.json()) as Library;
    })
    .catch((err) => {
      // asked again next time (a single network hiccup used to break the picture list until the page was reloaded)
      libraryCache = null;
      throw new Error(plainError(err, "load the family pictures"));
    }));
