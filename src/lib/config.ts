function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const config = {
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL as string | undefined,
  supabasePublishableKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined,
};

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase());
}

/**
 * Phones reach the app by the organiser machine's LAN address. When the configured API
 * URL points at this machine's loopback address but the page was opened by another host
 * name, the API is reached at that same host name instead, keeping the configured port.
 */
export function resolveApiUrl(configured: string, pageHostname: string | undefined): string {
  if (!pageHostname || isLoopbackHost(pageHostname)) return configured;
  try {
    const url = new URL(configured);
    if (!isLoopbackHost(url.hostname)) return configured;
    url.hostname = pageHostname;
    return url.toString().replace(/\/$/, '');
  } catch {
    return configured;
  }
}

export function getSupabaseConfig() {
  const configured = required('VITE_SUPABASE_URL', config.supabaseUrl);
  return {
    url: resolveApiUrl(configured, globalThis.location?.hostname),
    publishableKey: required('VITE_SUPABASE_PUBLISHABLE_KEY', config.supabasePublishableKey),
  };
}
