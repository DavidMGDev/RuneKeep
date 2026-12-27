/**
 * A shared character carries the expansions it depends on (v0.50.15, owner, 27 Dec 2026).
 *
 * "It should include the entire expansion whenever you share a character ... this character depends
 * on this expansion. Do you want to import it? And you have to say yes or otherwise the character is
 * not able to be imported ... if the character has the expansions enabled during character creation,
 * that counts as being the expansion being needed. It doesn't matter if they don't choose a custom
 * class, custom domain, custom anything."
 *
 * So NEEDED is every pack that was enabled while the character was made (`enabledExpansionIds`, which
 * creation has recorded since v0.12.2), topped up with any pack whose content it actually uses, which
 * is the rule for a character made before that list existed. USED is kept apart because Runetable
 * reads the difference: a character that only had a pack switched on may sit at a table without it.
 *
 * Official packs ship inside every copy of RuneKeep, so they are listed by id and never copied in.
 * The file format is described in docs/character-file-format.md.
 */
import { expansionsNeededBy } from './expansion-membership';
import { type Expansion, type LibraryCard, mergeDecision } from './library';
import type { CharacterFile } from './character-file';

export interface CharacterBundle {
  /** Every homebrew pack the character needs, whole. */
  expansions: Expansion[];
  /** Every pack id the character needs: enabled when it was made, plus any it uses. */
  expansionsEnabled: string[];
  /** The pack ids the character really takes content from. */
  expansionsUsed: string[];
}

/** The same card, for a copy that was given a new id when it was added from ADD GEAR. */
const sameCard = (a: LibraryCard, b: LibraryCard) => a.contentType === b.contentType && a.title === b.title && (a.text ?? '') === (b.text ?? '');

/** What a shared character carries besides itself, worked out from the library on this device. */
export function bundleFor(file: CharacterFile, library: readonly Expansion[]): CharacterBundle {
  const held = file.libraryCards ?? [];
  const used = new Set(expansionsNeededBy(file));
  for (const exp of library) {
    if (exp.official) continue;
    const ids = new Set(exp.cards.map((c) => c.id));
    if (held.some((c) => ids.has(c.id) || exp.cards.some((e) => sameCard(e, c)))) used.add(exp.id);
  }
  const enabled = [...new Set([...(file.enabledExpansionIds ?? []), ...used])];
  return {
    expansions: library.filter((e) => !e.official && enabled.includes(e.id)),
    expansionsEnabled: enabled,
    expansionsUsed: [...used],
  };
}

/**
 * The packs an import still has to bring in: those not installed here, or installed at an older
 * version. One per id, the newest offered, so a batch of sheets from one table asks once.
 */
export function packsToInstall(offered: readonly Expansion[], installed: readonly Expansion[]): Expansion[] {
  const best = new Map<string, Expansion>();
  for (const e of offered) if (!best.has(e.id) || best.get(e.id)!.version < e.version) best.set(e.id, e);
  return [...best.values()].filter((e) => {
    const d = mergeDecision(installed.find((i) => i.id === e.id), e);
    return d === 'add' || d === 'update';
  });
}

/** The sentence an import dialog adds when packs have to come in with the character. */
export function packNeedLine(who: string, packs: readonly { name: string }[]): string {
  const one = packs.length === 1;
  return `${who} depends on ${packNames(packs)}, which ${one ? 'is' : 'are'} not in your library. Importing brings ${one ? 'it' : 'them'} in too; without ${one ? 'it' : 'them'} the character cannot be imported.`;
}

/** "Veil Pack" / "Veil Pack and Ash Rites" / "A, B and C", for a dialog. */
export function packNames(packs: readonly { name: string }[]): string {
  const n = packs.map((p) => p.name || 'an expansion');
  return n.length <= 1 ? (n[0] ?? '') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
}
