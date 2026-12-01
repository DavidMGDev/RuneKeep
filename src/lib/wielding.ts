/**
 * HANDS (owner, v0.50.8).
 *
 * A Two-Handed primary weapon leaves no hand for a secondary weapon, so the sheet will not equip the two together.
 * MULTIPLE WIELDING (a modifier any card can grant, a homebrew ancestry first) lifts that: with it, a Two-Handed
 * primary and a secondary are both equipped.
 */
export interface Hold { slot: 'primary' | 'secondary'; twoHanded: boolean }

/** Why `adding` cannot be equipped beside what is already equipped, or null when it can. */
export function wieldConflict(adding: Hold, equipped: Hold[], multiWield: boolean): string | null {
  if (multiWield) return null;
  if (adding.slot === 'secondary' && equipped.some((h) => h.slot === 'primary' && h.twoHanded)) {
    return 'A Two-Handed weapon is equipped, so there is no hand for a secondary weapon.';
  }
  if (adding.slot === 'primary' && adding.twoHanded && equipped.some((h) => h.slot === 'secondary')) {
    return 'A secondary weapon is equipped, so there is no hand free for a Two-Handed weapon.';
  }
  return null;
}
