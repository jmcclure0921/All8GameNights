import { practice, practiceTeam } from '../../supabase/functions/_shared/events/_practice/index.ts';
import type { Actor, Roster } from '../../supabase/functions/_shared/events/types.ts';
import { describeEventPluginContract } from './event-plugin';

const now = new Date('2026-01-01T20:00:00Z');
const host: Actor = { role: 'host', participantId: null };
const config = {
  questions: [
    { prompt: 'Two plus two?', answer: '4' },
    { prompt: 'Capital of France?', answer: 'Paris' },
  ],
  secondsPerQuestion: 20,
};
const invalidConfigs = [
  'questions',
  { questions: [] },
  { questions: [{ prompt: '', answer: 'x' }] },
  { secondsPerQuestion: 0 },
  { secondsPerQuestion: 1.5 },
];

function player(id: string, teamId: string | null = null, hasDevice = true) {
  return { participantId: id, displayName: id, teamId, joinedLate: false, hasDevice, left: false };
}

function script(answerers: string[]) {
  return [
    ...answerers.map((id, index) => ({
      actor: { role: 'player', participantId: id } as Actor,
      action: { type: 'answer', payload: { text: index === 0 ? '4' : 'five' } },
    })),
    { actor: host, action: { type: 'close', payload: null } },
    { actor: host, action: { type: 'next', payload: null } },
    { actor: host, action: { type: 'close', payload: null } },
  ];
}

const individual: Roster = { players: [player('a'), player('b'), player('c')], teams: [] };
describeEventPluginContract(practice, {
  config,
  invalidConfigs,
  roster: individual,
  now,
  play: script(['a', 'b']),
});

const teams: Roster = {
  players: [player('a', 't1'), player('b', 't1'), player('c', 't2'), player('d', 't2', false)],
  teams: [
    { id: 't1', name: 'Red' },
    { id: 't2', name: 'Blue' },
  ],
};
describeEventPluginContract(practiceTeam, {
  config,
  invalidConfigs,
  roster: teams,
  now,
  play: script(['a', 'c']),
});
