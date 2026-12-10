# Data Model: Challenges Event

No tables are added. These are the JSON shapes the plugin stores through the platform. Times in `state` are whole milliseconds on the server clock, which keeps state small; deadlines are stored, not durations, except the time left on a paused clock.

## Library item (`library_items.data`)

```ts
type Item = EquipmentItem | ChallengeItem;

interface EquipmentItem {
  type: 'equipment';
  name: string; // 1-40 chars
}

interface ChallengeItem {
  type: 'challenge';
  name: string; // 1-100 chars
  instructions: string; // 0-300 chars
  form: 'solo' | 'matched';
  sideSize: number | null; // matched: 1-8; solo: null
  equipment: string[]; // equipment names, 0-8, no repeats
  attempts: number; // 1-9, default 1
  passesNeeded: number; // 1..attempts; default 1 (solo) or more than half (matched)
  timeLimitSeconds: number | null; // 5-3600; null = the event's default
}
```

**Keys.** A name's key is the name lower-cased with all spacing removed. Challenge names and equipment names are compared by key.

**The equipment list** is derived, never stored: the names of equipment items that are not archived, plus every equipment name any challenge refers to, retired challenges included. An equipment item is needed only for a name no challenge uses yet.

**Rules** (in `validateItem(input, { existing, previous })`):

- An item's `type` cannot change on edit. Input with no `type` and the paste columns is a pasted challenge.
- Equipment: the name is trimmed and inner spacing collapsed. Refused when another equipment item that is not archived has the same key.
- Challenge: lengths and ranges as above. Refused when another challenge in `existing` has the same name key, archived ones included (FR-003). Nothing is locked once a challenge has been played (FR-004).
- Each equipment name on a challenge is trimmed, de-duplicated by key, and given the spelling already in the equipment list when its key is there. A name not in the list is accepted and thereby joins it.
- Removing equipment is the platform's ordinary archive or delete of the equipment item. If a challenge still names it, the name stays in the list, so a needed name cannot be removed (FR-002).
- Renaming: `LibraryView` sends one `updateMany` holding the equipment item, if there is one, and every challenge that names it, each with the new spelling. Renaming onto a name already in the list is offered as a merge and rewrites only the challenges.

**Paste** (`importColumns`): `name`, `form`, `time`, `attempts`, `equipment`, `instructions`, separated by a vertical bar; the last column takes the rest of the line.

| Column         | Accepted                                                                                                       |
| -------------- | -------------------------------------------------------------------------------------------------------------- |
| `form`         | blank or `solo`; `NvN` with the same number, 1 to 8, on each side (`1v1`, `2v2`)                               |
| `time`         | blank (event default); seconds (`90`); minutes and seconds (`1:30`); 5 seconds to 60 minutes                   |
| `attempts`     | blank (one attempt); `3` (three attempts, default passes needed); `2 of 3` (three attempts, two passes needed) |
| `equipment`    | blank, or names separated by commas                                                                            |
| `instructions` | up to 300 characters                                                                                           |

`describeItem`: a challenge is its name with its form, such as `Mirror Match (1v1)`; equipment is `Equipment: Console`.

**Carry-over** (`016_challenges_library.sql`): for each row of the retired `challenges` table, insert a `challenges`-type library item unless one with the same name key exists: `type: 'challenge'`, the row's name, its instructions cut to 300 characters, `form: 'matched'` with `sideSize: 1` for "Mirror Match" and `solo` for the rest, no equipment, one attempt, one pass needed, no time limit; archived when the row was disabled. The old tables are read and left as they are.

## Config (`events.config`)

```ts
interface Config {
  passPoints: number; // default 100; whole number 0-10,000
  teamBonus: number; // default 100; whole number 0-10,000
  defaultTimeLimitSeconds: number; // default 60; 5-3600
}
```

## Setup (`events.setup`)

