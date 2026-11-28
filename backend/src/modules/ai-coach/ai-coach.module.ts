import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import { AiCoachMessage } from './ai-coach-message.entity';
import { AiCoachService } from './ai-coach.service';
import { AiCoachController } from './ai-coach.controller';
import { CourseModule as CourseModuleEntity } from '../courses/course-module.entity';
import { Course } from '../courses/course.entity';
import { ModuleBlock } from '../courses/module-block.entity';
import { SettingsModule } from '../settings/settings.module';
import { AiPolicyModule } from '../ai-policy/ai-policy.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AiCoachMessage,
      CourseModuleEntity,
      Course,
      ModuleBlock,
    ]),
    ConfigModule,
    SettingsModule,
    AiPolicyModule,
  ],
  controllers: [AiCoachController],
  providers: [AiCoachService],
  exports: [AiCoachService],
})
export class AiCoachModule {}
