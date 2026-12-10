import { describe, expect, it } from 'vitest';
import { phoneCall } from '../../src/features/display/phone-call';
import type { EventSummary, Participant } from '../../src/features/tournament/types';

const people = [
  { id: 'a', displayName: 'Alex' },
  { id: 'b', displayName: 'Bea' },
  { id: 'c', displayName: 'Cy' },
] as Participant[];

function event(overrides: Partial<EventSummary>): EventSummary {
  return {
    id: 'e',
    status: 'active',
    teams: [],
    teamSet: null,
    attention: null,
    ...overrides,
  } as EventSummary;
}

describe('phoneCall', () => {
  it('is quiet with no live event or nothing to do', () => {
    expect(phoneCall(null, people)).toBeNull();
    expect(phoneCall(event({}), people)).toBeNull();
  });

  it('names the players still to respond, with the deadline', () => {
    const call = phoneCall(
      event({
        attention: { message: 'Answer now', participantIds: ['b', 'c'], deadline: 'soon' },
      }),
      people,
    );
    expect(call).toEqual({ message: 'Answer now', names: ['Bea', 'Cy'], deadline: 'soon' });
  });

  it('names teams instead when the event asks teams', () => {
    const call = phoneCall(
      event({
        teams: [{ id: 't1', name: 'Owls' }],
        attention: { message: 'Vote', participantIds: ['a'], teamIds: ['t1'], deadline: null },
      }),
      people,
    );
    expect(call?.names).toEqual(['Owls']);
  });

  it('lists voters yet to lock in while teams name themselves', () => {
    const call = phoneCall(
      event({
        status: 'forming',
        teamSet: {
          id: 's',
          stage: 'naming',
          namingDeadline: 'later',
          teams: [
            {
              id: 't1',
              name: null,
              placeholder: 'Team 1',
              memberIds: ['a', 'b'],
              lockedIn: ['a'],
              eligible: ['a', 'b'],
            },
          ],
        },
      }),
      people,
    );
    expect(call).toMatchObject({ names: ['Bea'], deadline: 'later' });
  });

  it('says nothing while the host drafts the teams', () => {
    const call = phoneCall(
      event({
        status: 'forming',
        teamSet: { id: 's', stage: 'draft', namingDeadline: null, teams: [] },
      }),
      people,
    );
    expect(call).toBeNull();
  });
});
