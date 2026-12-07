// Teams that name themselves: the pure parts (drawing teams, generated names, counting the
// vote, and what each caller may see of a team set). No database access here.
import { instantRunoff, steadyRandom, type Round } from './ranked-choice.ts';

export type TeamStage = 'draft' | 'naming' | 'reveal' | 'ready';

export interface TeamSetRow {
  id: string;
  game_night_id: string;
  stage: TeamStage;
  naming_deadline: string | Date | null;
}

export interface SetTeamRow {
  id: string;
  team_set_id: string;
  position: number;
  name: string | null;
}

export interface MemberRow {
  team_set_id: string;
  participant_id: string;
  team_id: string;
}

export interface OptionRow {
  id: string;
  team_id: string;
  name: string;
  submitted_by: string | null;
}

export interface BallotRow {
  team_id: string;
  participant_id: string;
  ranking: string[];
  locked_in_at: string | Date | null;
}

export interface TeamSetData {
  set: TeamSetRow;
  teams: SetTeamRow[];
  members: MemberRow[];
  options: OptionRow[];
  ballots: BallotRow[];
}

export const MAX_NAME_OPTIONS = 8;
export const NAMING_EXTENSION_SECONDS = 30;

const ADJECTIVES = [
  'Cosmic',
  'Lunar',
  'Solar',
  'Stellar',
  'Galactic',
  'Orbital',
  'Nebula',
  'Comet',
  'Rocket',
  'Quantum',
  'Astro',
  'Meteor',
  'Polar',
  'Electric',
  'Midnight',
  'Velvet',
  'Turbo',
  'Mighty',
  'Golden',
  'Silver',
  'Crimson',
  'Cobalt',
  'Neon',
  'Thunder',
  'Starlit',
  'Radiant',
  'Wild',
  'Clever',
  'Daring',
  'Jolly',
];
const NOUNS = [
  'Foxes',
  'Otters',
  'Owls',
  'Falcons',
  'Pandas',
  'Llamas',
  'Wombats',
  'Badgers',
  'Lynxes',
  'Dolphins',
  'Pioneers',
  'Voyagers',
  'Rangers',
  'Mavericks',
  'Wizards',
  'Comets',
  'Rockets',
  'Penguins',
  'Koalas',
  'Tigers',
  'Herons',
  'Ravens',
  'Bison',
  'Geckos',
  'Narwhals',
  'Yetis',
  'Dragons',
  'Phoenixes',
  'Jaguars',
  'Moose',
];

/** A generated team name not equal (ignoring case) to any in `taken`. */
export function generateTeamName(taken: Iterable<string>, random: () => number): string {
  const used = new Set([...taken].map((name) => name.toLowerCase()));
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const adjective = ADJECTIVES[Math.floor(random() * ADJECTIVES.length)];
    const noun = NOUNS[Math.floor(random() * NOUNS.length)];
    const name = `${adjective} ${noun}`;
    if (!used.has(name.toLowerCase())) return name;
  }
  // Every short combination is taken: number one so it is still unique.
  for (let number = 2; ; number += 1) {
    const name = `${ADJECTIVES[0]} ${NOUNS[0]} ${number}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

/** Shuffles a copy of `items` (Fisher-Yates). */
export function shuffled<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

/** A random draw into `teamCount` teams whose sizes differ by at most one. */
export function balancedDraw(ids: string[], teamCount: number, random: () => number): number[][] {
  const teams: number[][] = Array.from({ length: teamCount }, () => []);
  const order = shuffled(
    ids.map((_, index) => index),
    random,
  );
  order.forEach((index, position) => teams[position % teamCount].push(index));
  return teams;
}

/** Members of a team who vote: those with a phone who are not away or removed. */
export function eligibleVoters(
  teamId: string,
  members: MemberRow[],
  present: (participantId: string) => boolean,
): string[] {
  return members
    .filter((member) => member.team_id === teamId && present(member.participant_id))
    .map((member) => member.participant_id);
}

/** The live standing of a team's vote; a steady stand-in for chance avoids flicker. */
export function teamStanding(teamId: string, options: OptionRow[], ballots: BallotRow[]) {
  const ids = options.filter((option) => option.team_id === teamId).map((option) => option.id);
  const rankings = ballots
    .filter((ballot) => ballot.team_id === teamId)
    .map((ballot) => ballot.ranking);
  const count = instantRunoff(ids, rankings, steadyRandom(teamId));
  return { leaderOptionId: count.winner, rounds: count.rounds as Round[] };
}

export interface TeamSetViewer {
  /** The event's host sees the draft and every team's options. */
  isHost: boolean;
  participantId: string | null;
}

/**
 * What a caller may see of a team set. At `draft` only the host sees the teams. During
 * naming, members see their own team's options, rankings, and standing; the host sees
 * every team's; everyone else sees teams, members, and who has locked in.
 */
export function projectTeamSet(
  data: TeamSetData,
  viewer: TeamSetViewer,
  present: (participantId: string) => boolean,
) {
  const { set, teams, members, options, ballots } = data;
  const hidden = set.stage === 'draft' && !viewer.isHost;
  const naming = set.stage === 'naming';
  const sorted = [...teams].sort((a, b) => a.position - b.position);
  const projectOptions = (teamId: string) =>
    options
      .filter((option) => option.team_id === teamId)
      .map((option) => ({
        id: option.id,
        name: option.name,
        mine: viewer.participantId !== null && option.submitted_by === viewer.participantId,
      }));
  const myMembership = viewer.participantId
    ? members.find((member) => member.participant_id === viewer.participantId)
    : undefined;
  const myBallot = myMembership
    ? ballots.find(
        (ballot) =>
          ballot.team_id === myMembership.team_id && ballot.participant_id === viewer.participantId,
      )
    : undefined;
  return {
    id: set.id,
    stage: set.stage,
    namingDeadline: set.naming_deadline ? new Date(set.naming_deadline).toISOString() : null,
    teams: hidden
      ? []
      : sorted.map((team) => ({
          id: team.id,
          name: team.name,
          placeholder: `Team ${team.position + 1}`,
          memberIds: members
            .filter((member) => member.team_id === team.id)
            .map((member) => member.participant_id),
          lockedIn: ballots
            .filter((ballot) => ballot.team_id === team.id && ballot.locked_in_at)
            .map((ballot) => ballot.participant_id),
          eligible: eligibleVoters(team.id, members, present),
          ...(viewer.isHost && naming
            ? {
                options: projectOptions(team.id),
                standing: teamStanding(team.id, options, ballots),
              }
            : {}),
        })),
    ...(myMembership && !hidden
      ? {
          myTeam: {
            teamId: myMembership.team_id,
            ...(naming
              ? {
                  options: projectOptions(myMembership.team_id),
                  myRanking: myBallot?.ranking ?? [],
                  lockedIn: Boolean(myBallot?.locked_in_at),
                  standing: teamStanding(myMembership.team_id, options, ballots),
                }
              : {}),
          },
        }
      : {}),
  };
}
