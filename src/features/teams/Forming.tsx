// Forming teams for a team event: the host's start form (how many teams, random or
// assigned), the private draft with tap-to-move, the naming progress with extend and end,
// the reveal with begin, and what players and onlookers see meanwhile. Moves are taps:
// choose a player, then the team to move them to.
import { useState } from 'react';
import { eventApi, type TeamStart } from '../tournament/event-api';
import type { EventSummary, EventTypeSummary, Participant, TeamSetView } from '../tournament/types';
import { Deadline, Naming, Standing } from './Naming';
import { Reveal } from './Reveal';

type Run = (work: () => Promise<unknown>, failure: string) => Promise<void>;

function useRun(onChanged: () => Promise<void> | void, onError: (message: string) => void) {
  const [busy, setBusy] = useState(false);
  const run: Run = async (work, failure) => {
    setBusy(true);
    try {
      await work();
      await onChanged();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : failure);
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

/** How the host forms teams when starting a team event without fixed teams. */
export function TeamStartForm({
  type,
  players,
  busy,
  onStart,
  onClose,
}: {
  type: EventTypeSummary;
  players: { participantId: string; displayName: string }[];
  busy: boolean;
  onStart(start: TeamStart): void;
  onClose(): void;
}) {
  const most = Math.max(type.minTeams, Math.min(type.maxTeams, players.length));
  const [teamCount, setTeamCount] = useState(Math.min(most, Math.max(type.minTeams, 2)));
  const [placement, setPlacement] = useState<'random' | 'assigned'>('random');
  const [assignments, setAssignments] = useState<Record<string, number>>(() =>
    Object.fromEntries(players.map((player, index) => [player.participantId, index % 2])),
  );
  const teams = Array.from({ length: teamCount }, (_, index) => index);
  return (
    <form
      className="stack"
      aria-label="Form teams"
      onSubmit={(submitted) => {
        submitted.preventDefault();
        onStart(
          placement === 'random'
            ? { teamCount, placement }
            : {
                teamCount,
                placement,
                assignments: Object.fromEntries(
                  players.map((player) => [
                    player.participantId,
                    Math.min(assignments[player.participantId] ?? 0, teamCount - 1),
                  ]),
                ),
              },
        );
      }}
    >
      <label>
        Number of teams
        <input
          type="number"
          min={type.minTeams}
          max={most}
          value={teamCount}
          onChange={(change) => setTeamCount(Number(change.target.value) || type.minTeams)}
        />
      </label>
      <fieldset>
        <legend>Placing players</legend>
        <label className="checkbox">
          <input
            type="radio"
            name="placement"
            checked={placement === 'random'}
            onChange={() => setPlacement('random')}
          />
          Draw teams at random
        </label>
        <label className="checkbox">
          <input
            type="radio"
            name="placement"
            checked={placement === 'assigned'}
            onChange={() => setPlacement('assigned')}
          />
          Choose the teams myself
        </label>
      </fieldset>
      {placement === 'assigned' && (
        <ul aria-label="Choose each player's team">
          {players.map((player) => (
            <li key={player.participantId}>
              <label>
                {player.displayName}
                <select
                  value={Math.min(assignments[player.participantId] ?? 0, teamCount - 1)}
                  onChange={(change) =>
                    setAssignments({
                      ...assignments,
                      [player.participantId]: Number(change.target.value),
                    })
                  }
                >
                  {teams.map((index) => (
                    <option key={index} value={index}>
                      Team {index + 1}
                    </option>
                  ))}
                </select>
              </label>
            </li>
          ))}
        </ul>
      )}
      <p className="muted">You can still move players before you confirm the teams.</p>
      <div className="actions">
        <button className="button" type="submit" disabled={busy}>
          Form teams
        </button>
        <button className="button secondary" type="button" onClick={onClose}>
          Back
        </button>
      </div>
    </form>
  );
}

/** Tap a player, then tap a team: the draft before confirmation, or the fixed teams. */
export function TeamBoard({
  teams,
  participants,
  busy,
  label,
  onMove,
}: {
  teams: { id: string; name: string | null; placeholder?: string; memberIds: string[] }[];
  participants: Participant[];
  busy: boolean;
  label: string;
  onMove(participantId: string, teamId: string): void;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const names = new Map(participants.map((person) => [person.id, person.displayName]));
  return (
    <div className="stack" aria-label={label}>
      <p className="muted">
        {chosen
          ? `Moving ${names.get(chosen) ?? 'a player'}: tap the team to move them to.`
          : 'Tap a player, then the team to move them to.'}
      </p>
      <ul className="team-list">
        {teams.map((team, index) => {
          const title = team.name ?? team.placeholder ?? `Team ${index + 1}`;
          const current = chosen !== null && team.memberIds.includes(chosen);
          return (
            <li key={team.id} aria-label={title}>
              <div className="host-toolbar">
                <strong>{title}</strong>
                {chosen && !current && team.id && (
                  <button
                    className="button small"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      onMove(chosen, team.id);
                      setChosen(null);
                    }}
                  >
                    Move to {title}
                  </button>
                )}
              </div>
              <div className="actions">
                {team.memberIds.map((id) => (
                  <button
                    key={id}
                    className="button secondary small"
                    type="button"
                    aria-pressed={chosen === id}
                    disabled={busy}
                    onClick={() => setChosen(chosen === id ? null : id)}
                  >
                    {names.get(id) ?? 'A player'}
                  </button>
                ))}
                {team.memberIds.length === 0 && <span className="muted">Nobody yet</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function NamingProgress({
  teamSet,
  participants,
}: {
  teamSet: TeamSetView;
  participants: Participant[];
}) {
  const names = new Map(participants.map((person) => [person.id, person.displayName]));
  return (
    <ul className="team-list" aria-label="Naming progress">
      {teamSet.teams.map((team) => {
        const waiting = team.eligible.filter((id) => !team.lockedIn.includes(id));
        return (
          <li key={team.id} aria-label={team.name ?? team.placeholder}>
            <strong>{team.name ?? team.placeholder}</strong>
            {team.name ? (
              <span className="muted"> (named)</span>
            ) : (
              <span className="muted">
                {' '}
                · {team.lockedIn.length} of {team.eligible.length} locked in
              </span>
            )}
            {!team.name && waiting.length > 0 && (
              <div className="muted small-text">
                Still to lock in: {waiting.map((id) => names.get(id) ?? 'A player').join(', ')}
              </div>
            )}
            {team.options && !team.name && (
              <Standing standing={team.standing} options={team.options} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The forming stages of a team event, for this device's role. */
export function Forming({
  code,
  event,
  participants,
  isHost,
  onChanged,
  onError,
}: {
  code: string;
  event: EventSummary;
  participants: Participant[];
  isHost: boolean;
  onChanged(): Promise<void> | void;
  onError(message: string): void;
}) {
  const { busy, run } = useRun(onChanged, onError);
  const teamSet = event.teamSet;
  if (!teamSet) {
    return <p className="muted">The teams are being formed…</p>;
  }
  const myTeamId = teamSet.myTeam?.teamId ?? null;

  if (teamSet.stage === 'draft') {
    if (!isHost) {
      return (
        <section className="panel">
          <h2>Teams are being formed</h2>
          <p className="muted">The host is putting the teams together. Hang on a moment.</p>
        </section>
      );
    }
    return (
      <section className="panel stack" aria-label="Draft teams">
        <h2>Draft teams</h2>
        <p className="muted">Only you can see these teams until you confirm them.</p>
        <TeamBoard
          teams={teamSet.teams}
          participants={participants}
          busy={busy}
          label="Draft"
          onMove={(participantId, teamId) =>
            void run(
              () => eventApi.moveInDraft(code, event.id, participantId, teamId),
              'Could not move that player.',
            )
          }
        />
        <button
          className="button"
          disabled={busy}
          onClick={() =>
            void run(() => eventApi.confirmTeams(code, event.id), 'Could not confirm the teams.')
          }
        >
          Confirm teams
        </button>
      </section>
    );
  }

  if (teamSet.stage === 'naming') {
    return (
      <div className="stack">
        {myTeamId && (
          <Naming code={code} teamSet={teamSet} onChanged={onChanged} onError={onError} />
        )}
        {isHost ? (
          <section className="panel stack" aria-label="Team naming">
            <h2>Teams are choosing names</h2>
            <Deadline deadline={teamSet.namingDeadline} />
            <NamingProgress teamSet={teamSet} participants={participants} />
            <div className="actions">
              <button
                className="button secondary"
                disabled={busy}
                onClick={() =>
                  void run(() => eventApi.extendNaming(code, event.id), 'Could not add more time.')
                }
              >
                Add 30 seconds
              </button>
              <button
                className="button"
                disabled={busy}
                onClick={() => {
                  if (!window.confirm('End the vote now and decide the names?')) return;
                  void run(() => eventApi.closeNaming(code, event.id), 'Could not end the vote.');
                }}
              >
                End the vote now
              </button>
            </div>
          </section>
        ) : (
          !myTeamId && (
            <section className="panel stack">
              <h2>Teams are choosing names</h2>
              <Deadline deadline={teamSet.namingDeadline} />
              <NamingProgress teamSet={teamSet} participants={participants} />
            </section>
          )
        )}
      </div>
    );
  }

  return (
    <div className="stack">
      <Reveal teamSet={teamSet} participants={participants} myTeamId={myTeamId} />
      {isHost ? (
        <button
          className="button"
          disabled={busy}
          onClick={() => void run(() => eventApi.begin(code, event.id), 'Could not begin.')}
        >
          Begin {event.title}
        </button>
      ) : (
        <p className="muted">The event begins when the host is ready.</p>
      )}
    </div>
  );
}

/** Host prompt: players who arrived during a team event and can join, waiting for a team. */
export function LatePlacement({
  code,
  event,
  arrivals,
  participants,
  onChanged,
  onError,
}: {
  code: string;
  event: EventSummary;
  arrivals: string[];
  participants: Participant[];
  onChanged(): Promise<void> | void;
  onError(message: string): void;
}) {
  const { busy, run } = useRun(onChanged, onError);
  if (arrivals.length === 0 || event.teams.length === 0) return null;
  const names = new Map(participants.map((person) => [person.id, person.displayName]));
  return (
    <section className="panel stack" aria-label="Late arrivals">
      <h2>Late arrivals</h2>
      <ul>
        {arrivals.map((id) => (
          <li key={id}>
            Put {names.get(id) ?? 'a player'} on a team:{' '}
            <span className="actions">
              {event.teams.map((team) => (
                <button
                  key={team.id}
                  className="button secondary small"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => eventApi.placeLate(code, event.id, id, team.id),
                      'Could not place that player.',
                    )
                  }
                >
                  {team.name}
                </button>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Admin: the fixed teams between events, with tap-to-move and anyone not yet placed. */
export function FixedTeamsPanel({
  code,
  fixedTeams,
  participants,
  locked,
  onChanged,
  onError,
}: {
  code: string;
  fixedTeams: { teams: { id: string; name: string; memberIds: string[] }[] };
  participants: Participant[];
  locked: boolean;
  onChanged(): Promise<void> | void;
  onError(message: string): void;
}) {
  const { busy, run } = useRun(onChanged, onError);
  const placed = new Set(fixedTeams.teams.flatMap((team) => team.memberIds));
  const unplaced = participants.filter((person) => !person.removed && !placed.has(person.id));
  const teams = [
    ...fixedTeams.teams,
    ...(unplaced.length > 0
      ? [{ id: '', name: 'Not on a team yet', memberIds: unplaced.map((person) => person.id) }]
      : []),
  ];
  return (
    <section className="panel stack" aria-labelledby="fixed-teams-heading">
      <h2 id="fixed-teams-heading">Teams</h2>
      {locked ? (
        <p className="muted">Teams can change once the running event ends.</p>
      ) : (
        unplaced.length > 0 && (
          <p className="muted">Put new arrivals on a team before the next team event.</p>
        )
      )}
      <TeamBoard
        teams={teams}
        participants={participants}
        busy={busy || locked}
        label="Fixed teams"
        onMove={(participantId, teamId) => {
          if (!teamId) return;
          void run(
            () => eventApi.moveFixed(code, participantId, teamId),
            'Could not move that player.',
          );
        }}
      />
    </section>
  );
}
