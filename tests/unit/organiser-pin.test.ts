import { describe, expect, it } from 'vitest';
import { resolveOrganiserPin } from '../../supabase/functions/_shared/organiser-pin';

describe('organiser PIN configuration', () => {
  it('uses the default 1234 when ORGANISER_PIN is unset or empty', () => {
    expect(resolveOrganiserPin(undefined)).toEqual({ pin: '1234', isDefault: true });
    expect(resolveOrganiserPin('  ')).toEqual({ pin: '1234', isDefault: true });
  });

  it('uses a configured PIN of 4 to 12 digits', () => {
    expect(resolveOrganiserPin(' 135790 ')).toEqual({ pin: '135790', isDefault: false });
  });

  it('refuses a configured value that is not 4 to 12 digits', () => {
    expect(resolveOrganiserPin('12a4')).toBeNull();
    expect(resolveOrganiserPin('123')).toBeNull();
    expect(resolveOrganiserPin('1234567890123')).toBeNull();
  });
});
