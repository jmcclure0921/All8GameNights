# Data Model: Quiz Board Event

No tables are added. These are the JSON shapes the plugin stores through the platform.

## Library item (`library_items.data`)

```ts
interface QuestionItem {
  category: string; // 1-24 chars; matched ignoring case and spacing
  level: 1 | 2 | 3 | 4 | 5 | 'final'; // shown as "difficulty" in the library
  question: string; // 1-200 chars
  answer: string; // 1-80 chars
  media?: { fileId: string; kind: 'image' | 'audio' | 'video' };
  answerImage?: { fileId: string };
}
```

**Rules** (in `validateItem`): text key = lower-cased text with spacing and punctuation removed. A new item without media is refused when another item without media has the same text key. An item with media is refused when another item uses the same file (by `fileId`; the platform de-duplicates uploads). When `previous.used` is true, only `category` may change. Import columns: `category`, `level`, `question`, `answer`.

## Config (`events.config`)

```ts
interface Config {
  placePoints: [number, number, number]; // default [150, 100, 50]; each 0-10,000; non-increasing
}
```

## Setup (`events.setup`)

```ts
interface Setup {
  rounds: {
    categories: { name: string; squares: Square[] }[]; // 3-6 categories, 5 squares each (level 1..5)
    wagerCount: 0 | 1 | 2;
    wagerSquares: [number, number][]; // [categoryIndex, level]; filled at Start if short
  }[]; // 1-5
  final: {
    on: boolean;
    square: Square | null;
    guaranteedStake: number | null; // null = top value of the last round
    wagersOn: 'phones' | 'inPerson';
    answersOn: 'phones' | 'inPerson';
  };
}

interface Square {
  itemId: string;
  question: string;
  answer: string;
  media?: QuestionItem['media'];
  answerImage?: QuestionItem['answerImage'];
}
```

**Incomplete when**: any round has fewer than three categories or an undrawn square; a category repeats across rounds; `final.on` with no square.

## State (`events.state`)

```ts
interface State {
  phase: 'check' | 'board' | 'question' | 'wager' | 'roundChange' | 'final' | 'done';
  round: number; // 0-based
  scores: Record<string, number>; // by team id, never below 0
  picking: string | null; // team id
  done: Record<string, 'right' | 'nobody' | 'wager'>; // key "round:category:level"
  checkBuzzed: string[]; // team ids, buzzer check
  usedItemIds: string[];
  muted: boolean;
  preview: SquareRef | null; // host only
  lastQuestion: State['question']; // kept after continue so its rulings can be undone until the next show
  question: {
    ref: SquareRef;
    stage: 'shown' | 'open' | 'closed' | 'rerule'; // rerule: a closing ruling was undone; buzzers stay closed
    buzzes: { teamId: string; participantId: string | null; byHost: boolean }[];
    rulings: { teamId: string | null; kind: 'right' | 'wrong' | 'nobody'; delta: number }[];
    media: { playing: boolean; startedAt: string | null; offset: number } | null;
  } | null;
  wager: {
    ref: SquareRef;
    stage: 'category' | 'team' | 'stake' | 'question' | 'result';
    teamId: string | null;
    stake: number | null;
    ruling: { kind: 'right' | 'wrong'; delta: number } | null;
  } | null;
  final: {
    stage: 'settings' | 'wagers' | 'answers' | 'reveal' | 'done';
    guaranteedStake: number;
    wagersOn: 'phones' | 'inPerson';
    answersOn: 'phones' | 'inPerson';
    entries: Record<
      string,
      {
        wager: number | null;
        wagerLocked: boolean;
        answer: string;
        answerLocked: boolean;
        lastEditedBy: string | null;
      }
    >;
    deadline: string | null; // "last 20 seconds"
    order: string[]; // team ids, lowest score first, fixed when reveal begins
    index: number;
    step: 'answer' | 'ruling' | 'result';
    rulings: Record<string, { kind: 'right' | 'wrong'; delta: number }>;
  } | null;
  adjustments: { teamId: string; delta: number }[];
  stats: {
    firstBuzzes: Record<string, number>;
    steals: Record<string, number>;
    biggestStake: { teamId: string; stake: number } | null;
  };
}

type SquareRef = { round: number; category: number; level: number };
```

Question content is read from `setup` by `SquareRef`; `state` holds none, which keeps it small.

## Results (`events.results`)

`players[participantId] = { points: placePoints[place] or 0, possible: placePoints[0] }`; `teams[teamId]` = game score; `usedItemIds`; `unresolved` = groups of team ids level on a scoring place with a score above zero.
