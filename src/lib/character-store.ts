/**
 * Character persistence — one JSON file per character (sharable by design, PRODUCT.md 6).
 * Native: documents/characters/*.json via expo-file-system. Web (the verify pipeline): a
 * browser store with the same surface (`lib/web-store`, IndexedDB), so every screen renders identically.
 * Export = share the JSON via the OS sheet; import = document picker -> parse -> save.
 */

import { Platform } from 'react-native';

import { type CharacterFile, parseCharacterFile, serializeCharacterFile } from './character-file';
import { bundleFor, packsToInstall } from './character-bundle';
import { embedCharacterImages, embedExpansionImages } from './image-embed';
import type { Expansion } from './library';
import { exportRkp, listExpansions, saveExpansion } from './library-store';
import { afterShare } from './pack-version';
import { parseRkp } from './rkp';
import { forgetNotes } from './table-notes-store';
import { webAnnounce, webGet, webSet } from './web-store';

const WEB_KEY = 'runekeep.characters';

// expo-file-system's File/Directory API is native-only — a top-level import breaks the web bundle
// (the verify pipeline renders blank). Lazy-require it behind the platform check instead.
type FS = typeof import('expo-file-system');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = (): FS => require('expo-file-system') as FS;

function charactersDir() {
  const { Directory, Paths } = fs();
  const dir = new Directory(Paths.document, 'characters');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

// --- web shim (verify pipeline + dev in browser) ---
/**
 * The parsed roster, held (v0.34.5).
 *
 * Every save on the web re-read the whole roster out of the store and re-parsed it, purely to put one
 * character back into it, and a roster carries every character's history. That parse ran on the JS
 * thread in the middle of whatever was animating. This module is the only writer of that key, so the
 * copy it already has is always the current one; the write still serializes, because something has
 * to.
 */
let cachedRaw: string | null = null;
let cachedRoster: CharacterFile[] = [];
function webList(): CharacterFile[] {
  const raw = webGet(WEB_KEY) ?? '[]';
  // Keyed on the STORED STRING, not on "we wrote last". Anything that replaces the roster behind
  // this module (hydration finishing, a test clearing the store) changes the string, so the cache
  // cannot go stale by construction.
  if (raw === cachedRaw) return cachedRoster;
  try {
    cachedRoster = JSON.parse(raw) as CharacterFile[];
  } catch {
    cachedRoster = [];
  }
  cachedRaw = raw;
  return cachedRoster;
}
function webWrite(all: CharacterFile[]) {
  const raw = JSON.stringify(all);
  cachedRaw = raw;
  cachedRoster = all;
  webSet(WEB_KEY, raw);
}

/**
 * Writes waiting to reach the disk (v0.27.4).
 *
 * expo-file-system's modern API has no asynchronous write, so persisting a character means
 * `JSON.stringify` plus a whole-file write, on the JS thread, with nothing else able to run. A
 * character carries its history, and history is up to 120 SNAPSHOTS of the whole character, so that
 * is commonly a few hundred kilobytes. It used to happen on every save: every tap on the HP track
 * (after its debounce), every card toggled, every item equipped.
 *
 * So: keep the newest version in memory, answer reads from there, and write once the writes stop.
 * Everything that reads goes through this module, so an unflushed character is never visible as
 * stale. `flushCharacters()` forces it out, and the app calls that when it goes to the background,
 * which is where a process gets killed.
 *
 * v0.33.1: THE BROWSER GOES THROUGH THE SAME QUEUE.
 *
 * The v0.27.4 note here said the browser paid none of this, which was wrong, and wrong in the
 * expensive direction: web took an early return that read the whole roster back out of storage,
 * parsed it, spliced this character in and re-serialized ALL of it, synchronously, on every single
 * save. A save happens on every token dropped and every die tapped, which is why placing a token in
 * a browser froze for about a second while the same gesture was instant in the app. Everything below
 * the queue is platform-specific; the queue is not.
 */
const pending = new Map<string, CharacterFile>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
const FLUSH_MS = 300;

function writeNow(file: CharacterFile): void {
  try {
    if (Platform.OS === 'web') webWrite([...webList().filter((c) => c.id !== file.id), file]);
    else new (fs().File)(charactersDir(), `${file.id}.json`).write(serializeCharacterFile(file));
  } catch {
    // Keep it queued rather than lose it: the next flush tries again.
    return;
  }
  if (pending.get(file.id) === file) pending.delete(file.id);
}

/** Write every queued character out now. Safe to call at any time; a no-op when nothing is queued. */
export function flushCharacters(): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  for (const file of [...pending.values()]) writeNow(file);
}

