import { Logger, Module, OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Course } from './course.entity';
import { CourseModule as CourseModuleEntity } from './course-module.entity';
import { ModuleBlock } from './module-block.entity';
import { CoursesService } from './courses.service';
import { CoursesController } from './courses.controller';
import { BlocksService } from './blocks.service';
import { BlocksController } from './blocks.controller';
import { Enrollment } from '../enrollments/enrollment.entity';
import { BlockCompletion } from '../enrollments/block-completion.entity';
import { ModuleCompletion } from '../enrollments/module-completion.entity';
import { CertificatesModule } from '../certificates/certificates.module';
import { GamificationModule } from '../gamification/gamification.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Course,
      CourseModuleEntity,
      ModuleBlock,
      Enrollment,
      BlockCompletion,
      ModuleCompletion,
    ]),
    CertificatesModule,
    GamificationModule,
  ],
  controllers: [CoursesController, BlocksController],
  providers: [CoursesService, BlocksService],
  exports: [CoursesService, BlocksService],
})
export class CoursesModule implements OnModuleInit {
  private readonly logger = new Logger(CoursesModule.name);
  constructor(
    private readonly courses: CoursesService,
    private readonly blocks: BlocksService,
  ) {}

  async onModuleInit() {
    const res = await this.courses.seedIfEmpty();
    if (res.seeded > 0) {
      this.logger.log(`Course catalog seeded (${res.seeded} rows)`);
    }
    const mods = await this.courses.seedModulesIfEmpty();
    if (mods.modulesCreated > 0) {
      this.logger.log(`Course modules seeded (${mods.modulesCreated} modules / ${mods.coursesSeeded} courses)`);
    }
    try {
      const b = await this.blocks.seedReference();
      if (b.modulesSeeded > 0) {
        this.logger.log(`Interactive blocks seeded on ${b.modulesSeeded} NOM-002 module(s)`);
      }
    } catch (e) {
      this.logger.warn(`Block seed skipped: ${(e as Error).message}`);
    }
  }
}
