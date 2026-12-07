// A team member's vote on their team's name: suggest names (or a generated one), rank
// them by tapping, save or lock in, and watch the live standing until the deadline.
import { useEffect, useState } from 'react';
import { serverClock } from '../../lib/server-clock';
import { eventApi } from '../tournament/event-api';
import type { NameOption, NamingStanding, TeamSetView } from '../tournament/types';

/** Seconds left until `deadline` by the server's clock, updated every second. */
function useSecondsLeft(deadline: string | null) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!deadline) return;
    const timer = window.setInterval(() => setTick((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [deadline]);
  const remaining = serverClock.remainingMs(deadline);
  return remaining === null ? null : Math.max(0, Math.ceil(remaining / 1000));
}

export function Deadline({ deadline }: { deadline: string | null }) {
  const seconds = useSecondsLeft(deadline);
  if (seconds === null) return null;
  return (
    <p className="muted" role="timer" aria-live="off">
      {seconds > 0 ? `${seconds} seconds left to vote` : 'Time is up; counting the votes…'}
    </p>
  );
}

export function Standing({
  standing,
  options,
}: {
  standing: NamingStanding | undefined;
  options: NameOption[];
}) {
  const leader = options.find((option) => option.id === standing?.leaderOptionId);
  return (
    <p aria-live="polite">
      {leader ? (
        <>
          Leading now: <strong>{leader.name}</strong>
        </>
      ) : (
        'No rankings yet.'
      )}
    </p>
  );
}

interface NamingProps {
  code: string;
  teamSet: TeamSetView;
  onChanged(): Promise<void> | void;
  onError(message: string): void;
}

export function Naming({ code, teamSet, onChanged, onError }: NamingProps) {
  const myTeam = teamSet.myTeam;
  const options = myTeam?.options ?? [];
  const saved = myTeam?.myRanking ?? [];
  const [ranking, setRanking] = useState<string[]>(saved);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const savedKey = saved.join(',');
  // A ranking saved elsewhere (or refused) replaces the one being edited.
  useEffect(() => setRanking(savedKey ? savedKey.split(',') : []), [savedKey]);
  if (!myTeam) return null;
  const team = teamSet.teams.find((entry) => entry.id === myTeam.teamId);
  const lockedIn = Boolean(myTeam.lockedIn);
  const byId = new Map(options.map((option) => [option.id, option]));
  const unranked = options.filter((option) => !ranking.includes(option.id));

  async function run(work: () => Promise<unknown>, failure: string) {
    setBusy(true);
    try {
      await work();
      await onChanged();
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : failure);
    } finally {
      setBusy(false);
    }
  }

  function moveUp(index: number) {
    if (index === 0) return;
    const next = [...ranking];
    [next[index - 1], next[index]] = [next[index], next[index - 1]];
    setRanking(next);
  }

  if (team?.name) {
    return (
      <section className="panel stack" aria-label="Team name">
        <h2>Your team is named {team.name}</h2>
        <p className="muted">Nobody on your team has a phone to vote, so a name was chosen.</p>
      </section>
    );
  }

  return (
    <section className="panel stack" aria-label="Name your team">
      <h2>Name your team</h2>
      <Deadline deadline={teamSet.namingDeadline} />
      <Standing standing={myTeam.standing} options={options} />
      {!lockedIn && (
        <form
          className="inline-form"
          onSubmit={(submitted) => {
            submitted.preventDefault();
            const typed = name.trim();
            if (!typed) return;
            void run(async () => {
              await eventApi.suggestName(code, myTeam.teamId, typed);
              setName('');
            }, 'Could not add that name.');
          }}
        >
          <label>
            Suggest a name
            <input
              value={name}
              maxLength={40}
              onChange={(change) => setName(change.target.value)}
            />
          </label>
          <button className="button" type="submit" disabled={busy || !name.trim()}>
            Suggest
          </button>
          <button
            className="button secondary"
            type="button"
            disabled={busy}
            onClick={() =>
              void run(
                () => eventApi.suggestName(code, myTeam.teamId, null),
                'Could not add a generated name.',
              )
            }
          >
            Add a generated name
          </button>
        </form>
      )}
      <h3>Your ranking</h3>
      {ranking.length === 0 ? (
        <p className="muted">Tap a name below to rank it. Your first choice goes first.</p>
      ) : (
        <ol aria-label="Your ranking">
          {ranking.map((id, index) => (
            <li key={id}>
              {byId.get(id)?.name ?? 'A name'}
              {!lockedIn && (
                <span className="actions">
                  <button
                    className="button secondary small"
                    type="button"
                    aria-label={`Rank ${byId.get(id)?.name} higher`}
                    disabled={busy || index === 0}
                    onClick={() => moveUp(index)}
                  >
                    Up
                  </button>
                  <button
                    className="button secondary small"
                    type="button"
                    aria-label={`Unrank ${byId.get(id)?.name}`}
                    disabled={busy}
                    onClick={() => setRanking(ranking.filter((entry) => entry !== id))}
                  >
                    Remove
                  </button>
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {!lockedIn && unranked.length > 0 && (
        <ul aria-label="Names to rank">
          {unranked.map((option) => (
            <li key={option.id}>
              <button
                className="button secondary small"
                type="button"
                disabled={busy}
                onClick={() => setRanking([...ranking, option.id])}
              >
                Rank {option.name}
              </button>
              {option.mine && <span className="muted"> (yours)</span>}
            </li>
          ))}
        </ul>
      )}
      {lockedIn ? (
        <p role="status">You have locked in your ranking.</p>
      ) : (
        <div className="actions">
          <button
            className="button secondary"
            type="button"
            disabled={busy || ranking.length === 0}
            onClick={() =>
              void run(
                () => eventApi.saveBallot(code, myTeam.teamId, ranking, false),
                'Could not save your ranking.',
              )
            }
          >
            Save ranking
          </button>
          <button
            className="button"
            type="button"
            disabled={busy || ranking.length === 0}
            onClick={() => {
              if (!window.confirm('Lock in your ranking? You cannot change it afterwards.')) return;
              void run(
                () => eventApi.saveBallot(code, myTeam.teamId, ranking, true),
                'Could not lock in your ranking.',
              );
            }}
          >
            Lock in
          </button>
        </div>
      )}
    </section>
  );
}
