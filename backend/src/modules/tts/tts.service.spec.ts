import { TtsService } from './tts.service';
import { TtsController } from './tts.controller';
import type { SettingsService } from '../settings/settings.service';
import type { AiUsageService } from '../ai-policy/ai-usage.service';

/**
 * BUG-055 — "Narration fails (502) but the player shows 100%."
 *
 * The honesty half of the fix lives in the frontend hook; these tests pin the
 * backend half: a rejected or exhausted provider key is a CONFIGURATION
 * problem, so `narrate` answers "no natural voice" (204) and the client falls
 * back to the browser voice silently, instead of returning a bare 502 that the
 * player had no way to explain to the learner.
 *
 * They also pin the hard product rule that no learner-facing message may leak a
 * status code, an endpoint name, or a provider name.
 */
describe('TtsService', () => {
  const settingsFor = (values: Record<string, string | null>) =>
    ({
      resolve: jest.fn(async (key: string) => values[key] ?? null),
    }) as unknown as SettingsService;

  const usage = () =>
    ({ record: jest.fn(async () => undefined) }) as unknown as AiUsageService;

  const okKey = { elevenlabs_api_key: 'test-key' };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const fetchReturning = (status: number, body = 'nope') => {
    const spy = jest.fn(async () => ({
      ok: status >= 200 && status < 300,
      status,
      text: async () => body,
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    }));
    (global as unknown as { fetch: unknown }).fetch = spy;
    return spy;
  };

  it('returns null (not an error) when no API key is configured', async () => {
    const svc = new TtsService(settingsFor({}), usage());
    await expect(svc.synthesize('hola')).resolves.toBeNull();
  });

  it('reports natural voice as unavailable when no key is configured', async () => {
    const svc = new TtsService(settingsFor({}), usage());
    await expect(svc.isAvailable()).resolves.toBe(false);
  });

  it('reports natural voice as available when a key is configured', async () => {
    const svc = new TtsService(settingsFor(okKey), usage());
    await expect(svc.isAvailable()).resolves.toBe(true);
  });

  // A key that the provider rejects can never work by retrying. Treating it as
  // "no provider" is what stops the learner-visible failure.
  it.each([401, 403, 422, 429])(
    'treats a provider %i (bad/exhausted key) as "no natural voice"',
    async (status) => {
      fetchReturning(status);
      const svc = new TtsService(settingsFor(okKey), usage());
      await expect(svc.synthesize('hola')).resolves.toBeNull();
    },
  );

  it.each([500, 502, 503])(
    'still throws on a transient provider fault (%i)',
    async (status) => {
      fetchReturning(status);
      const svc = new TtsService(settingsFor(okKey), usage());
      await expect(svc.synthesize('hola')).rejects.toThrow();
    },
  );

  it('returns audio and records usage on success', async () => {
    fetchReturning(200);
    const u = usage();
    const svc = new TtsService(settingsFor(okKey), u);
    const buf = await svc.synthesize('hola');
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(u.record).toHaveBeenCalled();
  });

  it('caps the text it sends so a huge lesson cannot run up cost', async () => {
    const spy = fetchReturning(200);
    const svc = new TtsService(settingsFor(okKey), usage());
    await svc.synthesize('a'.repeat(9000));
    const body = JSON.parse(
      (spy.mock.calls[0] as unknown as [string, { body: string }])[1].body,
    ) as { text: string };
    expect(body.text.length).toBe(2500);
  });
});

describe('TtsController (BUG-055)', () => {
  const res = () => {
    const r = {
      status: jest.fn(() => r),
      send: jest.fn(() => r),
      setHeader: jest.fn(() => r),
    };
    return r;
  };

  it('answers 204 (silent fallback) when there is no natural voice', async () => {
    const tts = { synthesize: async () => null } as unknown as TtsService;
    const ctl = new TtsController(tts);
    const r = res();
    await ctl.narrate({ text: 'hola' }, r as never);
    expect(r.status).toHaveBeenCalledWith(204);
  });

  it('never leaks a status code or provider name to the learner', async () => {
    const tts = {
      synthesize: async () => {
        throw new Error('TTS provider error (503) from api.elevenlabs.io');
      },
    } as unknown as TtsService;
    const ctl = new TtsController(tts);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    let message = '';
    try {
      await ctl.narrate({ text: 'hola' }, res() as never);
    } catch (e) {
      message = (e as { message: string }).message;
    }

    expect(message).toBeTruthy();
    expect(message).not.toMatch(/\d{3}/); // no status code
    expect(message.toLowerCase()).not.toContain('elevenlabs');
    expect(message.toLowerCase()).not.toContain('tts');
    expect(message.toLowerCase()).not.toContain('narrate');
  });

  it('rejects an empty narration request', async () => {
    const tts = { synthesize: async () => null } as unknown as TtsService;
    const ctl = new TtsController(tts);
    await expect(ctl.narrate({ text: '   ' }, res() as never)).rejects.toThrow();
  });
});
