// Quiz Board against the real stack: what each role can see at each phase, one buzz order
// under a burst of presses from many phones, and used and unused marking through finish and
// cancel. Every question here is original sample text made up for the test.
import { describe, expect, it } from 'vitest';
import {
  createEvent,
  eventAction,
  eventRoute,
  eventView,
  hashToken,
  invoke,
  newDeviceId,
  newToken,
  snapshot,
  tournamentWithPlayers,
  type CheckedInPlayer,
} from './helpers';
import { functionsConfigured, integrationEnvironment } from './setup';

type ErrorBody = { error?: { code: string; message: string } };
type Credentials = { adminToken: string } | { playerToken: string } | Record<string, never>;

interface QuizData {
  category: string;
  level: number | 'final';
  question: string;
  answer: string;
}

interface LibraryItem {
  id: string;
  data: QuizData;
  used: boolean;
}

interface View {
  role: string;
  phase: string;
  teams: { id: string; name: string; score: number }[];
  picking: string | null;
  myTeamId?: string | null;
  question: {
    stage: string;
    text: string;
    answer: string | null;
    buzzes: { teamId: string }[];
  } | null;
  final: { stage: string; text: string | null; answer: string | null } | null;
  host?: { boards: { squares: { itemId: string; wager: boolean }[][] }[] };
}

const unique = () => newDeviceId().slice(0, 8);

async function libraryToken() {
  const token = newToken();
  const opened = await invoke<{ scope: string }>('library/session', {
    method: 'POST',
    body: { pin: integrationEnvironment.organiserPin, tokenHash: hashToken(token) },
  });
  expect(opened.status).toBe(201);
  return token;
}

async function libraryItems(token: string) {
  const listed = await invoke<{ items: LibraryItem[] }>('library/quiz-board/items', {
    libraryToken: token,
  });
  expect(listed.status).toBe(200);
  return new Map(listed.body.items.map((item) => [item.id, item]));
}

/** Adds three playable categories and a final question with run-unique original text. */
async function addQuestions(token: string) {
  const tag = unique();
  const categories = ['Rivers', 'Planets', 'Bakes'].map((name) => `${name} ${tag}`);
  const items: (QuizData & { id: string })[] = [];
  const add = async (data: QuizData) => {
    const added = await invoke<{ item: LibraryItem } & ErrorBody>('library/quiz-board/items', {
      method: 'POST',
      libraryToken: token,
      body: { data },
    });
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    items.push({ ...data, id: added.body.item.id });
  };
  for (const category of categories) {
    for (const level of [1, 2, 3, 4, 5]) {
      await add({
        category,
        level,
        question: `Sample ${category} question at difficulty ${level}`,
        answer: `Answer ${tag} ${category.split(' ')[0]} ${level}`,
      });
    }
  }
  await add({
    category: `Final ${tag}`,
    level: 'final',
    question: `Sample final question ${tag}`,
    answer: `Final answer ${tag}`,
  });
  return { categories, items, final: items[items.length - 1] };
}