```ts
interface Setup {
  equipment: Record<string, { available: boolean; count: number }>; // by equipment key; count 1-9
  leftOut: string[]; // challenge item ids
  newFirst: boolean; // "Use new ones first"; default false
  // Written by validate at Start; null before.
  equipmentList: { key: string; name: string; count: number }[] | null; // equipment on hand
  pool: PoolChallenge[] | null; // every playable challenge, in deal order; at most 150
}

interface PoolChallenge {
  itemId: string;
  name: string;
  instructions: string;
  form: 'solo' | 'matched';
  sideSize: number | null;
  equipment: string[]; // equipment keys
  attempts: number;
  passesNeeded: number;
  timeLimitSeconds: number | null;
}
```

**`initial(config)`**: no equipment entries, nothing left out, `newFirst` false, `equipmentList` and `pool` null. An equipment key with no entry is available with a count of one, so the event starts with no setup and equipment added to the library later is on hand by default.

**`validate`, phase `'save'`**: checks shapes; drops `leftOut` ids and equipment keys that are no longer in the library and reports each in `changes`; clears `equipmentList` and `pool`.

**`validate`, phase `'start'`**: the same pruning, then:

1. `equipmentList` = every name in the derived equipment list that is available, with its count.
2. Playable = challenges that are not archived, not left out, and whose every equipment key is in `equipmentList` (FR-010).
3. None playable: throw `EventError('SETUP_INCOMPLETE', 'No challenges are available. Add challenges to the library, or tick more equipment.')` (FR-014).
4. Order: shuffled with `random()`. With `newFirst`, never-played entries (empty `usage`) first, shuffled, then the rest by latest `usage[].usedAt`, oldest first (FR-012).
5. More than 150 playable: keep the first 150 in that order and say so in `changes`.

**`incomplete(setup)`**: always `null`. It cannot see the library, so the empty-library refusal is made by `validate` at Start.

`setup` reaches only the host's device. No screen renders `pool`, and `view` exposes a pool entry only once it is dealt (FR-045).

## State (`events.state`)

```ts
interface State {
  open: boolean; // false until the host opens play
  lastCall: boolean;
  finishAnyway: boolean; // host has confirmed finishing with challenges outstanding
  deck: number[]; // positions in setup.pool not yet dealt in this pass, in deal order; never projected
  challenges: Record<string, Challenge>; // by holder's participant id
  equipment: Record<string, { name: string; count: number; holds: string[] }>; // by key; holds = holders with one unit
  swaps: { from: string; to: string; at: number }[]; // pending requests
  oppCount: Record<string, number>; // times each player is or has been named an opponent
  usedItemIds: string[]; // challenges whose clock was started or whose result was recorded
  log: LogLine[]; // newest last; at most 20
}

interface Challenge {
  itemId: string;
  equipment: string[]; // keys
  side: number; // 0 = solo; otherwise players per side
  attempts: number;
  passesNeeded: number;
  timeLimitMs: number; // the challenge's own or the event default; the host may change it while waiting
  phase:
    | 'waiting'
    | 'running'
    | 'paused'
    | 'stopped'
    | 'disputed'
    | 'between'
    | 'done'
    | 'withdrawn';
  since: number; // when the phase last changed
  clock:
    | { deadline: number; pausedLeftMs: number | null } // running or paused (deadline ignored while paused)
    | { elapsedMs: number; timedOut: boolean } // stopped or disputed: awaiting this attempt's outcome
    | null;
  played: { passed: boolean | null; ms: number; timedOut: boolean }[]; // finished attempts; null = cut short
  result: {
    passed: boolean;
    ms: number;
    timedOut: boolean;
    early: boolean;
    byHost: boolean;
  } | null;
  // Matched only
  oppTeam: string | null;
  opponents: string[]; // participant ids, all on oppTeam
  partners: string[]; // holder's teammates
  readyAt: number | null;
  answers: Record<string, { winner: 'holder' | 'opponents' | 'draw'; at: number }>; // current attempt, by participant
  endPass: { at: number } | null; // the holder has asked to end as a pass; awaiting an opponent
  // Last undoable tap by a player
  undo: {
    by: string;
    at: number;
    kind: 'start' | 'done' | 'outcome' | 'end';
    prev: Pick<
      Challenge,
      'phase' | 'since' | 'clock' | 'played' | 'result' | 'answers' | 'endPass'
    >;
  } | null;
}

interface LogLine {
  at: number;
  type: 'result' | 'host';
  holder: string | null;
  what: string; // e.g. 'pass', 'fail', 'resultChanged', 'settled', 'reset', 'timeLimit', 'opponents', 'equipmentFreed'
  detail?: string;
}
```

