import * as Linking from 'expo-linking';
import { type Href, usePathname, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { PopupDialog } from '@/components/popup-dialog';
import { showToast } from '@/components/toast';
import { listCharacters, saveCharacter } from '@/lib/character-store';
import { isFilePayload, subscribeIncomingUrl, takeIncomingUrl } from '@/lib/incoming-url';
import { listExpansions, saveExpansion } from '@/lib/library-store';
import { packNeedLine } from '@/lib/character-bundle';
import { parseRkp } from '@/lib/rkp';
import { type AppLocation, type RouteOutcome, routeIncoming } from '@/lib/rkp-route';

/**
 * The largest thing that could plausibly be a character (v0.33.0, raised v0.36.3).
 *
 * The point of the cap is that a photo or a video never gets decoded as UTF-8 just to discover it is
 * not a character. Two megabytes was set when a character was a portrait and some text; the owner's
 * own hero with several card images is about three, so the guard was refusing real characters. Twelve
 * still rules out anything a camera produces, and a character large enough to hit it would have to
 * carry fifty pictures.
 *
 * The read is asynchronous and the copy is a file on disk, so the cost of the larger ceiling is disk,
 * not a frozen JS thread.
 */
const MAX_INCOMING_BYTES = 12_000_000;

/**
 * Read whatever the OS handed us (v0.36.1, owner: "the file couldn't be read from where it was shared").
 *
 * A `content://` URI is COPIED through the ContentResolver first, and the copy is what gets read.
 * That looks like a detour and is not, because the modern `File` API cannot open most of them.
 *
 * MEASURED, in expo-file-system 19.0.23: every content URI goes through `SAFDocumentFile`, whose
 * document lookup is
 *
 *     if (uri.pathSegments[0] == "document") DocumentFile.fromSingleUri(...)
 *     else                                   DocumentFile.fromTreeUri(...)
 *
 * A share from a FileProvider is neither. Quick Share, CX File Explorer and most file managers hand
 * over something like `content://<authority>/external_files/Download/hero.rune`, whose first segment
 * is `external_files`, so it takes the tree branch, and `fromTreeUri` throws `IllegalArgumentException`
 * on a URI that is not a tree. That throw comes from `exists()`, which BOTH `File.size` and
 * `File.text()` call before they do anything, so the read never even reaches the input stream that
 * would have worked. It is not a permission problem and it is not the URI being opaque.
 *
 * The legacy module's `copyAsync` has a plain `scheme == "content"` branch that calls
 * `contentResolver.openInputStream` with no DocumentFile anywhere near it, which is exactly the one
 * operation that is correct for every provider. (Its `readAsStringAsync` is NOT usable: that one is
 * gated on `isSAFUri` and throws "Unsupported scheme" here. The distinction is the whole fix.)
 */
async function readIncoming(uri: string): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { File, Paths } = require('expo-file-system') as typeof import('expo-file-system');
  const readFile = async (f: InstanceType<typeof File>) => {
    // v0.33.0: check the size first, and read ASYNCHRONOUSLY. `textSync` blocks the JS thread for as
    // long as the read takes, which for anything that is not a character file is time spent freezing
    // the app to produce an error message.
    // Says what to do about it, not just that it happened: a file this big is not going to become
    // a character however it arrives, and Import is the surface that can tell you why.
    if ((f.size ?? 0) > MAX_INCOMING_BYTES) throw new Error('it is larger than any character should be, so try Import in the Card Library');
    return f.text();
  };
  if (!uri.toLowerCase().startsWith('content://')) return readFile(new File(uri));

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const legacy = require('expo-file-system/legacy') as typeof import('expo-file-system/legacy');
  const copy = new File(Paths.cache, `incoming-${Date.now().toString(36)}.rune`);
  await legacy.copyAsync({ from: uri, to: copy.uri });
  try {
    return await readFile(copy);
  } finally {
    try { copy.delete(); } catch { /* a temp file in the cache; the OS clears it either way */ }
  }
}

interface Incoming {
  /** The raw file text, kept so the confirm branch re-parses exactly what was decided on. */
  text: string;
  outcome: RouteOutcome;
}

/**
 * Incoming `.rkp` gate (v0.22.0).
 *
 * With the Android intent filter registered, a `.rkp` tapped in WhatsApp, a file manager, Gmail or a
 * download notification opens RuneKeep. A file can therefore land at ANY moment, including while the
 * player is mid-session on a character sheet — so this never imports on arrival. It parks the
 * payload, asks, and defers entirely when acting now could disturb work in progress.
 *
 * The decision is pure and lives in `lib/rkp-route`; this component only performs what it returns.
 */
