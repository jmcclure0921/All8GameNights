// The organiser PIN's value from configuration. Kept free of Deno APIs so it can be unit tested.

/** The organiser PIN used until ORGANISER_PIN is set; the README says to change it. */
export const DEFAULT_ORGANISER_PIN = '1234';

/**
 * Unset or empty means the default, 1234. A value that is set but is not 4 to 12 digits is a
 * configuration mistake: it returns null so the server refuses rather than silently using
 * the default.
 */
export function resolveOrganiserPin(
  value: string | undefined,
): { pin: string; isDefault: boolean } | null {
  const trimmed = (value ?? '').trim();
  if (trimmed === '') return { pin: DEFAULT_ORGANISER_PIN, isDefault: true };
  return /^\d{4,12}$/.test(trimmed) ? { pin: trimmed, isDefault: false } : null;
}
