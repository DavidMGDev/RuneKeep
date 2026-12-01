import { wieldConflict } from './wielding';

const TWO = { slot: 'primary' as const, twoHanded: true };
const ONE = { slot: 'primary' as const, twoHanded: false };
const SEC = { slot: 'secondary' as const, twoHanded: false };

it('keeps a secondary weapon out of a Two-Handed grip, both ways round', () => {
  expect(wieldConflict(SEC, [TWO], false)).toMatch(/Two-Handed/);
  expect(wieldConflict(TWO, [SEC], false)).toMatch(/secondary/);
});

it('lets a One-Handed primary and a secondary go together', () => {
  expect(wieldConflict(SEC, [ONE], false)).toBeNull();
  expect(wieldConflict(ONE, [SEC], false)).toBeNull();
});

it('lets Multiple wielding hold a Two-Handed primary and a secondary at once', () => {
  expect(wieldConflict(SEC, [TWO], true)).toBeNull();
  expect(wieldConflict(TWO, [SEC], true)).toBeNull();
});
