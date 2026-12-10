// A library as a CSV file, for any event type with import columns: the header row names the
// columns (the type's import columns, then read-only ones that describe each item in its
// library), and a file read back is matched to the columns by name, in any order.
import { parseCsv, unguardCell, writeCsv } from '../../lib/csv';

export interface CsvRows {
  /** Each row's cells by column name: the import columns and any read-only ones present. */
  rows: Record<string, string>[];
  /** The file line each row starts on. */
  lines: number[];
}

const key = (name: string) => name.trim().toLowerCase();

/**
 * Reads a CSV file's text as rows for an import. The first non-blank record is the header;
 * it must name every import column, may name the read-only columns, and may end in columns
 * with no name and no values (as spreadsheets export them). Blank records are skipped.
 * Throws an Error that names the line for anything else.
 */
export function readCsvRows(text: string, columns: string[], readOnly: string[]): CsvRows {
  const records = parseCsv(text).filter((record) => record.cells.some((cell) => cell.trim()));
  const [header, ...body] = records;
  if (!header) throw new Error('The file is empty.');
  const known = new Map([...columns, ...readOnly].map((name) => [key(name), name]));
  const names: (string | null)[] = [];
  const seen = new Set<string>();
  for (const raw of header.cells) {
    const label = key(raw);
    if (!label) {
      names.push(null);
      continue;
    }
    const name = known.get(label);
    if (!name) {
      throw new Error(
        `Line ${header.line}: the column “${raw.trim()}” is not one this library takes. Its columns are ${[...columns, ...readOnly].join(', ')}.`,
      );
    }
    if (seen.has(name)) throw new Error(`Line ${header.line}: the column “${name}” appears twice.`);
    seen.add(name);
    names.push(name);
  }
  const missing = columns.filter((name) => !seen.has(name));
  if (missing.length > 0) {
    throw new Error(
      `Line ${header.line}: the header row has no ${missing.map((name) => `“${name}”`).join(', ')} column. Its columns are ${columns.join(', ')}.`,
    );
  }
  const rows: Record<string, string>[] = [];
  const lines: number[] = [];
  for (const record of body) {
    const row: Record<string, string> = {};
    record.cells.forEach((cell, index) => {
      const name = index < names.length ? names[index] : null;
      if (name) row[name] = unguardCell(cell);
      else if (cell.trim()) {
        throw new Error(
          `Line ${record.line}: there is a value in a column the header row does not name.`,
        );
      }
    });
    rows.push(row);
    lines.push(record.line);
  }
  if (rows.length === 0) throw new Error('The file has a header row but no items.');
  return { rows, lines };
}

/** CSV text for a library download: the header row, then one row per item. */
export function writeCsvRows(columns: string[], rows: Record<string, string>[]): string {
  return writeCsv([columns, ...rows.map((row) => columns.map((column) => row[column] ?? ''))]);
}
