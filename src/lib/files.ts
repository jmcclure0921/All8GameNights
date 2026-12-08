// Library files reach the app as `{ fileId, url }`, where `url` is a signed storage path.
// It is resolved against the same address the app uses for the API, so it works however
// the server was reached on the home network.
import { getSupabaseConfig } from './config';

export interface FileRef {
  fileId: string;
  url: string | null;
}

/** The full address of a signed storage path. */
export function fileAddress(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${getSupabaseConfig().url.replace(/\/$/, '')}${path.startsWith('/') ? '' : '/'}${path}`;
}

/** Whether a view value is a file reference the platform filled in. */
export function isFileRef(value: unknown): value is FileRef {
  return Boolean(value && typeof value === 'object' && 'fileId' in value && 'url' in value);
}
