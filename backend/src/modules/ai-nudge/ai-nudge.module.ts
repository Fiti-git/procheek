import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SettingsModule } from '../settings/settings.module';
import { AiPolicyModule } from '../ai-policy/ai-policy.module';
import { Enrollment } from '../enrollments/enrollment.entity';
import { Course } from '../courses/course.entity';
import { LearnerStats } from '../gamification/learner-stats.entity';
import { AiNudgeService } from './ai-nudge.service';
import { AiNudgeController } from './ai-nudge.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([Enrollment, Course, LearnerStats]),
    SettingsModule,
    AiPolicyModule,
  ],
  controllers: [AiNudgeController],
  providers: [AiNudgeService],
})
export class AiNudgeModule {}
