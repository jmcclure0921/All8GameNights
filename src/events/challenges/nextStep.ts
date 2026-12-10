// The one sentence at the top of a player's phone: the next thing for them to do, from
// their own challenge, the ones they are on, and why a Start is unavailable.
import { allChallenges, equipmentName, nameOf, onSides, timeUp } from './shared';
import type { Challenge, ChallengesView } from './types';

function ownWaiting(view: ChallengesView, own: Challenge, me: string): string {
  const block = own.block;
  const matched = own.side > 0;
  if (block) {
    switch (block.kind) {
      case 'closed':
        return 'Read your challenge. Play opens soon.';
      case 'equipment': {
        const who = block.holders.map((id) => nameOf(view, id)).join(' and ');
        const what = equipmentName(view, block.key);
        return who
          ? `Wait for the ${what}: ${who} ${block.holders.length > 1 ? 'are' : 'is'} on it.`
          : `The ${what} is unavailable. The host can help.`;
      }
      case 'busy':
        return block.participantId === me
          ? 'Finish the game you are in first.'
          : `Wait for ${nameOf(view, block.participantId)}: they are on another clock.`;
      case 'sides':
        if (own.side > 1 && own.partners.length < own.side - 1) {
          return `Choose ${own.side - 1 === 1 ? 'a partner' : `${own.side - 1} partners`} from your team.`;
        }
        return 'Waiting for opponents to be named.';
      case 'notReady':
        return 'Tap Ready when your side is set.';
      case 'unplayable':
        return 'Your challenge cannot be played now. The host will replace it.';
    }
  }
  if (matched) {
    const first = own.opponents[0];
    const names = own.opponents.map((id) => nameOf(view, id)).join(' or ');
    return own.phase === 'between'
      ? `Next game: find ${names}. ${nameOf(view, first)} starts the clock.`
      : `Find ${names}. ${own.opponents.length > 1 ? 'They start' : `${nameOf(view, first)} starts`} the clock.`;
  }
  return own.phase === 'between'
    ? 'Start your next attempt when you are ready.'
    : 'Your challenge is free to play: tap Start.';
}

export function nextStep(view: ChallengesView, me: string, now: number): string {
  const all = allChallenges(view);
  const own = all.find((challenge) => challenge.holder === me) ?? null;
  const asked = view.swaps.find((swap) => swap.to === me);
  if (asked)
    return `${nameOf(view, asked.from)} wants to swap challenges. Accept or decline below.`;

  const mine = all.filter((challenge) => onSides(challenge, me));
  const running = mine.find((challenge) => challenge.phase === 'running');
  if (running) {
    const up = timeUp(running, now);
    if (running.holder === me) {
      return up
        ? 'Time ran out. Tap Done, then record how it went.'
        : 'Your clock is running. Tap Done when you finish.';
    }
    return `You are playing in ${nameOf(view, running.holder)}’s challenge. Tap Done when it ends.`;
  }
  const paused = mine.find((challenge) => challenge.phase === 'paused');
  if (paused) return 'The host has paused the clock.';
  for (const challenge of mine) {
    if (challenge.phase === 'disputed') return 'The two sides disagree. The host will settle it.';
    if (challenge.endPass && challenge.opponents.includes(me)) {
      return `${nameOf(view, challenge.holder)} wants to end as a pass. Agree or not below.`;
    }
    if (challenge.phase !== 'stopped') continue;
    if (challenge.side === 0 && challenge.holder === me) return 'Say whether you passed.';
    if (challenge.side > 0 && (challenge.holder === me || challenge.opponents.includes(me))) {
      return challenge.answers[me]
        ? 'Waiting for the other side to say who won.'
        : challenge.holder === me
          ? 'Say who won.'
          : `Say who won ${nameOf(view, challenge.holder)}’s game.`;
    }
  }
  const toStart = all.find(
    (challenge) =>
      challenge.opponents.includes(me) &&
      (challenge.phase === 'waiting' || challenge.phase === 'between') &&
      !challenge.block,
  );
  if (toStart) return `${nameOf(view, toStart.holder)} is ready: start their clock.`;
  if (!own) {
    return view.without.includes(me)
      ? 'There is no challenge for you yet. The host will deal one.'
      : 'You are not playing in this event.';
  }
  if (own.phase === 'done')
    return own.result?.passed
      ? 'You passed. Cheer on the others.'
      : 'You have played. Cheer on the others.';
  if (own.phase === 'withdrawn') return 'You are sitting this one out.';
  if (own.phase === 'stopped') return 'Waiting for a result.';
  return ownWaiting(view, own, me);
}
