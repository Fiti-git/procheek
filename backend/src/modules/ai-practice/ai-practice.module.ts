import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SettingsModule } from '../settings/settings.module';
import { AiPolicyModule } from '../ai-policy/ai-policy.module';
import { Course } from '../courses/course.entity';
import { CourseModule as CourseModuleEntity } from '../courses/course-module.entity';
import { ModuleBlock } from '../courses/module-block.entity';
import { AiPracticeService } from './ai-practice.service';
import { AiPracticeController } from './ai-practice.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([Course, CourseModuleEntity, ModuleBlock]),
    SettingsModule,
    AiPolicyModule,
  ],
  controllers: [AiPracticeController],
  providers: [AiPracticeService],
})
export class AiPracticeModule {}
