import { describe, expect, it } from 'vitest';
import { wifiCodeText } from '../../src/lib/wifi-code';

describe('wifiCodeText', () => {
  it('writes a WPA network with its password', () => {
    expect(wifiCodeText({ ssid: 'Home', password: 'secret123', security: 'WPA' })).toBe(
      'WIFI:T:WPA;S:Home;P:secret123;;',
    );
  });

  it('escapes the reserved characters in the name and password', () => {
    expect(wifiCodeText({ ssid: 'A;B,C', password: 'p:a\\s"s', security: 'WPA' })).toBe(
      'WIFI:T:WPA;S:A\\;B\\,C;P:p\\:a\\\\s\\"s;;',
    );
  });

  it('leaves out the password of an open network', () => {
    expect(wifiCodeText({ ssid: 'Open house', password: null, security: 'nopass' })).toBe(
      'WIFI:T:nopass;S:Open house;;',
    );
  });

  it('keeps WEP as it is', () => {
    expect(wifiCodeText({ ssid: 'Old', password: 'abcde', security: 'WEP' })).toBe(
      'WIFI:T:WEP;S:Old;P:abcde;;',
    );
  });
});
