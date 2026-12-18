import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { HealthModule } from './modules/health/health.module';
import { MailModule } from './modules/mail/mail.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { CompaniesModule } from './modules/companies/companies.module';
import { CoursesModule } from './modules/courses/courses.module';
import { EnrollmentsModule } from './modules/enrollments/enrollments.module';
import { QuizzesModule } from './modules/quizzes/quizzes.module';
import { CertificatesModule } from './modules/certificates/certificates.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { CfdiModule } from './modules/cfdi/cfdi.module';
import { UploadsModule } from './modules/uploads/uploads.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { SearchModule } from './modules/search/search.module';
import { LibraryModule } from './modules/library/library.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { SupportModule } from './modules/support/support.module';
import { AuditModule } from './modules/audit/audit.module';
import { SalesModule } from './modules/sales/sales.module';
import { TrainingModule } from './modules/training/training.module';
import { AiCoachModule } from './modules/ai-coach/ai-coach.module';
import { GamificationModule } from './modules/gamification/gamification.module';
import { SettingsModule } from './modules/settings/settings.module';
import { TtsModule } from './modules/tts/tts.module';
import { AiAuthoringModule } from './modules/ai-authoring/ai-authoring.module';
import { AiPolicyModule } from './modules/ai-policy/ai-policy.module';
import { AiPracticeModule } from './modules/ai-practice/ai-practice.module';
import { AiNudgeModule } from './modules/ai-nudge/ai-nudge.module';
import { AiStudyPlanModule } from './modules/ai-study-plan/ai-study-plan.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    // Global rate limiting: 120 requests / minute per IP by default. Protects
    // auth and all endpoints from brute-force / hammering.
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }]),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get<string>('DB_HOST', 'localhost'),
        port: Number(config.get<string>('DB_PORT', '5432')),
        username: config.get<string>('DB_USER', 'postgres'),
        password: config.get<string>('DB_PASSWORD', 'postgres'),
        database: config.get<string>('DB_NAME', 'procheeck'),
        autoLoadEntities: true,
        synchronize: config.get<string>('TYPEORM_SYNC', 'false') === 'true',
      }),
    }),
    HealthModule,
    MailModule,
    AuthModule,
    UsersModule,
    CompaniesModule,
    CoursesModule,
    EnrollmentsModule,
    QuizzesModule,
    CertificatesModule,
    PaymentsModule,
    CfdiModule,
    UploadsModule,
    AnalyticsModule,
    SearchModule,
    LibraryModule,
    NotificationsModule,
    SupportModule,
    AuditModule,
    SalesModule,
    TrainingModule,
    AiCoachModule,
    GamificationModule,
    SettingsModule,
    TtsModule,
    AiAuthoringModule,
    AiPolicyModule,
    AiPracticeModule,
    AiNudgeModule,
    AiStudyPlanModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
