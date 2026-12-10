import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/lib/config', () => ({
  getSupabaseConfig: () => ({ url: 'http://api.test', publishableKey: 'key' }),
}));

const { apiRequest, ApiRequestError } = await import('../../src/lib/api-client');

function respond(status: number, body: unknown) {
  return new Response(body === undefined ? '' : JSON.stringify(body), { status });
}

describe('api client cut-offs', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends a read again when the serving layer answered for a retired worker', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(respond(500, { code: 'WORKER_ERROR', message: 'Request failed' }))
      .mockResolvedValueOnce(respond(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(apiRequest('thing')).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not send a write again unless repeating it is harmless', async () => {
    const fetchMock = vi.fn().mockResolvedValue(respond(500, undefined));
    vi.stubGlobal('fetch', fetchMock);
    await expect(apiRequest('thing', { method: 'POST', body: {} })).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports the function’s own server errors without repeating them', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(respond(500, { error: { code: 'INTERNAL_ERROR', message: 'No.' } }));
    vi.stubGlobal('fetch', fetchMock);
    const failure = apiRequest('thing', { method: 'POST', body: {}, retryWhenCut: true });
    await expect(failure).rejects.toBeInstanceOf(ApiRequestError);
    await expect(failure).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
