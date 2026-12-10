// The challenge form's "New equipment" box reads names as a pasted line's equipment
// column does, so a name holding a comma can be typed in either place.
import { describe, expect, it } from 'vitest';
import {
  joinNames,
  splitNames,
} from '../../supabase/functions/_shared/events/challenges/library.ts';
import { splitTypedNames } from '../../src/events/challenges/equipment-names';

const texts = [
  '',
  'Dice',
  'Super Smash Bros, Melee',
  ' Cards ,  Dice ,',
  `Dad's "big" pad`,
  '"Smash, Ultimate" , Dice',
  '"Pad ""Pro"", wired", 日本語のゲーム',
  '"never closed, Dice',
  '"Pro" controller',
];

function server(text: string): string[] | null {
  try {
    return splitNames(text)
      .map((name) => name.trim())
      .filter(Boolean);
  } catch {
    return null;
  }
}

describe('equipment names typed in the form', () => {
  it.each(texts)('reads %j as a pasted line does', (text) => {
    expect(splitTypedNames(text)).toEqual(server(text));
  });

  it('reads back what the equipment column writes', () => {
    const names = ['Super Smash Bros., Ultimate', 'Pad "Pro", wired', '"Quoted" start', 'Dice'];
    expect(splitTypedNames(joinNames(names))).toEqual(names);
  });

  it('refuses quoting it cannot read', () => {
    expect(splitTypedNames('"never closed')).toBeNull();
    expect(splitTypedNames('"Pro" controller')).toBeNull();
  });
});
