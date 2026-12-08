// The join link a scanned QR code opens, and reading the code back out of it.

/** The address a phone opens to land on this tournament's check-in screen. */
export function joinAddress(code: string, location: Pick<Location, 'origin' | 'pathname'>) {
  return `${location.origin}${location.pathname}?code=${encodeURIComponent(code)}`;
}

/** The address of the shared display for this tournament. */
export function displayAddress(code: string, location: Pick<Location, 'origin' | 'pathname'>) {
  return `${joinAddress(code, location)}&display=1`;
}

/** The join code in an address's query (`?code=123456`), if it is a valid six-digit code. */
export function codeFromAddress(search: string): string | null {
  const code = new URLSearchParams(search).get('code')?.trim() ?? '';
  return /^\d{6}$/.test(code) ? code : null;
}

/** An SVG path drawing each dark module of a QR matrix as a unit square. */
export function qrPath(data: boolean[][]) {
  const parts: string[] = [];
  data.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) parts.push(`M${x} ${y}h1v1h-1z`);
    });
  });
  return parts.join('');
}
