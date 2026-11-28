import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { TtsService } from './tts.service';
import { TtsController } from './tts.controller';

@Module({
  imports: [SettingsModule],
  controllers: [TtsController],
  providers: [TtsService],
  exports: [TtsService],
})
export class TtsModule {}
