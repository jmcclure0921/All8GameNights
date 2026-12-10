import { describe, expect, it } from 'vitest';
import { encode } from 'uqr';
import { codeFromAddress, joinAddress, qrPath } from '../../src/lib/join-link';

describe('join link', () => {
  it('encodes the address the admin screen is using', () => {
    expect(joinAddress('482731', { origin: 'http://192.168.1.20:5173', pathname: '/' })).toBe(
      'http://192.168.1.20:5173/?code=482731',
    );
    expect(joinAddress('482731', { origin: 'http://games.local', pathname: '/party/' })).toBe(
      'http://games.local/party/?code=482731',
    );
  });

  it('reads back only a six-digit code', () => {
    expect(codeFromAddress('?code=482731')).toBe('482731');
    expect(codeFromAddress('?x=1&code=%20482731%20')).toBe('482731');
    expect(codeFromAddress('?code=48273')).toBeNull();
    expect(codeFromAddress('?code=abcdef')).toBeNull();
    expect(codeFromAddress('')).toBeNull();
  });

  it('draws one unit square per dark module', () => {
    const { data } = encode('http://192.168.1.20:5173/?code=482731');
    const dark = data.flat().filter(Boolean).length;
    expect(qrPath(data).match(/M/g)).toHaveLength(dark);
    expect(
      qrPath([
        [true, false],
        [false, true],
      ]),
    ).toBe('M0 0h1v1h-1zM1 1h1v1h-1z');
  });
});
