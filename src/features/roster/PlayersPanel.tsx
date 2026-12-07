import { useEffect, useState } from 'react';
import { checkInApi, type ProfileMatch } from '../check-in/check-in-api';
import type { Participant, PendingRequests } from '../tournament/types';
import { rosterApi, type RosterAction } from './roster-api';

interface PlayersPanelProps {
  code: string;
  participants: Participant[];
  pending?: PendingRequests;
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
}

/** Profiles matching `query` after a pause in typing; failures just show no matches. */
function useProfileMatches(code: string, query: string) {
  const [matches, setMatches] = useState<ProfileMatch[]>([]);
  const trimmed = query.trim();
  useEffect(() => {
    if (trimmed.length < 2) {
      setMatches([]);
      return;
    }
    let current = true;
    const timer = window.setTimeout(() => {
      void checkInApi
        .searchProfiles(code, trimmed)
        .then(({ profiles }) => {
          if (current) setMatches(profiles);
        })
        .catch(() => {
          if (current) setMatches([]);
        });
    }, 300);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [code, trimmed]);
  return matches;
}

function AddPlayer({
  code,
  busy,
  run,
}: {
  code: string;
  busy: boolean;
  run: (label: string, task: () => Promise<unknown>) => Promise<boolean>;
}) {
  const [name, setName] = useState('');
  const matches = useProfileMatches(code, name).filter((profile) => profile.status === 'available');

  async function add(who: { profileId: string } | { displayName: string }) {
    if (await run('add', () => rosterApi.add(code, who))) setName('');
  }

  return (
    <div className="stack">
      <form
        className="form-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) void add({ displayName: name.trim() });
        }}
      >
        <label className="sr-only" htmlFor="player-name">
          Player name
        </label>
        <input
          className="field"
          id="player-name"
          maxLength={40}
          value={name}
          disabled={busy}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
          placeholder="Add a player without a phone"
        />
        <button className="button" type="submit" disabled={busy || !name.trim()}>
          Add player
        </button>
      </form>
      {matches.length > 0 && (
        <ul className="profile-matches" aria-label="Existing profiles to add">
          {matches.map((profile) => (
            <li key={profile.id}>
              <span>{profile.displayName}</span>
              <button
                className="button secondary small"
                disabled={busy}
                onClick={() => void add({ profileId: profile.id })}
              >
                Add {profile.displayName}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SwitchProfile({
  code,
  participant,
  busy,
  run,
  onDone,
}: {
  code: string;
  participant: Participant;
  busy: boolean;
  run: (label: string, task: () => Promise<unknown>) => Promise<boolean>;
  onDone: () => void;
}) {
  const [query, setQuery] = useState('');
  const matches = useProfileMatches(code, query).filter(
    (profile) => profile.status === 'available' && profile.id !== participant.profileId,
  );
  const inputId = `switch-${participant.id}`;
  return (
    <div className="stack roster-editor">
      <label className="field-label" htmlFor={inputId}>
        Find the right profile for {participant.displayName}
      </label>
      <input
        id={inputId}
        className="field"
        value={query}
        maxLength={40}
        autoComplete="off"
        onChange={(event) => setQuery(event.target.value)}
      />
      <ul className="profile-matches" aria-label={`Profiles for ${participant.displayName}`}>
        {matches.map((profile) => (
          <li key={profile.id}>
            <span>{profile.displayName}</span>
            <button
              className="button small"
              disabled={busy}
              onClick={async () => {
                const done = await run(`profile:${participant.id}`, () =>
                  rosterApi.switchProfile(code, participant.id, profile.id),
                );
                if (done) onDone();
              }}
            >
              Switch to {profile.displayName}
            </button>
          </li>
        ))}
      </ul>
      <button className="button secondary small" onClick={onDone}>
        Cancel
      </button>
    </div>
  );
}

function RenameProfile({
  code,
  participant,
  busy,
  run,
  onDone,
}: {
  code: string;
  participant: Participant;
  busy: boolean;
  run: (label: string, task: () => Promise<unknown>) => Promise<boolean>;
  onDone: () => void;
}) {
  const [name, setName] = useState(participant.displayName);
  const inputId = `rename-${participant.id}`;
  return (
    <form
      className="stack roster-editor"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!participant.profileId || !name.trim()) return;
        const profileId = participant.profileId;
        const done = await run(`rename:${participant.id}`, () =>
          rosterApi.renameProfile(code, profileId, name.trim()),
        );
        if (done) onDone();
      }}
    >
      <label className="field-label" htmlFor={inputId}>
        New name for {participant.displayName}
      </label>
      <input
        id={inputId}
        className="field"
        value={name}
        maxLength={40}
        onChange={(event) => setName(event.target.value)}
      />
      <div className="form-row">
        <button className="button small" type="submit" disabled={busy || !name.trim()}>
          Save name
        </button>
        <button className="button secondary small" type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** The admin's Players tab: who is here, their phones, and fixes for mistakes. */
export function PlayersPanel({
  code,
  participants,
  pending,
  onChanged,
  onError,
}: PlayersPanelProps) {
  const [busy, setBusy] = useState('');
  const [editing, setEditing] = useState<{ id: string; mode: 'rename' | 'profile' } | null>(null);
  const moveRequests = new Set(pending?.moveRequests ?? []);
  const active = participants.filter((participant) => !participant.removed);
  const removed = participants.filter((participant) => participant.removed);

  async function run(label: string, task: () => Promise<unknown>) {
    setBusy(label);
    try {
      await task();
      await onChanged();
      return true;
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : 'That change could not be made.');
      return false;
    } finally {
      setBusy('');
    }
  }

  const act = (participant: Participant, action: RosterAction) =>
    void run(`${action}:${participant.id}`, () => rosterApi.action(code, participant.id, action));

  return (
    <section className="panel stack" aria-labelledby="players-heading">
      <div>
        <div className="eyebrow">Roster</div>
        <h2 id="players-heading">Players</h2>
        <p className="muted">
          {active.length} player{active.length === 1 ? '' : 's'} checked in
          {removed.length > 0 ? `, ${removed.length} removed` : ''}.
        </p>
      </div>

      {participants
        .filter((participant) => moveRequests.has(participant.id))
        .map((participant) => (
          <div className="move-request" key={`move-${participant.id}`} role="group">
            <p>
              <strong>{participant.displayName}</strong> asks to move to a new phone.
            </p>
            <div className="form-row">
              <button
                className="button small"
                disabled={Boolean(busy)}
                onClick={() =>
                  void run(`move:${participant.id}`, () =>
                    rosterApi.resolveMove(code, participant.id, true),
                  )
                }
              >
                Approve move for {participant.displayName}
              </button>
              <button
                className="button secondary small"
                disabled={Boolean(busy)}
                onClick={() =>
                  void run(`move:${participant.id}`, () =>
                    rosterApi.resolveMove(code, participant.id, false),
                  )
                }
              >
                Deny
              </button>
            </div>
          </div>
        ))}

      <AddPlayer code={code} busy={Boolean(busy)} run={run} />

      <ul className="roster-list" aria-label="Checked-in players">
        {[...active, ...removed].map((participant) => (
          <li key={participant.id} className={participant.removed ? 'removed' : undefined}>
            <div className="roster-name">
              <strong>{participant.displayName}</strong>
              <span className="muted small-text">
                {participant.removed
                  ? 'Removed'
                  : [participant.hasDevice ? 'Phone' : 'No phone', participant.away ? 'Away' : '']
                      .filter(Boolean)
                      .join(' · ')}
              </span>
            </div>
            <div className="roster-actions">
              {participant.removed ? (
                <button
                  className="button secondary small"
                  disabled={Boolean(busy)}
                  onClick={() => act(participant, 'restore')}
                >
                  Restore {participant.displayName}
                </button>
              ) : (
                <>
                  <button
                    className="button secondary small"
                    disabled={Boolean(busy)}
                    aria-label={`${participant.away ? 'Mark back' : 'Mark away'}: ${participant.displayName}`}
                    onClick={() =>
                      void run(`away:${participant.id}`, () =>
                        rosterApi.setAway(code, participant.id, !participant.away),
                      )
                    }
                  >
                    {participant.away ? 'Back' : 'Away'}
                  </button>
                  {participant.hasDevice && (
                    <button
                      className="button secondary small"
                      disabled={Boolean(busy)}
                      aria-label={`Release phone: ${participant.displayName}`}
                      onClick={() => act(participant, 'release')}
                    >
                      Release phone
                    </button>
                  )}
                  {participant.profileId && (
                    <>
                      <button
                        className="button secondary small"
                        disabled={Boolean(busy)}
                        aria-label={`Rename ${participant.displayName}`}
                        onClick={() => setEditing({ id: participant.id, mode: 'rename' })}
                      >
                        Rename
                      </button>
                      <button
                        className="button secondary small"
                        disabled={Boolean(busy)}
                        aria-label={`Switch profile: ${participant.displayName}`}
                        onClick={() => setEditing({ id: participant.id, mode: 'profile' })}
                      >
                        Switch profile
                      </button>
                    </>
                  )}
                  <button
                    className="button secondary small"
                    disabled={Boolean(busy)}
                    aria-label={`Remove ${participant.displayName}`}
                    onClick={() => {
                      if (
                        window.confirm(
                          `Remove ${participant.displayName} from this tournament? Their phone will stop working as that player.`,
                        )
                      )
                        act(participant, 'remove');
                    }}
                  >
                    Remove
                  </button>
                </>
              )}
            </div>
            {editing?.id === participant.id && editing.mode === 'rename' && (
              <RenameProfile
                code={code}
                participant={participant}
                busy={Boolean(busy)}
                run={run}
                onDone={() => setEditing(null)}
              />
            )}
            {editing?.id === participant.id && editing.mode === 'profile' && (
              <SwitchProfile
                code={code}
                participant={participant}
                busy={Boolean(busy)}
                run={run}
                onDone={() => setEditing(null)}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