/** Creates, sets up, starts and forms teams for a Quiz Board event. */
async function startQuiz(
  tournament: { spectatorCode: string; adminToken: string; players: CheckedInPlayer[] },
  questions: Awaited<ReturnType<typeof addQuestions>>,
  options: { teamCount: number; wagerCount: 0 | 1; finalOn: boolean; title: string },
) {
  const code = tournament.spectatorCode;
  const host = { adminToken: tournament.adminToken };
  const created = await createEvent(code, tournament.adminToken, {
    typeKey: 'quiz-board',
    title: options.title,
    config: { placePoints: [150, 100, 50] },
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const eventId = created.body.event.id;
  const saved = await eventRoute<{ incomplete: string | null }>(code, eventId, 'setup', host, {
    setup: {
      rounds: [
        {
          categories: questions.categories.map((name) => ({ name, squares: [] })),
          wagerCount: options.wagerCount,
          wagerSquares: [],
        },
      ],
      final: options.finalOn ? { on: true, itemId: questions.final.id } : { on: false },
    },
  });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  expect(saved.body.incomplete).toBeNull();

  const assignments = Object.fromEntries(
    tournament.players.map((player, index) => [player.participantId, index % options.teamCount]),
  );
  const started = await eventRoute(code, eventId, 'start', host, {
    teamCount: options.teamCount,
    placement: 'assigned',
    assignments,
  });
  expect(started.status, JSON.stringify(started.body)).toBe(200);
  const confirmed = await eventRoute<{ stage: string }>(code, eventId, 'teams/confirm', host);
  expect(confirmed.status).toBe(200);
  if (confirmed.body.stage === 'naming') {
    expect((await eventRoute(code, eventId, 'naming/close', host)).status).toBe(200);
  }
  const begun = await eventRoute(code, eventId, 'begin', host);
  expect(begun.status, JSON.stringify(begun.body)).toBe(200);
  return eventId;
}

async function viewOf(code: string, eventId: string, credentials: Credentials) {
  const result = await eventView(code, eventId, credentials);
  expect(result.status).toBe(200);
  return result.body.view as unknown as View;
}

function hostAct(code: string, eventId: string, adminToken: string, type: string, payload = {}) {
  return eventAction(code, eventId, { adminToken }, { type, payload }).then((result) => {
    expect(result.status, `${type}: ${JSON.stringify(result.body)}`).toBe(200);
    return result.body.view as unknown as View;
  });
}

describe.skipIf(!functionsConfigured)('quiz board', () => {
  it('shows each role only what it may see at every phase, and marks items used as shown', async () => {
    const token = await libraryToken();
    const questions = await addQuestions(token);
    const tournament = await tournamentWithPlayers(4, 'Quizzer', { teamMode: 'random' });
    const code = tournament.spectatorCode;
    const admin = tournament.adminToken;
    const [p1, p2, p3, p4] = tournament.players;
    const eventId = await startQuiz(tournament, questions, {
      teamCount: 2,
      wagerCount: 1,
      finalOn: true,
      title: 'Quiz night',
    });
    const host = { adminToken: admin };
    const answers = questions.items.map((item) => item.answer);
    const texts = questions.items.map((item) => item.question);

    /** Public and player views never carry host data, unshown questions, or answers. */
    async function expectSecret(allowedText: string[] = [], allowedAnswers: string[] = []) {
      const audiences: Credentials[] = [
        {},
        ...tournament.players.map((p) => ({ playerToken: p.token })),
      ];
      for (const credentials of audiences) {
        const view = await viewOf(code, eventId, credentials);
        const json = JSON.stringify(view);
        expect(view.host).toBeUndefined();
        expect(json).not.toContain('"wager":true');
        expect(json).not.toContain('itemId');
        for (const answer of answers) {
          if (!allowedAnswers.includes(answer)) expect(json).not.toContain(answer);
        }
        for (const text of texts) {
          if (!allowedText.includes(text)) expect(json).not.toContain(text);
        }
      }
    }

    // The buzzer check, then the board: nothing secret anywhere but the host's view.
    let hostView = await viewOf(code, eventId, host);
    expect(hostView.phase).toBe('check');
    expect(hostView.host?.boards[0].squares).toHaveLength(3);
    await expectSecret();
    const checkBuzz = await eventAction(code, eventId, { playerToken: p1.token }, { type: 'buzz' });
    expect(checkBuzz.status).toBe(200);
    hostView = await hostAct(code, eventId, admin, 'startRound');
    expect(hostView.phase).toBe('board');
    await expectSecret();
    const before = await libraryItems(token);
    expect(questions.items.every((item) => before.get(item.id)?.used === false)).toBe(true);

    // The host previews a square that is not a wager square: still hidden from everyone else.
    const squares = hostView.host!.boards[0].squares;
    const category = 0;
    let level = 1;
    if (squares[category][level - 1].wager) level = 2;
    const chosen = squares[category][level - 1];
    const item = questions.items.find((entry) => entry.id === chosen.itemId)!;
    await hostAct(code, eventId, admin, 'preview', { category, level });
    await expectSecret();

    // Shown: the question appears for all, its answer does not, and the item is used at once.
    await hostAct(code, eventId, admin, 'show');
    await expectSecret([item.question]);
    expect((await libraryItems(token)).get(item.id)?.used).toBe(true);
    await hostAct(code, eventId, admin, 'openBuzzers');
    const buzzed = await eventAction(code, eventId, { playerToken: p2.token }, { type: 'buzz' });
    expect(buzzed.status).toBe(200);
    const byHost = await eventAction(code, eventId, host, { type: 'buzz' });
    expect(byHost.status).toBe(403);
    expect(byHost.body).toMatchObject({ error: { code: 'ACTION_NOT_ALLOWED' } });
    const p2Team = (await viewOf(code, eventId, { playerToken: p2.token })).myTeamId;
    expect(p2Team).toBeTruthy();
    const p1Team = (await viewOf(code, eventId, { playerToken: p1.token })).myTeamId;
    expect(p1Team).not.toBe(p2Team);
    await expectSecret([item.question]);

    // Ruled right: the answer is shown to everyone now, and nothing else is.
    hostView = await hostAct(code, eventId, admin, 'rule', { kind: 'right' });
    expect(hostView.teams.find((team) => team.id === p2Team)?.score).toBe(100 * level);
    const publicView = await viewOf(code, eventId, {});
    expect(publicView.question?.answer).toBe(item.answer);
    await expectSecret([item.question], [item.answer]);
    const byPlayer = await eventAction(
      code,
      eventId,
      { playerToken: p1.token },
      { type: 'continue' },
    );
    expect(byPlayer.status).toBe(403);
    hostView = await hostAct(code, eventId, admin, 'continue');
    expect(hostView.phase).toBe('board');

    // The final: wagers and answers stay with their own team until the reveal.
    hostView = await hostAct(code, eventId, admin, 'finalStart');
    expect(hostView.phase).toBe('final');
    await hostAct(code, eventId, admin, 'finalAdvance');
    await expectSecret([item.question], [item.answer]);
    for (const [player, wager] of [
      [p1, 100],
      [p2, 300],
    ] as const) {
      const sent = await eventAction(
        code,
        eventId,
        { playerToken: player.token },
        { type: 'finalWager', payload: { wager } },
      );
      expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    }
    const otherTeamWager = JSON.stringify(await viewOf(code, eventId, { playerToken: p1.token }));
    expect(otherTeamWager).toContain('"wager":100');
    expect(otherTeamWager).not.toContain('"wager":300');
    expect(JSON.stringify(await viewOf(code, eventId, {}))).not.toContain('"wager":300');

    await hostAct(code, eventId, admin, 'finalAdvance');
    expect((await libraryItems(token)).get(questions.final.id)?.used).toBe(true);
    const finalText = questions.final.question;
    expect((await viewOf(code, eventId, {})).final?.text).toBe(finalText);
    const secretAnswer = `Typed answer ${unique()}`;
    const typed = await eventAction(
      code,
      eventId,
      { playerToken: p3.token },
      { type: 'finalAnswer', payload: { answer: secretAnswer } },
    );
    expect(typed.status).toBe(200);
    // p3 shares a team with p1; p4 shares one with p2.
    expect(JSON.stringify(await viewOf(code, eventId, { playerToken: p1.token }))).toContain(
      secretAnswer,
    );
    expect(JSON.stringify(await viewOf(code, eventId, { playerToken: p4.token }))).not.toContain(
      secretAnswer,
    );
    expect(JSON.stringify(await viewOf(code, eventId, {}))).not.toContain(secretAnswer);
    await expectSecret([item.question, finalText], [item.answer]);

    // The reveal goes lowest score first and shows each answer as it comes.
    hostView = await hostAct(code, eventId, admin, 'finalAdvance');
    const reveal = hostView.final as unknown as { order: string[] };
    expect(reveal.order).toEqual([p1Team, p2Team]);
    await hostAct(code, eventId, admin, 'finalNext', { kind: 'right' });
    expect(JSON.stringify(await viewOf(code, eventId, {}))).toContain(secretAnswer);
    await hostAct(code, eventId, admin, 'finalNext');
    await hostAct(code, eventId, admin, 'finalNext');
    await hostAct(code, eventId, admin, 'finalNext', { kind: 'wrong' });
    await hostAct(code, eventId, admin, 'finalNext');
    hostView = await hostAct(code, eventId, admin, 'finalNext');
    expect(hostView.phase).toBe('done');
    expect(Object.fromEntries(hostView.teams.map((team) => [team.id, team.score]))).toEqual({
      [p1Team!]: 100,
      [p2Team!]: Math.max(0, 100 * level - 300),
    });
    const doneView = await viewOf(code, eventId, {});
    expect(doneView.final?.answer).toBe(questions.final.answer);

    const finished = await eventRoute(code, eventId, 'finish', host, { confirm: true });
    expect(finished.status, JSON.stringify(finished.body)).toBe(200);
    const after = await libraryItems(token);
    for (const entry of questions.items) {
      const shown = entry.id === item.id || entry.id === questions.final.id;
      expect(after.get(entry.id)?.used, entry.question).toBe(shown);
    }
    const events = (await snapshot(code, host)).body.gameNight.events;
    expect(events.find((event) => event.id === eventId)?.status).toBe('finished');
  });

  it('marks only the questions a cancelled game reached', async () => {
    const token = await libraryToken();
    const questions = await addQuestions(token);
    const tournament = await tournamentWithPlayers(2, 'Canceller', { teamMode: 'random' });
    const code = tournament.spectatorCode;
    const admin = tournament.adminToken;
    const eventId = await startQuiz(tournament, questions, {
      teamCount: 2,
      wagerCount: 0,
      finalOn: true,
      title: 'Cut short',
    });
    const hostView = await hostAct(code, eventId, admin, 'startRound');
    const shownId = hostView.host!.boards[0].squares[2][4].itemId;
    await hostAct(code, eventId, admin, 'preview', { category: 2, level: 5 });
    await hostAct(code, eventId, admin, 'show');
    const cancelled = await eventRoute(code, eventId, 'cancel', { adminToken: admin });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    const after = await libraryItems(token);
    for (const entry of questions.items) {
      expect(after.get(entry.id)?.used, entry.question).toBe(entry.id === shownId);
    }
  });

  it('gives every device one buzz order from 200 presses on 30 phones', async () => {
    const token = await libraryToken();
    const questions = await addQuestions(token);
    const tournament = await tournamentWithPlayers(30, 'Buzzer', { teamMode: 'random' });
    const code = tournament.spectatorCode;
    const admin = tournament.adminToken;
    const eventId = await startQuiz(tournament, questions, {
      teamCount: 6,
      wagerCount: 0,
      finalOn: false,
      title: 'Buzz burst',
    });
    await hostAct(code, eventId, admin, 'startRound');
    await hostAct(code, eventId, admin, 'preview', { category: 1, level: 3 });
    await hostAct(code, eventId, admin, 'show');

    // Presses before the buzzers open count for nothing.
    const early = await eventAction(
      code,
      eventId,
      { playerToken: tournament.players[0].token },
      { type: 'buzz' },
    );
    expect(early.status).toBe(200);
    expect((await viewOf(code, eventId, {})).question?.buzzes).toEqual([]);
    await hostAct(code, eventId, admin, 'openBuzzers');

    const presses = Array.from({ length: 200 }, (_, index) => tournament.players[index % 30]);
    const results = await Promise.all(
      presses.map((player) =>
        eventAction(code, eventId, { playerToken: player.token }, { type: 'buzz' }),
      ),
    );
    expect(results.every((result) => result.status === 200)).toBe(true);

    const order = (await viewOf(code, eventId, {})).question!.buzzes.map((buzz) => buzz.teamId);
    expect(order).toHaveLength(6);
    expect(new Set(order).size).toBe(6);
    const seen = await Promise.all(
      [{}, { adminToken: admin }, ...tournament.players.map((p) => ({ playerToken: p.token }))].map(
        async (credentials) =>
          (await viewOf(code, eventId, credentials as Credentials)).question!.buzzes.map(
            (buzz) => buzz.teamId,
          ),
      ),
    );
    for (const devices of seen) expect(devices).toEqual(order);
  }, 180_000);
});
