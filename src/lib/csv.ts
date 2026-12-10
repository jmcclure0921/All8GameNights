// CSV files as spreadsheets read and write them (RFC 4180): fields separated by commas,
// quoted with double quotes when they hold a comma, a quote, or a line break, a quote
// inside a quoted field written twice. Reading also takes a byte order mark, CRLF or LF
// line ends, and a last line with or without its line end. Everything stays on the device.

export interface CsvRecord {
  /** The record's fields, as written (no trimming). */
  cells: string[];
  /** The line of the file the record starts on, counting from 1. */
  line: number;
}

export class CsvError extends Error {
  constructor(
    message: string,
    readonly line: number,
  ) {
    super(`Line ${line}: ${message}`);
    this.name = 'CsvError';
  }
}

/** Reads every record of a CSV file's text; throws CsvError on a quote left open. */
export function parseCsv(text: string): CsvRecord[] {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const records: CsvRecord[] = [];
  let cells: string[] = [];
  let cell = '';
  let line = 1;
  let start = 1;
  let quoted = false;
  let quoteLine = 1;
  // Whether anything (even an empty field before a comma) began on this record.
  let started = false;
  const endRecord = () => {
    cells.push(cell);
    records.push({ cells, line: start });
    cells = [];
    cell = '';
    started = false;
  };
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        if (char === '\n') line += 1;
        // A CRLF inside a quoted field is kept as one line break.
        if (char === '\r' && source[index + 1] === '\n') continue;
        cell += char;
      }
      continue;
    }
    if (char === '"' && cell === '') {
      quoted = true;
      quoteLine = line;
      started = true;
    } else if (char === ',') {
      cells.push(cell);
      cell = '';
      started = true;
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      endRecord();
      line += 1;
      start = line;
    } else {
      if (!started) start = line;
      cell += char;
      started = true;
    }
  }
  if (quoted) throw new CsvError('a quoted field is never closed.', quoteLine);
  if (started || cell !== '') endRecord();
  return records;
}

/** Apostrophes, then a formula sign: what `guardCell` adds an apostrophe to. */
const GUARDED = /^'*[=+\-@\t\r]/;

/**
 * A cell made safe to open in a spreadsheet: one that would start a formula gets a
 * leading apostrophe, which spreadsheets show as text. `unguardCell` takes it off again.
 * A value that already starts with apostrophes before a formula sign gets one more, so
 * it reads back unchanged too.
 */
export function guardCell(value: string): string {
  return GUARDED.test(value) ? `'${value}` : value;
}

/** A cell as `guardCell` wrote it, back as it was. */
export function unguardCell(value: string): string {
  return value.startsWith("'") && GUARDED.test(value.slice(1)) ? value.slice(1) : value;
}

function quoteCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** CSV text for rows of cells, each cell guarded against formulas, CRLF line ends. */
export function writeCsv(rows: string[][]): string {
  return (
    rows.map((row) => row.map((cell) => quoteCell(guardCell(cell))).join(',')).join('\r\n') + '\r\n'
  );
}
