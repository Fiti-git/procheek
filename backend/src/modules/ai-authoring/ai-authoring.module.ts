import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { AiPolicyModule } from '../ai-policy/ai-policy.module';
import { AiAuthoringService } from './ai-authoring.service';
import { AiAuthoringController } from './ai-authoring.controller';

@Module({
  imports: [SettingsModule, AiPolicyModule],
  controllers: [AiAuthoringController],
  providers: [AiAuthoringService],
})
export class AiAuthoringModule {}
