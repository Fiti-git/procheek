import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppSetting } from '../settings/app-setting.entity';
import { AiUsageLog } from './ai-usage-log.entity';
import { AiPolicyService } from './ai-policy.service';
import { AiUsageService } from './ai-usage.service';
import { AiPolicyController } from './ai-policy.controller';

@Module({
  imports: [TypeOrmModule.forFeature([AppSetting, AiUsageLog])],
  controllers: [AiPolicyController],
  providers: [AiPolicyService, AiUsageService],
  exports: [AiPolicyService, AiUsageService],
})
export class AiPolicyModule {}