export function IncomingFileGate() {
  const linked = Linking.useURL();
  const pathname = usePathname();
  const router = useRouter();
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  /** A deferred file, waiting for the user to reach somewhere safe. */
  const [parked, setParked] = useState<string | null>(null);
  /** `useURL` re-emits the initial url on remount; handle each one once. */
  const seen = useRef<Set<string>>(new Set());

  /**
   * Two sources, because a share can arrive either way and neither covers both cases:
   *  - `+native-intent` catches it before React mounts, which is every cold launch from a share.
   *  - `Linking.useURL` catches it while the app is already running.
   * `seen` makes the overlap harmless.
   */
  const [captured, setCaptured] = useState<string | null>(() => takeIncomingUrl());
  useEffect(() => subscribeIncomingUrl(setCaptured), []);

  /** Where the user is, from the route. Deferral exists to protect these two. */
  const location: AppLocation = pathname?.startsWith('/sheet') ? 'sheet' : pathname?.startsWith('/create') ? 'creating' : 'idle';

  const decide = useCallback(async (text: string, at: AppLocation) => {
    const ids = (await listCharacters()).map((c) => c.id);
    const outcome = routeIncoming({ text, location: at, existingCharacterIds: ids, installed: await listExpansions() });
    setParked(outcome.action === 'defer' ? text : null);
    setIncoming({ text, outcome });
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    /**
     * A LAUNCH INTENT is trusted; a link that merely arrives is filtered (v0.36.1, owner).
     *
     * `captured` came through `+native-intent`, which only ever runs for a URL Android launched the
     * app with, and the intent filter already decided which files reach us. `linked` is anything the
     * running app sees, which includes the system image picker handing back a photo, so that one
     * still goes through `isFilePayload`.
     *
     * Filtering both the same way is what made a Quick Share do nothing at all: the media guard
     * exists to reject a picker result and has no business judging a file the user explicitly chose
     * to open with RuneKeep.
     */
    const url = [captured, linked].find((u, i) => !!u && !seen.current.has(u) && (i === 0 || isFilePayload(u)));
    if (!url) return;
    seen.current.add(url);
    void (async () => {
      try {
        await decide(await readIncoming(url), location);
      } catch (e) {
        // v0.36.1: SAY what went wrong. A single generic sentence for every possible cause is what
        // made the last report impossible to act on without the device.
        const why = e instanceof Error && e.message ? ` (${e.message})` : '';
        setIncoming({
          text: '',
          outcome: { action: 'reject', message: `That file couldn't be read from where it was shared${why}. Save it to your device first, then use Import in the Card Library.` },
        });
      }
    })();
  }, [captured, linked, location, decide]);

  /** A parked file becomes actionable the moment the user reaches somewhere safe. */
  useEffect(() => {
    if (!parked || location !== 'idle' || incoming) return;
    void decide(parked, 'idle');
  }, [parked, location, incoming, decide]);

  if (!incoming) return null;
  const { text, outcome } = incoming;
  const close = () => setIncoming(null);

  switch (outcome.action) {
    case 'reject':
      return <PopupDialog title="Couldn't open that file" body={outcome.message} confirmLabel="OK" cancelLabel="Close" onConfirm={close} onCancel={close} />;

    case 'explain-card':
      return <PopupDialog title="That's a single card" body={outcome.message} confirmLabel="Got it" cancelLabel="Close" onConfirm={close} onCancel={close} />;

    case 'defer':
      return (
        <PopupDialog
          title="Import when you're free"
          body={outcome.reason}
          confirmLabel="Keep it for later"
          cancelLabel="Discard file"
          onConfirm={close}
          onCancel={() => { setParked(null); close(); }}
        />
      );

    case 'confirm-character':
      return (
        <PopupDialog
          title={outcome.replaces ? 'Replace this character?' : 'Import this character?'}
          body={
            (outcome.replaces
              ? `${outcome.name} is already on your roster. Importing this file replaces that copy, and anything you have done to it since is lost.`
              : `${outcome.name} will be added to your roster.`) + (outcome.needs.length ? ` ${packNeedLine(outcome.name, outcome.needs)}` : '')
          }
          confirmLabel={outcome.replaces ? 'Replace' : outcome.needs.length ? 'Import both' : 'Import'}
          destructive={!!outcome.replaces}
          onConfirm={() => {
            void (async () => {
              try {
                const parsed = parseRkp(text);
                if (parsed.kind === 'character') {
                  // The packs first: a character saved without them would point at cards that are not here.
                  for (const e of outcome.needs) await saveExpansion(e);
                  await saveCharacter(parsed.payload);
                  showToast(`${outcome.name} added to your roster`, 'success');
                  router.push('/characters' as Href);
                }
              } catch {
                showToast('That file could not be imported.', 'error');
              }
              close();
            })();
          }}
          onCancel={close}
        />
      );

    default:
      return (
        <PopupDialog
          title="Install this expansion?"
          body={`${outcome.name} will be added to your Card Library. You choose which characters can draw from it when you create them.`}
          confirmLabel="Install"
          onConfirm={() => {
            void (async () => {
              try {
                const parsed = parseRkp(text);
                if (parsed.kind === 'expansion') {
                  await saveExpansion(parsed.payload);
                  showToast(`${outcome.name} installed`, 'success');
                }
              } catch {
                showToast('That expansion could not be installed.', 'error');
              }
              close();
            })();
          }}
          onCancel={close}
        />
      );
  }
}
