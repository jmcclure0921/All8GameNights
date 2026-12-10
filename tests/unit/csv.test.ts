// CSV files for the libraries: reading what spreadsheets write, writing what they read
// safely, and matching a file's header row to a library's columns.
import { describe, expect, it } from 'vitest';
import { readCsvRows, writeCsvRows } from '../../src/features/library/csv-rows';
import { CsvError, guardCell, parseCsv, unguardCell, writeCsv } from '../../src/lib/csv';

const cells = (text: string) => parseCsv(text).map((record) => record.cells);

describe('reading CSV', () => {
  it('reads plain fields, quoted fields, and commas, quotes and line breaks inside them', () => {
    expect(cells('a,b,c\n1,"two, three","say ""hi"""\n')).toEqual([
      ['a', 'b', 'c'],
      ['1', 'two, three', 'say "hi"'],
    ]);
    expect(cells('x,"line one\r\nline two",y\r\n')).toEqual([['x', 'line one\nline two', 'y']]);
  });

  it('takes CRLF or LF, a byte order mark, and a last line without its line end', () => {
    expect(cells('﻿name,form\r\nA,solo\r\nB,1v1')).toEqual([
      ['name', 'form'],
      ['A', 'solo'],
      ['B', '1v1'],
    ]);
  });

  it('keeps empty fields, as spreadsheets export trailing columns', () => {
    expect(cells('a,b,,,\n1,2,,,\n')).toEqual([
      ['a', 'b', '', '', ''],
      ['1', '2', '', '', ''],
    ]);
  });

  it('gives the line each record starts on, counting line breaks inside quotes', () => {
    const records = parseCsv('h\n"one\ntwo"\nthree\n');
    expect(records.map((record) => record.line)).toEqual([1, 2, 4]);
  });

  it('names the line of a quote left open', () => {
    expect(() => parseCsv('a\n"never closed\n')).toThrow(CsvError);
    expect(() => parseCsv('a\n"never closed\n')).toThrow(/^Line 2:/);
  });
});

describe('writing CSV', () => {
  it('quotes only what needs it and ends lines with CRLF', () => {
    expect(
      writeCsv([
        ['a', 'b'],
        ['x, y', 'say "hi"'],
      ]),
    ).toBe('a,b\r\n"x, y","say ""hi"""\r\n');
  });

  it('keeps a spreadsheet from reading a cell as a formula, and reads it back unchanged', () => {
    for (const risky of ['=1+1', '+44', '-2', '@SUM(A1)', '\tx']) {
      expect(guardCell(risky)).toBe(`'${risky}`);
      expect(unguardCell(guardCell(risky))).toBe(risky);
    }
    expect(guardCell('plain')).toBe('plain');
    expect(unguardCell("'quoted on purpose")).toBe("'quoted on purpose");
    // A value that already starts with an apostrophe before a formula sign survives too.
    for (const value of ["'=x", "''+y", "'@z"]) {
      expect(unguardCell(guardCell(value))).toBe(value);
    }
    expect(writeCsv([['=HYPERLINK("x")']])).toBe('"\'=HYPERLINK(""x"")"\r\n');
  });

  it('reads back exactly what it wrote', () => {
    const rows = [
      ['category', 'question'],
      ['Pokémon', 'Which "type" beats\nwater, mostly?'],
      ['IT', '=not a formula'],
    ];
    const read = parseCsv(writeCsv(rows)).map((record) => record.cells.map(unguardCell));
    expect(read).toEqual(rows);
  });
});

describe('library rows', () => {
  const columns = ['category', 'level', 'question', 'answer'];
  const readOnly = ['used', 'archived', 'added', 'files', 'id'];

  it('matches the header by name in any order and any case, ignoring blank columns', () => {
    const read = readCsvRows(
      ' Answer ,Question,LEVEL,category,,,\r\n4,Two plus two?,1,Maths,,,\r\n\r\n',
      columns,
      readOnly,
    );
    expect(read.rows).toEqual([
      { answer: '4', question: 'Two plus two?', level: '1', category: 'Maths' },
    ]);
    expect(read.lines).toEqual([2]);
  });

  it('keeps read-only columns for the server and skips blank lines', () => {
    const read = readCsvRows(
      'category,level,question,answer,used,id\n\nA,1,Q?,a,yes,123\n',
      columns,
      readOnly,
    );
    expect(read.rows).toEqual([
      { category: 'A', level: '1', question: 'Q?', answer: 'a', used: 'yes', id: '123' },
    ]);
    expect(read.lines).toEqual([3]);
  });

  it('refuses a file whose header lacks a column, names an unknown one, or repeats one', () => {
    expect(() => readCsvRows('category,level,question\nA,1,Q?\n', columns, readOnly)).toThrow(
      /no “answer” column/,
    );
    expect(() => readCsvRows('category,level,question,answer,notes\n', columns, readOnly)).toThrow(
      /“notes” is not one this library takes/,
    );
    expect(() => readCsvRows('category,level,question,answer,Answer\n', columns, readOnly)).toThrow(
      /appears twice/,
    );
  });

  it('refuses a value under no header, and a file with no items', () => {
    expect(() =>
      readCsvRows('category,level,question,answer,\nA,1,Q?,a,stray\n', columns, readOnly),
    ).toThrow(/^Line 2:/);
    expect(() => readCsvRows('category,level,question,answer\n', columns, readOnly)).toThrow(
      /no items/,
    );
    expect(() => readCsvRows('', columns, readOnly)).toThrow(/empty/);
  });

  it('writes a header row then each row in column order, and reads it back', () => {
    const rows = [{ category: 'IT', level: 'final', question: '-1 or +1?', answer: '@home' }];
    const text = writeCsvRows(columns, rows);
    expect(text.split('\r\n')[0]).toBe('category,level,question,answer');
    expect(readCsvRows(text, columns, readOnly).rows).toEqual(rows);
  });
});
