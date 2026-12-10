// The host's setup before Start: rounds, categories (with unused questions per level),
// "fill for me", a length estimate, an optional review with swaps, wager squares, and the
// final question with its settings. Every change is checked and drawn on the server; this
// screen only sends choices.
import { useState } from 'react';
import { LIBRARY_PAGE, matchesSearch } from '../../features/library/browse';
import type { LibraryEntry, SetupViewProps } from '../types';
import { points } from './shared';
import type { EntryMode, QuizItem, QuizSetup } from './types';

export function categoryKey(name: string): string {
  return name.toLowerCase().replace(/\s+/g, '');
}

export function estimateMinutes(setup: QuizSetup): number {
  const squares = setup.rounds.reduce((sum, round) => sum + round.categories.length * 5, 0);
  return squares + (setup.rounds.length - 1) * 3 + (setup.final.on ? 8 : 0) + 3;
}

export interface CategoryCount {
  key: string;
  name: string;
  /** Unused questions at levels 1 to 5. */
  levels: number[];
  playable: boolean;
}

/** Unused, not archived questions per category and level. */
export function categoryCounts(items: LibraryEntry<QuizItem>[]): CategoryCount[] {
  const counts = new Map<string, CategoryCount>();
  for (const entry of items) {
    const item = entry.item;
    if (!item || item.level === 'final' || typeof item.category !== 'string') continue;
    const key = categoryKey(item.category);
    const count = counts.get(key) ?? {
      key,
      name: item.category,
      levels: [0, 0, 0, 0, 0],
      playable: false,
    };
    if (!entry.used && !entry.archived) count.levels[item.level - 1] += 1;
    counts.set(key, count);
  }
  return [...counts.values()]
    .map((count) => ({ ...count, playable: count.levels.every((level) => level > 0) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function onBoards(setup: QuizSetup): Set<string> {
  return new Set(
    setup.rounds.flatMap((round) =>
      round.categories.flatMap((category) =>
        category.squares.flatMap((square) => (square ? [square.itemId] : [])),
      ),
    ),
  );
}

export function SetupView({
  setup,
  save,
  library,
  incomplete,
}: SetupViewProps<QuizSetup, QuizItem>) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [review, setReview] = useState(false);
  const [finalSearch, setFinalSearch] = useState('');
  const counts = categoryCounts(library.items);
  const chosen = new Set(
    setup.rounds.flatMap((round) => round.categories.map((category) => categoryKey(category.name))),
  );
  const placed = onBoards(setup);
  const send = async (next: QuizSetup & Record<string, unknown>) => {
    setSaving(true);
    setError('');
    try {
      await save(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the setup.');
    } finally {
      setSaving(false);
    }
  };
  const withRound = (
    index: number,
    change: (round: QuizSetup['rounds'][number]) => QuizSetup['rounds'][number],
  ) => ({
    ...setup,
    rounds: setup.rounds.map((round, at) => (at === index ? change(round) : round)),
  });
  const alternatives = (name: string, level: number) =>
    library.items.filter(
      (entry) =>
        !entry.used &&
        !entry.archived &&
        entry.item.level === level &&
        categoryKey(entry.item.category) === categoryKey(name) &&
        !placed.has(entry.id),
    ).length;
  const finalChoices = library.items.filter(
    (entry) => !entry.used && !entry.archived && !placed.has(entry.id),
  );
  finalChoices.sort((a, b) => Number(b.item.level === 'final') - Number(a.item.level === 'final'));
  // A large library offers its first page of matches; a search narrows them.
  const finalMatches = finalChoices.filter((entry) =>
    matchesSearch(
      `${entry.item.category} ${entry.item.question} ${entry.item.answer}`,
      finalSearch,
    ),
  );
  const finalOffered = finalMatches.slice(0, LIBRARY_PAGE);
  const inPerson =
    setup.final.on && (setup.final.wagersOn === 'inPerson' || setup.final.answersOn === 'inPerson');

  return (
    <section className="stack quiz-setup" aria-label="Quiz Board setup">
      {error && <p role="alert">{error}</p>}
      <div className="form-row">
        <label>
          Rounds
          <select
            className="field"
            value={setup.rounds.length}
            disabled={saving}
            onChange={(event) => {
              const count = Number(event.target.value);
              const rounds = Array.from(
                { length: count },
                (_, index) =>
                  setup.rounds[index] ?? {
                    categories: [],
                    wagerCount: 1 as const,
                    wagerSquares: [],
                  },
              );
              void send({ ...setup, rounds });
            }}
          >
            {[1, 2, 3, 4, 5].map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="button"
          disabled={saving}
          onClick={() => void send({ ...setup, fill: true })}
        >
          Fill for me
        </button>
        <p role="status">About {estimateMinutes(setup)} minutes</p>
      </div>
      {setup.rounds.map((round, roundIndex) => (
        <fieldset key={roundIndex} className="panel stack" aria-label={`Round ${roundIndex + 1}`}>
          <legend>
            Round {roundIndex + 1}: squares worth {points(100 * (roundIndex + 1))} to{' '}
            {points(500 * (roundIndex + 1))}
          </legend>
          <ul className="plain-list">
            {round.categories.map((category, categoryIndex) => (
              <li key={category.name} className="stack">
                <div className="form-row">
                  <strong>{category.name}</strong>
                  <button
                    type="button"
                    className="button secondary small"
                    disabled={saving}
                    onClick={() =>
                      void send(
                        withRound(roundIndex, (current) => ({
                          ...current,
                          categories: current.categories.filter((_, at) => at !== categoryIndex),
                          wagerSquares: current.wagerSquares
                            .filter(([at]) => at !== categoryIndex)
                            .map(
                              ([at, level]) =>
                                [at > categoryIndex ? at - 1 : at, level] as [number, number],
                            ),
                        })),
                      )
                    }
                  >
                    Remove {category.name}
                  </button>
                </div>
                {review && (
                  <ol className="small-text" aria-label={`${category.name} questions`}>
                    {category.squares.map((square, index) => {
                      const level = index + 1;
                      const wager = round.wagerSquares.some(
                        ([at, spot]) => at === categoryIndex && spot === level,
                      );
                      return (
                        <li key={level}>
                          {points(level * 100 * (roundIndex + 1))}:{' '}
                          {square ? `${square.question} — ${square.answer}` : 'no question'}
                          {wager && <strong> (wager square)</strong>}{' '}
                          <button
                            type="button"
                            className="button secondary small"
                            disabled={saving || !square || alternatives(category.name, level) === 0}
                            onClick={() =>
                              void send({
                                ...setup,
                                swap: { round: roundIndex, category: categoryIndex, level },
                              })
                            }
                          >
                            Swap
                          </button>{' '}
                          <button
                            type="button"
                            className="button secondary small"
                            disabled={saving || round.wagerCount === 0}
                            onClick={() =>
                              void send(
                                withRound(roundIndex, (current) => ({
                                  ...current,
                                  wagerSquares: wager
                                    ? current.wagerSquares.filter(
                                        ([at, spot]) => !(at === categoryIndex && spot === level),
                                      )
                                    : [
                                        ...current.wagerSquares,
                                        [categoryIndex, level] as [number, number],
                                      ].slice(-current.wagerCount),
                                })),
                              )
                            }
                          >
                            {wager ? 'Not a wager square' : 'Make wager square'}
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </li>
            ))}
          </ul>
          {round.categories.length < 6 && (
            <label>
              Add a category
              <select
                className="field"
                value=""
                disabled={saving}
                onChange={(event) => {
                  const name = event.target.value;
                  if (!name) return;
                  void send(
                    withRound(roundIndex, (current) => ({
                      ...current,
                      categories: [
                        ...current.categories,
                        { name, squares: [null, null, null, null, null] },
                      ],
                    })),
                  );
                }}
              >
                <option value="">Choose a category</option>
                {counts.map((count) => (
                  <option
                    key={count.key}
                    value={count.name}
                    disabled={!count.playable || chosen.has(count.key)}
                  >
                    {count.name} — unused by level: {count.levels.join(' / ')}
                    {chosen.has(count.key)
                      ? ' (chosen)'
                      : count.playable
                        ? ''
                        : ' (cannot fill a column)'}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="form-row">
            <label>
              Wager squares
              <select
                className="field"
                value={round.wagerCount}
                disabled={saving}
                onChange={(event) =>
                  void send(
                    withRound(roundIndex, (current) => ({
                      ...current,
                      wagerCount: Number(event.target.value) as 0 | 1 | 2,
                      wagerSquares: current.wagerSquares.slice(0, Number(event.target.value)),
                    })),
                  )
                }
              >
                {[0, 1, 2].map((count) => (
                  <option key={count} value={count}>
                    {count}
                  </option>
                ))}
              </select>
            </label>
            <span className="muted small-text">
              {round.wagerSquares.length} of {round.wagerCount} placed; the rest are placed at
              random at Start.
            </span>
          </div>
        </fieldset>
      ))}
      <label className="checkbox">
        <input
          type="checkbox"
          checked={review}
          onChange={(event) => setReview(event.target.checked)}
        />
        Review the questions (optional)
      </label>
      <button
        type="button"
        className="button secondary small"
        disabled={saving}
        onClick={() => void send({ ...setup, placeWagers: true })}
      >
        Place wager squares at random
      </button>
      <fieldset className="panel stack" aria-label="Final question">
        <legend>Final question</legend>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={setup.final.on}
            disabled={saving}
            onChange={(event) =>
              void send({ ...setup, final: { ...setup.final, on: event.target.checked } })
            }
          />
          Play a final question
        </label>
        {setup.final.on && (
          <>
            <p>
              {setup.final.square
                ? `Chosen: ${setup.final.square.question} — ${setup.final.square.answer} (${setup.final.square.category})`
                : 'No final question chosen yet.'}
            </p>
            <div className="form-row">
              <label>
                Find a question
                <input
                  className="field"
                  type="search"
                  value={finalSearch}
                  onChange={(event) => setFinalSearch(event.target.value)}
                />
              </label>
              <label>
                Choose one
                <select
                  className="field"
                  value=""
                  disabled={saving}
                  onChange={(event) =>
                    event.target.value &&
                    void send({
                      ...setup,
                      final: {
                        ...setup.final,
                        square: null,
                        itemId: event.target.value,
                      } as QuizSetup['final'],
                    })
                  }
                >
                  <option value="">Pick a question</option>
                  {finalOffered.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.item.level === 'final' ? '★ ' : ''}
                      {entry.item.category}: {entry.item.question}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="button secondary small"
                disabled={saving}
                onClick={() =>
                  void send({ ...setup, final: { ...setup.final, square: null }, drawFinal: true })
                }
              >
                Draw a final question at random
              </button>
            </div>
            {finalOffered.length < finalMatches.length && (
              <p className="muted small-text">
                Offering the first {finalOffered.length} of {finalMatches.length} questions, final
                questions first; search to find another.
              </p>
            )}
            <label>
              Guaranteed stake (blank: the last board’s top value)
              <input
                className="field"
                type="number"
                min={0}
                max={5000}
                step={100}
                defaultValue={setup.final.guaranteedStake ?? ''}
                onBlur={(event) =>
                  void send({
                    ...setup,
                    final: {
                      ...setup.final,
                      guaranteedStake:
                        event.target.value === '' ? null : Number(event.target.value),
                    },
                  })
                }
              />
            </label>
            {(['wagersOn', 'answersOn'] as const).map((key) => (
              <label key={key}>
                {key === 'wagersOn' ? 'Wagers' : 'Answers'}
                <select
                  className="field"
                  value={setup.final[key]}
                  disabled={saving}
                  onChange={(event) =>
                    void send({
                      ...setup,
                      final: { ...setup.final, [key]: event.target.value as EntryMode },
                    })
                  }
                >
                  <option value="phones">On phones</option>
                  <option value="inPerson">In person, on paper</option>
                </select>
              </label>
            ))}
            {inPerson && (
              <p className="display-warning">Have pens and paper ready for every team.</p>
            )}
          </>
        )}
      </fieldset>
      {incomplete && <p className="muted">{incomplete}</p>}
    </section>
  );
}
