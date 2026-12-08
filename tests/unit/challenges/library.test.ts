// Challenges' library rules and paste forms.
import { describe, expect, it } from 'vitest';
import {
  describeItem,
  listNames,
  parseAttempts,
  parseForm,
  parseTime,
  renameListName,
  validateItem,
} from '../../../supabase/functions/_shared/events/challenges/library.ts';
import { EventError } from '../../../supabase/functions/_shared/events/types.ts';
import { entry, item } from './builders';

const ctx = (existing = [entry(item('Sock Toss'))], lists = { equipment: ['Games Console'] }) => ({
  existing,
  lists,
});

function code(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return (error as EventError).code;
  }
  return 'none';
}

describe('challenge items', () => {
  it('accepts a full challenge and fills defaults', () => {
    const saved = validateItem(
      { name: '  Two  Floor   Card House ', form: 'matched', sideSize: 2, attempts: 3 },
      ctx(),
    );
    expect(saved).toEqual({
      name: 'Two Floor Card House',
      instructions: '',
      form: 'matched',
      sideSize: 2,
      equipment: [],
      attempts: 3,
      passesNeeded: 2,
      timeLimitSeconds: null,
    });
    expect(validateItem({ name: 'Solo one', attempts: 3 }, ctx()).passesNeeded).toBe(1);
  });

  it('checks lengths and ranges', () => {
    expect(code(() => validateItem({ name: '' }, ctx()))).toBe('VALIDATION_ERROR');
    expect(code(() => validateItem({ name: 'x'.repeat(101) }, ctx()))).toBe('VALIDATION_ERROR');
    expect(code(() => validateItem({ name: 'A', instructions: 'x'.repeat(301) }, ctx()))).toBe(
      'VALIDATION_ERROR',
    );
    expect(code(() => validateItem({ name: 'A', form: 'matched', sideSize: 9 }, ctx()))).toBe(
      'VALIDATION_ERROR',
    );
    expect(code(() => validateItem({ name: 'A', attempts: 10 }, ctx()))).toBe('VALIDATION_ERROR');
    expect(code(() => validateItem({ name: 'A', attempts: 2, passesNeeded: 3 }, ctx()))).toBe(
      'VALIDATION_ERROR',
    );
    expect(code(() => validateItem({ name: 'A', timeLimitSeconds: 4 }, ctx()))).toBe(
      'VALIDATION_ERROR',
    );
    expect(code(() => validateItem({ name: 'A', timeLimitSeconds: 3601 }, ctx()))).toBe(
      'VALIDATION_ERROR',
    );
    expect(
      code(() =>
        validateItem({ name: 'A', equipment: Array.from({ length: 9 }, (_, i) => `E${i}`) }, ctx()),
      ),
    ).toBe('VALIDATION_ERROR');
    expect(code(() => validateItem({ name: 'A', equipment: ['x'.repeat(41)] }, ctx()))).toBe(
      'VALIDATION_ERROR',
    );
  });

  it('refuses a duplicate name ignoring case and spacing, retired ones included', () => {
    const retired = entry(item('Paper Plane Glide'), { archived: true });
    expect(code(() => validateItem({ name: 'sock toss' }, ctx()))).toBe('ITEM_REFUSED');
    expect(code(() => validateItem({ name: 'PaperPlane  glide' }, ctx([retired])))).toBe(
      'ITEM_REFUSED',
    );
    let message = '';
    try {
      validateItem({ name: 'Sock Toss' }, ctx());
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/^Duplicate of “Sock Toss”/);
  });

  it('lets a challenge keep its own name on edit, played or not', () => {
    const own = entry(item('Sock Toss'), { used: true });
    const saved = validateItem({ ...own.item, attempts: 2 }, { existing: [own], previous: own });
    expect(saved.attempts).toBe(2);
  });

  it('spells equipment as the list has it, without repeats, and takes new names', () => {
    const saved = validateItem(
      { name: 'A', equipment: ['games console', 'GamesConsole', ' Dance  Mat '] },
      ctx(),
    );
    expect(saved.equipment).toEqual(['Games Console', 'Dance Mat']);
    expect(listNames(saved)).toEqual({ equipment: ['Games Console', 'Dance Mat'] });
  });

  it('describes a challenge with its form', () => {
    expect(describeItem(item('Mirror Match', { form: 'matched', sideSize: 1 }))).toBe(
      'Mirror Match (1v1)',
    );
    expect(describeItem(item('Sock Toss'))).toBe('Sock Toss');
  });

  it('renames or merges an equipment name', () => {
    const saved = item('A', { equipment: ['Console', 'Pad'] });
    expect(renameListName(saved, 'equipment', 'console', 'Games Console').equipment).toEqual([
      'Games Console',
      'Pad',
    ]);
    expect(renameListName(saved, 'equipment', 'Console', 'Pad').equipment).toEqual(['Pad']);
    expect(renameListName(saved, 'other', 'Console', 'Pad')).toBe(saved);
  });
});

describe('pasted lines', () => {
  const paste = (columns: Partial<Record<string, string>>) =>
    validateItem(
      { name: '', form: '', time: '', attempts: '', equipment: '', instructions: '', ...columns },
      ctx([]),
    );

  it('reads every column', () => {
    expect(
      paste({
        name: 'Dance Off',
        form: '2v2',
        time: '1:30',
        attempts: '2 of 3',
        equipment: 'dance mat, games console',
        instructions: 'Copy the moves | then freeze.',
      }),
    ).toEqual({
      name: 'Dance Off',
      instructions: 'Copy the moves | then freeze.',
      form: 'matched',
      sideSize: 2,
      equipment: ['dance mat', 'Games Console'],
      attempts: 3,
      passesNeeded: 2,
      timeLimitSeconds: 90,
    });
  });

  it('treats a blank form as solo and a blank time as the event default', () => {
    const saved = paste({ name: 'Sock Sprint' });
    expect(saved.form).toBe('solo');
    expect(saved.timeLimitSeconds).toBeNull();
    expect(saved.attempts).toBe(1);
    expect(saved.equipment).toEqual([]);
  });

  it('reads attempts with default passes', () => {
    expect(paste({ name: 'A', attempts: '3' }).passesNeeded).toBe(1);
    expect(paste({ name: 'A', form: '1v1', attempts: '3' }).passesNeeded).toBe(2);
  });

  it('parses each field form', () => {
    expect(parseForm('solo')).toEqual({ form: 'solo', sideSize: null });
    expect(parseForm('3V3')).toEqual({ form: 'matched', sideSize: 3 });
    expect(code(() => parseForm('2v3'))).toBe('VALIDATION_ERROR');
    expect(code(() => parseForm('9v9'))).toBe('VALIDATION_ERROR');
    expect(code(() => parseForm('team'))).toBe('VALIDATION_ERROR');
    expect(parseTime('90')).toBe(90);
    expect(parseTime('2:05')).toBe(125);
    expect(code(() => parseTime('61:00'))).toBe('VALIDATION_ERROR');
    expect(code(() => parseTime('soon'))).toBe('VALIDATION_ERROR');
    expect(parseAttempts('')).toEqual({ attempts: 1, passesNeeded: null });
    expect(parseAttempts('1 of 3')).toEqual({ attempts: 3, passesNeeded: 1 });
    expect(code(() => parseAttempts('many'))).toBe('VALIDATION_ERROR');
  });

  it('names new equipment by naming it', () => {
    const saved = paste({ name: 'Ring Toss', equipment: 'Hoops' });
    expect(listNames(saved)).toEqual({ equipment: ['Hoops'] });
  });
});
