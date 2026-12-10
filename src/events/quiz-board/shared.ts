// Small helpers the Quiz Board screens share.
import type { Participant } from '../../features/tournament/types';
import type { QuizLive, QuizView, TeamView } from './types';

export function teamName(view: QuizView, teamId: string | null | undefined): string {
  return view.teams.find((team) => team.id === teamId)?.name ?? 'A team';
}

export function personName(participants: Participant[], id: string | null | undefined): string {
  if (!id) return 'the host';
  return participants.find((person) => person.id === id)?.displayName ?? 'A player';
}

export function ordinal(place: number): string {
  const tens = place % 100;
  if (tens >= 11 && tens <= 13) return `${place}th`;
  return `${place}${['th', 'st', 'nd', 'rd'][place % 10] ?? 'th'}`;
}

export function points(value: number): string {
  return value.toLocaleString('en-GB');
}

export function signed(value: number): string {
  return `${value > 0 ? '+' : value < 0 ? '−' : '±'}${points(Math.abs(value))}`;
}

/** Teams from lowest score to highest, earlier teams first when level. */
export function standingsLowFirst(teams: TeamView[]): TeamView[] {
  return teams
    .map((team, position) => ({ team, position }))
    .sort((a, b) => a.team.score - b.team.score || a.position - b.position)
    .map((entry) => entry.team);
}

/**
 * The view with the legacy live value applied where it is newer. The platform sends the
 * public view itself in live messages; `live` arrives only when that view was too large,
 * and then carries scores, the picking team, and the buzz order ahead of a reload.
 */
export function withLive(view: QuizView, live: unknown): QuizView {
  const update = live as QuizLive | null;
  if (!update || update.phase !== view.phase) return view;
  const teams = view.teams.map((team) => ({
    ...team,
    score: update.scores[team.id] ?? team.score,
  }));
  const question =
    view.question &&
    update.question &&
    JSON.stringify(update.question.ref) === JSON.stringify(view.question.ref)
      ? {
          ...view.question,
          stage: update.question.stage,
          buzzes: update.question.buzzes,
          answering: update.question.answering,
          wrong: update.question.wrong,
          playback: update.question.playback,
        }
      : view.question;
  return { ...view, teams, picking: update.picking, question };
}

export const RULES = [
  'The host reads each question aloud, then opens the buzzers.',
  'Buzz on your phone for your team: the first team in answers, aloud.',
  'Right wins the square’s points; wrong loses them, and the next team answers.',
];
