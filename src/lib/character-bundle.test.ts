import { bundleFor, packNames, packNeedLine, packsToInstall } from './character-bundle';
import type { CharacterFile } from './character-file';
import type { Expansion, LibraryCard } from './library';
import { parseRkp, serializeRkp } from './rkp';
import { routeIncoming } from './rkp-route';

const ember: LibraryCard = { id: 'lc-ember', contentType: 'domain', title: 'Ember Bolt', text: 'Deal damage.', imageUri: null, domain: 'Pyre', level: 1 };

const pack = (id: string, over: Partial<Expansion> = {}): Expansion => ({
  id,
  name: id,
  author: 'Koy',
  description: '',
  version: 1,
  createdAt: '2026-12-01',
  cards: [],
  ...over,
});

const character = (over: Partial<CharacterFile> = {}): CharacterFile => ({
  schemaVersion: 1,
  id: 'c1',
  createdAt: '2026-01-01',
  name: 'Borin',
  portraitUri: null,
  className: 'guardian',
  subclassCardId: 'subclass-stalwart-1-foundation',
  ancestryCardId: 'ancestry-giant',
  communityCardId: 'community-wildborne',
  domainCardIds: ['valor-01-1', 'blade-01-1'],
  level: 1,
  ...over,
});

describe('bundleFor', () => {
  const library = [pack('pyre', { name: 'Pyre', cards: [ember] }), pack('ash', { name: 'Ash' }), pack('void', { official: true })];

  it('needs a pack that was only enabled at creation, even with nothing custom chosen', () => {
    const b = bundleFor(character({ enabledExpansionIds: ['ash'] }), library);
    expect(b.expansionsEnabled).toEqual(['ash']);
    expect(b.expansionsUsed).toEqual([]);
    expect(b.expansions.map((e) => e.id)).toEqual(['ash']);
  });

  it('counts a pack whose card the character holds, for a character made before the list existed', () => {
    const b = bundleFor(character({ libraryCards: [{ ...ember, id: 'copy-1' }] }), library);
    expect(b.expansionsUsed).toEqual(['pyre']);
    expect(b.expansionsEnabled).toEqual(['pyre']);
    expect(b.expansions[0].cards).toEqual([ember]);
  });

  it('lists an official pack by id but never copies it in', () => {
    const b = bundleFor(character({ enabledExpansionIds: ['void'] }), library);
    expect(b.expansionsEnabled).toEqual(['void']);
    expect(b.expansions).toEqual([]);
  });
});

describe('packsToInstall', () => {
  it('asks only for packs missing or newer, newest once per id', () => {
    const offered = [pack('a', { version: 1 }), pack('a', { version: 3 }), pack('b', { version: 2 }), pack('c', { version: 1 })];
    const installed = [pack('b', { version: 2 }), pack('c', { version: 0 })];
    expect(packsToInstall(offered, installed).map((e) => `${e.id}${e.version}`)).toEqual(['a3', 'c1']);
  });
});

describe('dialog text', () => {
  it('reads plainly for one pack and for several', () => {
    expect(packNames([{ name: 'A' }, { name: 'B' }, { name: 'C' }])).toBe('A, B and C');
    expect(packNeedLine('Borin', [{ name: 'Pyre' }])).toBe('Borin depends on Pyre, which is not in your library. Importing brings it in too; without it the character cannot be imported.');
    expect(packNeedLine('Borin', [{ name: 'A' }, { name: 'B' }])).toContain('A and B, which are not');
  });
});

describe('the character file carries its packs', () => {
  const file = character({ enabledExpansionIds: ['pyre'] });
  const bundle = bundleFor(file, [pack('pyre', { name: 'Pyre', cards: [ember] })]);
  const text = serializeRkp({ kind: 'character', payload: file, ...bundle });

  it('round-trips the packs and both lists', () => {
    const r = parseRkp(text);
    if (r.kind !== 'character') throw new Error('not a character');
    expect(r.expansions?.map((e) => [e.id, e.version, e.cards.length])).toEqual([['pyre', 1, 1]]);
    expect(r.expansionsEnabled).toEqual(['pyre']);
    expect(r.expansionsUsed).toEqual([]);
  });

  it('keeps the old shape, so an app that predates it still reads the character', () => {
    const env = JSON.parse(text);
    expect(env).toMatchObject({ format: 'rkp', rkpVersion: 1, kind: 'character' });
    expect(env.payload.name).toBe('Borin');
  });

  it('opens a file from before the change as a character with no packs', () => {
    const r = parseRkp(serializeRkp({ kind: 'character', payload: file }));
    expect(r).toEqual({ kind: 'character', payload: expect.objectContaining({ name: 'Borin' }) });
  });

  it('import asks for the missing pack, and not once it is installed', () => {
    const r = routeIncoming({ text, location: 'idle', existingCharacterIds: [] });
    expect(r).toMatchObject({ action: 'confirm-character', needs: [expect.objectContaining({ id: 'pyre' })] });
    const again = routeIncoming({ text, location: 'idle', existingCharacterIds: [], installed: bundle.expansions });
    expect(again).toMatchObject({ needs: [] });
  });
});
