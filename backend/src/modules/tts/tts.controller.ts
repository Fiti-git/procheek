import {
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { TtsService } from './tts.service';

@UseGuards(AuthGuard('jwt'))
@Controller('tts')
export class TtsController {
  constructor(private readonly tts: TtsService) {}

  /** Lets the frontend decide whether to use natural voice or fall back. */
  @Get('status')
  async status() {
    return { available: await this.tts.isAvailable() };
  }

  /**
   * POST { text } → audio/mpeg stream. 204 when no provider is configured so
   * the client falls back to browser speech without treating it as an error.
   */
  @Post('narrate')
  async narrate(@Body() body: { text?: string }, @Res() res: Response) {
    const text = (body?.text || '').trim();
    if (!text) {
      throw new HttpException(
        'No hay texto para narrar.',
        HttpStatus.BAD_REQUEST,
      );
    }
    let audio: Buffer | null;
    try {
      audio = await this.tts.synthesize(text);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[TtsController] synthesize failed:', (e as Error)?.message ?? e);
      // The learner must never see a raw status code or a provider name.
      // The client treats this as "narration unavailable" and falls back to
      // the browser voice; the lesson itself is never blocked by audio.
      throw new HttpException(
        'La narración no está disponible en este momento.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    if (!audio) {
      res.status(HttpStatus.NO_CONTENT).send();
      return;
    }
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(audio);
  }
}
