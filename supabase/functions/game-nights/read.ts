import { jsonResponse } from '../_shared/http.ts';
import { getSnapshot, resolveNightViewer } from './shared.ts';

export async function readGameNight(request: Request, spectatorCode: string) {
  const { client, night, viewer } = await resolveNightViewer(request, spectatorCode);
  return jsonResponse(await getSnapshot(client, night, viewer));
}