Names and instructions are read from `setup.pool` by `itemId`; `state` holds none.

### Phases of one challenge

| Phase       | Meaning                                                         | Leaves by                                                                |
| ----------- | --------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `waiting`   | Not started. May be swapped, replaced, have its sides changed.  | `start`; host `setResult`; `sitOut`                                      |
| `running`   | A clock is running to `clock.deadline`.                         | `done`; the deadline passing; host `pause`, `reset`; `end`               |
| `paused`    | The host paused the clock. Done is unavailable.                 | host `resume`, `reset`                                                   |
| `stopped`   | The attempt's clock stopped or ran out; its outcome is awaited. | `outcome` (solo); matching `answer`s (matched); differing answers; `end` |
| `disputed`  | The holder and the opponents who answered disagree.             | host `outcome` or `setResult`; an answer withdrawn within its 15 seconds |
| `between`   | An attempt was recorded and the challenge is not decided.       | `start` (next attempt); `end`                                            |
| `done`      | Final result recorded. Equipment released.                      | host `setResult` (stays `done`), host `reset`; undo of the deciding tap  |
| `withdrawn` | A late joiner chose to sit out. No result; nothing to play.     | host `replace`                                                           |

A player the deal could find nothing playable for has no entry in `challenges` and is flagged to the host.

### Rules

- **Dealing** (`init`, `addPlayer`; FR-011 to FR-013, FR-028). Players are taken in an order shuffled with `ctx.random()`. Each receives the first entry in `deck` that is playable for them: a matched challenge is playable when the holder's own team has at least `side` members present and at least one other team has too. When `deck` holds nothing playable for a player, a new pass is opened for that player over the whole pool in the same order, preferring an entry no teammate holds. `addPlayer` for someone who already has a challenge (a player returning from away) deals nothing.
- **Opponents** (FR-019). One team is chosen at random among other teams with at least `side` members present; its members with the lowest `oppCount` are taken, ties broken at random. `oppCount` rises when a player is named and falls when they are replaced before the clock starts.
- **Sides**. Partners are `side - 1` teammates of the holder; opponents are `side` members of one team other than the holder's. Sides can change only while `waiting`; any change clears `readyAt`. A swap keeps `oppTeam` and `opponents` and clears `partners` (FR-038).
- **Start** (FR-015, FR-017, FR-025, FR-030, FR-031). Refused, with the reason, unless: play is open; the phase is `waiting` or `between`; for a matched challenge both sides are full and `readyAt` is set; nobody on either side is on another `running` or `paused` clock; and every equipment key not already held has `holds.length < count`. Then one unit of each is claimed, `clock.deadline = now + timeLimitMs`, swap requests involving the holder lapse, and the item id joins `usedItemIds`.
- **Expiry** (FR-032). At the start of every `reduce` call, including `@wake`, each `running` clock with `deadline <= ctx.now` becomes `stopped` with `{ elapsedMs: timeLimitMs, timedOut: true }` and `since = deadline`. No outcome is recorded. `wakeAt` is the earliest `deadline` among `running` clocks, or null.
- **Outcome** (FR-033, FR-057). Recording an attempt appends to `played`. With `p` passes and `r` attempts left: `p >= passesNeeded` is a pass; `p + r < passesNeeded` is a fail; otherwise `between`. A decided challenge gets `result` with `ms` the sum over `played` and `timedOut` taken from the last attempt, releases its equipment, and becomes `done`.
- **Matched answers** (FR-026, FR-027). Only the holder and the opponents answer. When the holder and at least one opponent have answered: any opponent answer equal to the holder's records the attempt (`holder` is a pass; `opponents` and `draw` are fails); otherwise the phase is `disputed`.
- **Ending early** (FR-059). Solo, or matched as a fail: immediate; a running clock is stopped and its attempt added to `played` with `passed: null`. Matched as a pass: sets `endPass`; an opponent's agreement records it, a refusal clears it, and play continues meanwhile.
- **Undo** (FR-034, FR-060). `undo` restores `prev` when sent by `undo.by` within 15,000 ms of `undo.at`; a restored running clock keeps its original deadline. Equipment follows: released if the challenge was `waiting` before, claimed again if it was holding and a unit is free. An undone first Start removes the item id from `usedItemIds`. An answer can be withdrawn by its author within 15,000 ms of its own `at`; a result or dispute that rested on it is cleared. Any later tap on the challenge replaces `undo`.
- **Leaving** (`removePlayer`). The leaver's own challenge is kept as it is; a running clock keeps running. In every `waiting` challenge where they are an opponent, a replacement is drawn from the same team, or a new team when it can no longer field the side; where they are a partner, they are dropped and `readyAt` cleared (FR-023).

