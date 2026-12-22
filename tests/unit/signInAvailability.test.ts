import { afterEach, describe, expect, it, vi } from 'vitest';
import { OnlineClient } from '../../src/online/OnlineClient';

describe('sign-in service status', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([[true, true], [false, true], [true, false], [false, false]])(
    'reports Apple %s and Google %s independently',
    async (apple, google) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ apple, google })));
      expect(await new OnlineClient().providers()).toEqual({ ok: true, body: { apple, google } });
    },
  );

  it('distinguishes a network error from disabled providers and recovers on retry', async () => {
    const client = new OnlineClient();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(Response.json({ apple: true, google: true })));
    expect(await client.providers()).toEqual({ ok: false, error: 'offline' });
    expect(await client.providers()).toEqual({ ok: true, body: { apple: true, google: true } });
  });

  it('preserves account restrictions and rejects malformed availability data', async () => {
    const client = new OnlineClient();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ error: 'banned' }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ apple: 'false' })));
    expect(await client.providers()).toEqual({ ok: false, error: 'banned' });
    expect(await client.providers()).toEqual({ ok: false, error: 'generic' });
  });
});
