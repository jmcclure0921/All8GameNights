import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError } from '../../lib/api-client';
import {
  credentials,
  getRememberedProfile,
  setRememberedProfile,
  tokenHash,
} from '../../lib/device';
import type { Participant } from '../tournament/types';
import { checkInApi, type CheckInWho, type ProfileMatch } from './check-in-api';

const SEARCH_DELAY_MS = 300;

interface CheckInPanelProps {
  code: string;
  /** This device's player, when it is checked in. */
  self: Participant | null;
  /** Check-in closes when the tournament is completed. */
  open: boolean;
  onChanged: () => Promise<void>;
}

function describeHistory(profile: ProfileMatch) {
  if (profile.tournamentsAttended === 0) return 'No finished tournaments yet';
  const tournaments = `${profile.tournamentsAttended} tournament${profile.tournamentsAttended === 1 ? '' : 's'}`;
  if (profile.wins === 0) return tournaments;
  return `${tournaments} · ${profile.wins} win${profile.wins === 1 ? '' : 's'}`;
}

function messageOf(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback;
}

/** "You are checked in as …" with "Not me" for a device that holds a player. */
function CheckedIn({
  code,
  self,
  onChanged,
}: {
  code: string;
  self: Participant;
  onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function notMe() {
    setBusy(true);
    setError('');
    try {
      await checkInApi.undo(code);
      credentials.clearPlayerToken(code);
      if (getRememberedProfile()?.id === self.profileId) setRememberedProfile(null);
      await onChanged();
    } catch (cause) {
      setError(
        cause instanceof ApiRequestError && cause.code === 'ALREADY_PLAYED'
          ? 'You have already played, so ask the admin to switch you to the right profile.'
          : messageOf(cause, 'Could not undo the check-in.'),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel stack check-in" aria-labelledby="checked-in-heading">
      <div>
        <div className="eyebrow">Checked in</div>
        <h2 id="checked-in-heading">You are playing as {self.displayName}</h2>
        <p className="muted">This phone will remember you if you reload or scan the code again.</p>
      </div>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      <button className="button secondary small" disabled={busy} onClick={() => void notMe()}>
        Not me
      </button>
    </section>
  );
}

/** Waiting for the admin to approve moving a player to this phone. */
function MoveWaiting({
  code,
  name,
  onApproved,
  onEnded,
}: {
  code: string;
  name: string;
  onApproved: () => Promise<void>;
  onEnded: (message: string) => void;
}) {
  useEffect(() => {
    const token = credentials.getPendingPlayerToken(code);
    if (!token) return;
    const hash = tokenHash(token);
    let stopped = false;
    const timer = window.setInterval(() => {
      void checkInApi
        .moveStatus(code, hash)
        .then(async ({ status }) => {
          if (stopped) return;
          if (status === 'approved') {
            stopped = true;
            credentials.confirmPendingPlayerToken(code);
            await onApproved();
          } else if (status === 'none') {
            stopped = true;
            onEnded('The admin did not approve the move. Pick your profile again or ask them.');
          }
        })
        .catch(() => {
          // Keep waiting; a dropped request is retried on the next tick.
        });
    }, 3000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [code, onApproved, onEnded]);

  return (
    <section className="panel stack check-in" aria-labelledby="move-heading" aria-live="polite">
      <div>
        <div className="eyebrow">Almost there</div>
        <h2 id="move-heading">Waiting for the admin</h2>
        <p className="muted">
          The admin has been asked to move {name} to this phone. This screen updates when they
          approve.
        </p>
      </div>
      <button
        className="button secondary small"
        onClick={() => onEnded('Move request cancelled on this phone.')}
      >
        Cancel
      </button>
    </section>
  );
}

export function CheckInPanel({ code, self, open, onChanged }: CheckInPanelProps) {
  const [watching, setWatchingState] = useState(() => credentials.isWatching(code));
  const [remembered, setRemembered] = useState(() => getRememberedProfile());
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<ProfileMatch[]>([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [moveFor, setMoveFor] = useState<{ id: string; name: string } | null>(null);
  const [waitingFor, setWaitingFor] = useState<string | null>(null);
  const searchSequence = useRef(0);
  const trimmed = query.trim();

  // A reload while a move or check-in was in flight: find out how it ended.
  useEffect(() => {
    if (self) return;
    const token = credentials.getPendingPlayerToken(code);
    if (!token) return;
    let cancelled = false;
    void checkInApi
      .moveStatus(code, tokenHash(token))
      .then(async ({ status }) => {
        if (cancelled) return;
        if (status === 'approved') {
          credentials.confirmPendingPlayerToken(code);
          await onChanged();
        } else if (status === 'pending') {
          setWaitingFor('your profile');
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [code, self, onChanged]);

  // Search after a pause in typing; only the latest reply is shown.
  useEffect(() => {
    if (trimmed.length < 2 || self || watching) {
      setMatches([]);
      return;
    }
    const sequence = ++searchSequence.current;
    const timer = window.setTimeout(() => {
      setSearching(true);
      void checkInApi
        .searchProfiles(code, trimmed)
        .then(({ profiles }) => {
          if (sequence === searchSequence.current) setMatches(profiles);
        })
        .catch((cause) => {
          if (sequence === searchSequence.current) setError(messageOf(cause, 'Search failed.'));
        })
        .finally(() => {
          if (sequence === searchSequence.current) setSearching(false);
        });
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [code, trimmed, self, watching]);

  const submit = useCallback(
    async (who: CheckInWho, name: string) => {
      setBusy(true);
      setError('');
      setNotice('');
      setMoveFor(null);
      try {
        const token = credentials.ensurePendingPlayerToken(code);
        const { participant } = await checkInApi.checkIn(code, who, tokenHash(token));
        credentials.confirmPendingPlayerToken(code);
        credentials.setWatching(code, false);
        if (participant.profileId) {
          setRememberedProfile({ id: participant.profileId, displayName: participant.displayName });
        }
        await onChanged();
      } catch (cause) {
        if (cause instanceof ApiRequestError && cause.code === 'PROFILE_ALREADY_CHECKED_IN') {
          if ('profileId' in who) setMoveFor({ id: who.profileId, name });
          setError(cause.message);
        } else {
          setError(messageOf(cause, 'Could not check in.'));
        }
      } finally {
        setBusy(false);
      }
    },
    [code, onChanged],
  );

  async function requestMove(profile: { id: string; name: string }) {
    setBusy(true);
    setError('');
    try {
      const token = credentials.ensurePendingPlayerToken(code);
      const result = await checkInApi.requestMove(code, profile.id, tokenHash(token));
      if (result.status === 'approved') {
        credentials.confirmPendingPlayerToken(code);
        await onChanged();
      } else {
        setWaitingFor(profile.name);
      }
    } catch (cause) {
      setError(messageOf(cause, 'Could not ask to move to this phone.'));
    } finally {
      setBusy(false);
    }
  }

  const onMoveApproved = useCallback(async () => {
    setWaitingFor(null);
    await onChanged();
  }, [onChanged]);
  const onMoveEnded = useCallback((message: string) => {
    setWaitingFor(null);
    setNotice(message);
  }, []);

  if (self) return <CheckedIn code={code} self={self} onChanged={onChanged} />;
  if (!open) return null;
  if (waitingFor) {
    return (
      <MoveWaiting
        code={code}
        name={waitingFor}
        onApproved={onMoveApproved}
        onEnded={onMoveEnded}
      />
    );
  }
  if (watching) {
    return (
      <section className="panel check-in watching" aria-label="Watching">
        <p className="muted">You are watching.</p>
        <button
          className="button small"
          onClick={() => {
            credentials.setWatching(code, false);
            setWatchingState(false);
          }}
        >
          Join as a player
        </button>
      </section>
    );
  }

  return (
    <section className="panel stack check-in" aria-labelledby="check-in-heading">
      <div>
        <div className="eyebrow">Check in</div>
        <h2 id="check-in-heading">Who are you?</h2>
      </div>
      {remembered && !trimmed && (
        <div className="stack">
          <p>Welcome back, {remembered.displayName}!</p>
          <button
            className="button"
            disabled={busy}
            onClick={() => void submit({ profileId: remembered.id }, remembered.displayName)}
          >
            Check in as {remembered.displayName}
          </button>
          <button
            className="button secondary small"
            disabled={busy}
            onClick={() => {
              setRememberedProfile(null);
              setRemembered(null);
            }}
          >
            Not {remembered.displayName}?
          </button>
        </div>
      )}
      <label className="field-label" htmlFor="check-in-name">
        Your name
      </label>
      <input
        id="check-in-name"
        className="field"
        maxLength={40}
        autoComplete="off"
        value={query}
        disabled={busy}
        onChange={(event) => {
          setQuery(event.target.value);
          setError('');
          setMoveFor(null);
        }}
        placeholder="Start typing your name"
      />
      {notice && <p className="muted">{notice}</p>}
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {moveFor && (
        <button className="button" disabled={busy} onClick={() => void requestMove(moveFor)}>
          This is me, move me to this phone
        </button>
      )}
      {trimmed.length >= 2 && (
        <ul className="profile-matches" aria-label="Matching profiles" aria-busy={searching}>
          {matches.map((profile) => (
            <li key={profile.id}>
              <div>
                <strong>{profile.displayName}</strong>
                <div className="muted small-text">{describeHistory(profile)}</div>
              </div>
              {profile.status === 'available' && (
                <button
                  className="button small"
                  disabled={busy}
                  aria-label={`Check in as ${profile.displayName}`}
                  onClick={() => void submit({ profileId: profile.id }, profile.displayName)}
                >
                  That&apos;s me
                </button>
              )}
              {profile.status === 'checked_in' && (
                <button
                  className="button secondary small"
                  disabled={busy}
                  aria-label={`${profile.displayName} is already checked in: move to this phone`}
                  onClick={() => void requestMove({ id: profile.id, name: profile.displayName })}
                >
                  Already checked in · This is me, move me to this phone
                </button>
              )}
              {profile.status === 'removed' && (
                <span className="muted small-text">Removed by the admin</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {trimmed.length >= 1 && (
        <button
          className="button secondary"
          disabled={busy}
          onClick={() => void submit({ displayName: trimmed }, trimmed)}
        >
          I&apos;m new: check in as “{trimmed}”
        </button>
      )}
      <button
        className="button secondary small"
        disabled={busy}
        onClick={() => {
          credentials.setWatching(code, true);
          setWatchingState(true);
        }}
      >
        Just watching
      </button>
    </section>
  );
}
