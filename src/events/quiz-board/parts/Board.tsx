// The board: categories across, values down. Played squares say so in words as well as
// colour. On the host's screen squares are buttons and wager squares are marked.
import type { DoneMark, HostSquare, QuizView } from '../types';

const DONE_TEXT: Record<DoneMark, string> = { right: 'Won', nobody: 'Nobody', wager: 'Wager' };

export function Board({
  board,
  hostSquares,
  onPick,
  disabled,
  large = false,
}: {
  board: NonNullable<QuizView['board']>;
  /** The host's squares for this round, to mark wager squares. */
  hostSquares?: HostSquare[][];
  onPick?(category: number, level: number): void;
  disabled?: boolean;
  large?: boolean;
}) {
  return (
    <div
      className={`quiz-board${large ? ' large' : ''}`}
      role="table"
      aria-label="Board"
      style={{ gridTemplateColumns: `repeat(${board.categories.length}, minmax(0, 1fr))` }}
    >
      <div role="row" className="quiz-board-row">
        {board.categories.map((name) => (
          <div key={name} role="columnheader" className="quiz-board-category">
            {name}
          </div>
        ))}
      </div>
      {board.values.map((value, row) => (
        <div role="row" className="quiz-board-row" key={value}>
          {board.categories.map((name, category) => {
            const done = board.done[category]?.[row] ?? null;
            const wager = hostSquares?.[category]?.[row]?.wager ?? false;
            const label = `${name} ${value}${done ? `, played (${DONE_TEXT[done]})` : ''}${wager ? ', wager square' : ''}`;
            return (
              <div role="cell" key={name}>
                {onPick ? (
                  <button
                    type="button"
                    className={`quiz-square${done ? ' done' : ''}${wager ? ' wager' : ''}`}
                    aria-label={label}
                    disabled={disabled || done !== null}
                    onClick={() => onPick(category, row + 1)}
                  >
                    {done ? DONE_TEXT[done] : value}
                    {wager && !done && <span className="quiz-wager-mark"> W</span>}
                  </button>
                ) : (
                  <div className={`quiz-square${done ? ' done' : ''}`} aria-label={label}>
                    {done ? <span className="quiz-done-text">{DONE_TEXT[done]}</span> : value}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