### Size

Per dealt challenge: about 300 bytes of fixed fields, 39 bytes per partner or opponent, 50 bytes per finished attempt. With 40 players:

| Case                                                       | `challenges` | Whole state |
| ---------------------------------------------------------- | ------------ | ----------- |
| Typical: mostly solo and 1v1, one attempt                  | about 16 KB  | about 22 KB |
| Heavy: every challenge 2v2 with three games                | about 24 KB  | about 30 KB |
| Extreme: every challenge 8v8 with nine games, all finished | about 55 KB  | about 62 KB |

The rest is `oppCount` and `usedItemIds` (under 2 KB each), `log` (about 2 KB), `equipment`, and `deck` (numbers, under 1 KB). A unit test builds the heavy and extreme cases and asserts they serialize under 64 KB. `setup.pool` is not counted against state: about 450 bytes per challenge, about 70 KB at the cap of 150.

## Results (`events.results`)

For each roster player, including those who left:

- `own` = their challenge has a `result`; `mates` = their teammates' challenges that have a `result`, `k` of them passed.
- `points` = (`own` passed ? `passPoints` : 0) + (`mates` > 0 ? `Math.round(teamBonus * k / mates)` : 0).
- `possible` = (`own` ? `passPoints` : 0) + (`mates` > 0 ? `teamBonus` : 0).
- `players[participantId] = { points, possible }` only when `possible > 0` (FR-051). A challenge with no result earns nothing and is left out of every count.

`teams[teamId]` = the whole percentage of the team's recorded challenges that were passed (0 when none are recorded). Ranking and "level" compare the exact fractions, not the percentages.

`usedItemIds` = `state.usedItemIds`; the same list is returned by `usedItemIds(state)` at cancel (FR-054). `unresolved` is never returned (`ties: 'self'`).

```ts
interface Recap {
  players: {
    participantId: string;
    name: string;
    teamId: string;
    challenge: string;
    passed: boolean | null;
    ms: number | null;
    timedOut: boolean;
    points: number | null;
  }[];
  teams: { teamId: string; name: string; passed: number; recorded: number }[]; // ranked; level teams adjacent
  best: string[]; // team ids with the highest share; empty when nothing was recorded
  fastest: { participantId: string; name: string; challenge: string; ms: number } | null; // lowest total time among passes that had a clock
}
```

The recap carries names because `ResultsView` receives only the event summary and the recap.
