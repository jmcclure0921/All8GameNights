// Equipment as counted units: a Start claims one unit of everything its challenge needs or
// nothing; units are held from the first start until the final result, and released on the
// result, a reset, an undone start, or by the host.
import { addLog, invalidAction, nameOf, notAllowed } from './state.ts';
import type { ChallengesState, Ctx } from './types.ts';
import type { Roster } from '../types.ts';

/** Claims one unit of each item the holder's challenge needs and does not hold yet. */
export function claim(state: ChallengesState, holder: string, roster: Roster): ChallengesState {
  const challenge = state.challenges[holder];
  const equipment = { ...state.equipment };
  for (const key of challenge.equipment) {
    const unit = equipment[key];
    if (!unit) notAllowed('Its equipment is not on hand.');
    if (unit.holds.includes(holder)) continue;
    if (unit.holds.length >= unit.count) {
      const who = unit.holds.map((id) => nameOf(roster, id)).join(' and ');
      notAllowed(
        who ? `The ${unit.name} is in use by ${who}.` : `The ${unit.name} is unavailable.`,
      );
    }
    equipment[key] = { ...unit, holds: [...unit.holds, holder] };
  }
  return { ...state, equipment };
}

/** Claims what is free without refusing; used when an undo puts a challenge back to holding. */
export function claimWhatIsFree(state: ChallengesState, holder: string): ChallengesState {
  const challenge = state.challenges[holder];
  const equipment = { ...state.equipment };
  for (const key of challenge.equipment) {
    const unit = equipment[key];
    if (!unit || unit.holds.includes(holder) || unit.holds.length >= unit.count) continue;
    equipment[key] = { ...unit, holds: [...unit.holds, holder] };
  }
  return { ...state, equipment };
}

/** Releases every unit this holder has. */
export function release(state: ChallengesState, holder: string): ChallengesState {
  let changed = false;
  const equipment = { ...state.equipment };
  for (const [key, unit] of Object.entries(equipment)) {
    if (!unit.holds.includes(holder)) continue;
    changed = true;
    equipment[key] = { ...unit, holds: unit.holds.filter((id) => id !== holder) };
  }
  return changed ? { ...state, equipment } : state;
}

/** Host: how many of an item are on hand; zero makes it unavailable. Held units stay held. */
export function setEquipment(state: ChallengesState, payload: unknown, ctx: Ctx): ChallengesState {
  const { key, count } = (payload ?? {}) as { key?: unknown; count?: unknown };
  if (typeof key !== 'string' || !state.equipment[key]) {
    invalidAction('That equipment is not part of this event.');
  }
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 0 || count > 9) {
    invalidAction('A count is a whole number from 0 to 9.');
  }
  const unit = state.equipment[key];
  const next = { ...state, equipment: { ...state.equipment, [key]: { ...unit, count } } };
  return addLog(next, ctx, {
    type: 'host',
    holder: null,
    what: count === 0 ? 'equipmentOff' : 'equipmentCount',
    detail: count === 0 ? unit.name : `${unit.name}: ${count}`,
  });
}

/** Host: frees one holder's unit by hand; the challenge keeps its phase and claims again. */
export function freeEquipment(state: ChallengesState, payload: unknown, ctx: Ctx): ChallengesState {
  const { key, holder } = (payload ?? {}) as { key?: unknown; holder?: unknown };
  if (typeof key !== 'string' || !state.equipment[key]) {
    invalidAction('That equipment is not part of this event.');
  }
  const unit = state.equipment[key];
  if (typeof holder !== 'string' || !unit.holds.includes(holder)) {
    invalidAction('That player does not hold this equipment.');
  }
  const next = {
    ...state,
    equipment: {
      ...state.equipment,
      [key]: { ...unit, holds: unit.holds.filter((id) => id !== holder) },
    },
  };
  return addLog(next, ctx, { type: 'host', holder, what: 'equipmentFreed', detail: unit.name });
}
