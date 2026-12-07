import type { Character } from '@/features/character-sheet/character';
import { advancedFunctions, advancedStates } from './card-advances';
import { clampCounter, stateOf } from './card-functions';
import type { CharacterFile } from './character-file';
import type { ClassDowntimeMove } from './custom-class';
import { customClassCard, customClassFeatures } from './played-class';
import { applyRestMoves, type RestMove, type RestSelection } from './rest';

function counterMoves(file: CharacterFile) {
  const features = customClassFeatures(file);
  return (customClassCard(file)?.classSpec?.downtimeMoves ?? []).flatMap((move) => {
    const card = features.find((feature) => feature.id === move.cardId);
    if (!card) return [];
    const counter = advancedFunctions(card, file.cardAdvances).find((fn) => fn.id === move.functionId && fn.kind === 'counter');
    if (!counter || counter.locked) return [];
    return [{ move, card, counter }];
  });
}

const moveId = (id: string, kind: 'short' | 'long') => `class-rest:${kind}:${id}`;

function amountLabel(move: ClassDowntimeMove) {
  if (move.variable === 'fixed') return String(Math.max(0, move.plus));
  const variable = move.variable === 'counter' ? 'current counter value' : move.variable;
  const factor = move.multiply === 1 ? '' : `${move.multiply} \u00d7 `;
  const divisor = move.divide === 1 ? '' : ` \u00f7 ${move.divide} (round up)`;
  const flat = move.plus ? ` ${move.plus > 0 ? '+' : '\u2212'} ${Math.abs(move.plus)}` : '';
  return factor + variable + divisor + flat;
}

export function classRestMoves(file: CharacterFile): RestMove[] {
  return counterMoves(file).flatMap(({ move, counter }) => (['short', 'long'] as const)
    .filter((kind) => move.kind === 'both' || move.kind === kind)
    .map((kind) => ({
      id: moveId(move.id, kind), kind, title: move.title, effect: 'project', dice: false, all: false,
      blurb: `${move.direction === 'increase' ? 'Increase' : 'Decrease'} ${counter.title} by ${amountLabel(move)}.`,
    })));
}

export function applyClassRest(file: CharacterFile, character: Character, tier: number, selections: RestSelection[]) {
  const options = counterMoves(file);
  let cardFunctions = file.cardFunctions;
  const result = applyRestMoves(character, tier, selections, (current, id) => {
    const selected = options.find(({ move }) => (move.kind !== 'long' && id === moveId(move.id, 'short')) || (move.kind !== 'short' && id === moveId(move.id, 'long')));
    if (!selected) return;
    const { move, card, counter } = selected;
    const states = cardFunctions?.[card.id];
    const previous = stateOf(counter, advancedStates(card, states, file.cardAdvances)?.[counter.id]).n ?? 0;
    const variable = move.variable;
    const base = variable === 'fixed' ? 0
      : variable === 'counter' ? previous
      : variable === 'tier' ? tier
      : variable === 'level' ? current.level
      : variable === 'proficiency' ? current.proficiency
      : variable === 'spellcast' ? (current.spellcastTrait ? current.traits[current.spellcastTrait] ?? 0 : 0)
      : current.traits[variable] ?? 0;
    const delta = Math.max(0, Math.ceil(base * move.multiply / move.divide) + move.plus);
    const n = clampCounter(counter, previous + (move.direction === 'increase' ? delta : -delta));
    const amount = n - previous;
    if (amount) {
      const advancesApplied = file.cardAdvances?.filter((take) => take.key.startsWith(`${card.id}|`)).length ?? 0;
      cardFunctions = { ...cardFunctions, [card.id]: { ...states, [counter.id]: { n, advancesApplied } } };
    }
    return { moveId: id, title: move.title, amount, note: `${counter.title} ${previous} \u2192 ${n}` };
  });
  return { ...result, cardFunctions };
}