/**
 * The browser's version of "the app is going away" (v0.33.1).
 *
 * Native flushes on `AppState` leaving `active`, which is where a process gets killed. A browser tab
 * has its own moments and does not fire that: `pagehide` covers closing, navigating and the back /
 * forward cache, and `visibilitychange` covers switching tabs or apps on a phone, which is the one
 * that actually happens mid-session. Both are cheap and idempotent.
 *
 * Registered here rather than in a component because the queue lives here, and a save must survive
 * whatever is or is not mounted at the time.
 */
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  const flush = () => flushCharacters();
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
}

export async function listCharacters(): Promise<CharacterFile[]> {
  // Queued-but-unwritten characters must be listed as they ARE, on both platforms (v0.33.1).
  if (Platform.OS === 'web') {
    const stored = webList().map((c) => pending.get(c.id) ?? c);
    const seen = new Set(stored.map((c) => c.id));
    for (const [id, c] of pending) if (!seen.has(id)) stored.push(c);
    return stored.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  const { File } = fs();
  const files = charactersDir()
    .list()
    .filter((f): f is InstanceType<typeof File> => f instanceof File && f.name.endsWith('.json'));
  const out: CharacterFile[] = [];
  for (const f of files) {
    try {
      out.push(parseCharacterFile(f.textSync()));
    } catch {
      // A corrupt/foreign file never takes the roster down; it is simply not listed.
    }
  }
  // A character whose newest version has not reached the disk yet must not be listed as it was.
  const merged = out.map((c) => pending.get(c.id) ?? c);
  const known = new Set(merged.map((c) => c.id));
  for (const [id, c] of pending) if (!known.has(id)) merged.push(c);
  return merged.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveCharacter(file: CharacterFile): Promise<void> {
  pending.set(file.id, file);
  // Said now, not when the queue is written: a second screen open on this character would write over it (v0.50.2).
  if (Platform.OS === 'web') webAnnounce(WEB_KEY);
  if (!flushTimer) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      for (const queued of [...pending.values()]) writeNow(queued);
    }, FLUSH_MS);
  }
}

export async function getCharacter(id: string): Promise<CharacterFile | null> {
  const queued = pending.get(id);
  if (queued) return queued;
  if (Platform.OS === 'web') return webList().find((c) => c.id === id) ?? null;
  const f = new (fs().File)(charactersDir(), `${id}.json`);
  if (!f.exists) return null;
  try {
    return parseCharacterFile(f.textSync());
  } catch {
    return null;
  }
}

export async function deleteCharacter(id: string): Promise<void> {
  pending.delete(id); // a queued write must never resurrect a deleted character
  if (Platform.OS === 'web') {
    webWrite(webList().filter((c) => c.id !== id));
    forgetNotes(id);
    return;
  }
  const f = new (fs().File)(charactersDir(), `${id}.json`);
  if (f.exists) f.delete();
}

/**
 * Share the character as a `.rune` file through the OS share sheet (the export path, v0.10.0).
 *
 * v0.30.1: a browser downloads it instead, the same way card and expansion exports do. It returned
 * silently before, so Export did nothing and said nothing, and a browser player had no way to get a
 * character off the machine at all. Art is left as it is on web: the images are already stored in the
 * browser rather than behind a `file://` that means nothing elsewhere.
 */
