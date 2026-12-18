import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Enrollment } from './enrollment.entity';
import { ModuleCompletion } from './module-completion.entity';
import { VideoWatch } from './video-watch.entity';
import { EnrollmentsService } from './enrollments.service';
import { EnrollmentsController } from './enrollments.controller';
import { User } from '../users/user.entity';
import { Course } from '../courses/course.entity';
import { CourseModule as CourseModuleEntity } from '../courses/course-module.entity';
import { ModuleBlock } from '../courses/module-block.entity';
import { BlockCompletion } from './block-completion.entity';
import { CertificatesModule } from '../certificates/certificates.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Enrollment, ModuleCompletion, VideoWatch, User, Course, CourseModuleEntity, ModuleBlock, BlockCompletion]),
    CertificatesModule,
  ],
  controllers: [EnrollmentsController],
  providers: [EnrollmentsService],
  exports: [EnrollmentsService],
})
export class EnrollmentsModule {}
