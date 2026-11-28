import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SettingsModule } from '../settings/settings.module';
import { AiPolicyModule } from '../ai-policy/ai-policy.module';
import { Enrollment } from '../enrollments/enrollment.entity';
import { Course } from '../courses/course.entity';
import { CourseModule as CourseModuleEntity } from '../courses/course-module.entity';
import { ModuleCompletion } from '../enrollments/module-completion.entity';
import { AiStudyPlanService } from './ai-study-plan.service';
import { AiStudyPlanController } from './ai-study-plan.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Enrollment,
      Course,
      CourseModuleEntity,
      ModuleCompletion,
    ]),
    SettingsModule,
    AiPolicyModule,
  ],
  controllers: [AiStudyPlanController],
  providers: [AiStudyPlanService],
})
export class AiStudyPlanModule {}