export async function exportCharacter(file: CharacterFile): Promise<void> {
  // v0.22.0: history travels WITH the file (owner). A shared character carries its whole story, so
  // a friend importing it — or you restoring your own backup — gets the timeline too, not just the
  // final state. Characters are never shared over NFC (only cards are), so the ~60KB tag ceiling
  // that governs card sharing does not apply here.
  // v0.23.0: the portrait and every custom card image travel WITH the file. The picker only ever
  // gave us a `file://` into this app's cache, which means nothing on the recipient's phone, so a
  // shared character used to arrive with blank art and no indication anything was missing.
  // (A browser's images are already data, so embedding is a no-op there.)
  const withArt = Platform.OS === 'web' ? file : await embedCharacterImages(file);
  // v0.50.15 (owner): the packs it depends on travel whole, stamped the way sharing a pack stamps them.
  const bundle = bundleFor(file, await listExpansions());
  const stamped = bundle.expansions.map(afterShare);
  const packed = await Promise.all(stamped.map(embedExpansionImages));
  // exportRkp shares (phone browser), downloads (desktop browser) or opens the share sheet (app).
  await exportRkp({ kind: 'character', payload: withArt, ...bundle, expansions: packed }, file.name);
  // Recorded only after the file left, so a failed write does not claim a version.
  for (const e of stamped) await saveExpansion(e);
}

/** A picked character file and the packs it carried (v0.50.15; none for an older file). */
export interface PickedCharacter { file: CharacterFile; expansions: Expansion[] }

/** Read a character from text — accepts both the new `.rkp` envelope and a legacy bare CharacterFile JSON. */
export function readCharacterText(text: string): CharacterFile {
  return readPickedText(text).file;
}

function readPickedText(text: string): PickedCharacter {
  try {
    const content = parseRkp(text);
    if (content.kind === 'character') return { file: content.payload, expansions: content.expansions ?? [] };
    throw new Error(`That file is a ${content.kind}, not a character.`);
  } catch (e) {
    // Not an rkp envelope — fall back to the legacy `.runekeep.json` (bare CharacterFile) format.
    if (e instanceof Error && /not a character/i.test(e.message)) throw e;
    return { file: parseCharacterFile(text), expansions: [] };
  }
}

/**
 * Pick a `.rune` (or the older `.rkp`/`.json`), validate it, save it into the roster. Returns the
 * imported character, or null if the picker was cancelled.
 *
 * v0.30.1: this WORKS in a browser. It used to open the picker, take the file, and return null the
 * moment it saw web, which is the worst shape a failure can have: the roster simply carried on as if
 * nothing had been chosen, and there was nothing to report because nothing had gone wrong. A browser
 * hands the picked file back as a `File` object rather than a path, which is all the difference
 * amounted to.
 */
export async function importCharacter(allowPacks: (packs: Expansion[], name: string) => Promise<boolean>): Promise<CharacterFile | null> {
  const picked = await pickCharacterFiles(false);
  if (!picked?.length) return null;
  const { file, expansions } = picked[0];
  // v0.50.15 (owner): the packs it depends on come in with it, or the character does not come in at all.
  const needs = packsToInstall(expansions, await listExpansions());
  if (needs.length && !(await allowPacks(needs, file.name))) return null;
  for (const e of needs) await saveExpansion(e);
  await saveCharacter(file);
  return file;
}

/**
 * Pick one or several character files and PARSE them, without saving anything (v0.35).
 *
 * Saving is the caller's job now, because what a file means depends on what is already here: an id
 * that collides is either an update or a copy, and only the person importing knows which. See
 * `lib/import-characters` for that decision.
 *
 * A file that cannot be read is skipped rather than failing the whole batch: one damaged sheet in a
 * selection of five should not cost the other four. The caller is told how many arrived.
 */
export async function pickCharacterFiles(multiple = true): Promise<PickedCharacter[] | null> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const DocumentPicker = require('expo-document-picker') as typeof import('expo-document-picker');
  // accept any file (.rune has no registered MIME) and validate by content
  const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple });
  if (res.canceled || !res.assets.length) return null;
  const out: PickedCharacter[] = [];
  let firstError: unknown = null;
  for (const a of res.assets) {
    const asset = a as { uri: string; file?: { text: () => Promise<string> } };
    try {
      // `fetch` covers the blob: URL a browser gives when the asset carries no File handle.
      const text = Platform.OS === 'web' ? (asset.file ? await asset.file.text() : await (await fetch(asset.uri)).text()) : new (fs().File)(asset.uri).textSync();
      out.push(readPickedText(text));
    } catch (e) {
      firstError ??= e;
    }
  }
  // Nothing readable at all IS a failure, and the caller has an error dialog for it.
  if (!out.length && firstError) throw firstError;
  return out;
}
