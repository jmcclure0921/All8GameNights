// The text of a Wi-Fi QR code: phones that scan it offer to join the network.

export interface WifiDetails {
  ssid: string;
  password: string | null;
  security: 'WPA' | 'WEP' | 'nopass' | string;
}

/** Backslash-escapes the characters the Wi-Fi code format reserves. */
function escapeField(value: string) {
  return value.replace(/([\\;,:"])/g, '\\$1');
}

/** `WIFI:T:WPA;S:name;P:password;;`, with an open network leaving out the password. */
export function wifiCodeText(wifi: WifiDetails) {
  const security = wifi.security === 'WEP' || wifi.security === 'nopass' ? wifi.security : 'WPA';
  const password =
    security === 'nopass' || !wifi.password ? '' : `P:${escapeField(wifi.password)};`;
  return `WIFI:T:${security};S:${escapeField(wifi.ssid)};${password};`;
}

/** How the security type reads on screen. */
export function securityLabel(security: string) {
  if (security === 'nopass') return 'Open network';
  return security === 'WEP' ? 'WEP' : 'WPA/WPA2';
}
