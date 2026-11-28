import { Injectable, Logger } from '@nestjs/common';
import { SettingsService } from '../settings/settings.service';
import { AiUsageService } from '../ai-policy/ai-usage.service';

// A warm, natural Spanish-friendly default voice (ElevenLabs "Sarah").
// Overridable via the elevenlabs_voice_id setting / ELEVENLABS_VOICE_ID.
const DEFAULT_VOICE_ID = 'EXAVITQu4vr4xnSDxMaL';
const MODEL_ID = 'eleven_multilingual_v2';

@Injectable()
export class TtsService {
  private readonly logger = new Logger(TtsService.name);

  constructor(
    private readonly settings: SettingsService,
    private readonly usage: AiUsageService,
  ) {}

  /** True when a usable ElevenLabs key is configured (DB or .env). */
  async isAvailable(): Promise<boolean> {
    const key = await this.settings.resolve('elevenlabs_api_key');
    return !!key;
  }

  /**
   * Synthesizes `text` to an MP3 buffer via ElevenLabs. Returns null when no
   * key is configured (caller should fall back to browser speech) and throws
   * on an actual API error so the caller can surface it.
   */
  async synthesize(text: string): Promise<Buffer | null> {
    const apiKey = await this.settings.resolve('elevenlabs_api_key');
    if (!apiKey) return null;

    const voiceId =
      (await this.settings.resolve('elevenlabs_voice_id')) || DEFAULT_VOICE_ID;

    // Guard against runaway payloads / cost — cap the text length.
    const clean = text.slice(0, 2500);

    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(
        voiceId,
      )}`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text: clean,
          model_id: MODEL_ID,
          voice_settings: { stability: 0.5, similarity_boost: 0.75 },
        }),
      },
    );

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      this.logger.error(`ElevenLabs TTS failed (${res.status}): ${detail}`);
      throw new Error(`TTS provider error (${res.status})`);
    }

    const arrayBuf = await res.arrayBuffer();
    // Record character-based cost for the monthly spend estimate.
    await this.usage.record({
      kind: 'tts',
      input: clean.slice(0, 80),
      summary: `${clean.length} caracteres`,
      chars: clean.length,
    });
    return Buffer.from(arrayBuf);
  }
}
