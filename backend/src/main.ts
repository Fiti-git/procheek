import 'reflect-metadata';

const sentryDsn = process.env.SENTRY_DSN;
if (sentryDsn) {
  // Must be imported and initialized BEFORE any Nest / express imports.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Sentry = require('@sentry/node');
  Sentry.init({
    dsn: sentryDsn,
    environment: process.env.NODE_ENV || 'development',
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE || '0.1'),
  });
}

import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { SentryExceptionFilter } from './common/sentry.filter';
import { runSqlMigrations } from './database/run-migrations';

async function bootstrap() {
  // Fail fast in production if critical secrets are missing/weak, so the app
  // never runs with forgeable tokens or an unusable key vault.
  if (process.env.NODE_ENV === 'production') {
    const jwt = process.env.JWT_SECRET;
    if (!jwt || jwt.length < 16 || jwt === 'dev-secret') {
      // eslint-disable-next-line no-console
      console.error(
        '[security] JWT_SECRET must be set to a strong value in production.',
      );
      process.exit(1);
    }
    const enc = process.env.APP_ENCRYPTION_KEY;
    if (!enc || enc.length < 16) {
      // eslint-disable-next-line no-console
      console.warn(
        '[security] APP_ENCRYPTION_KEY is unset/weak — the admin key vault will be unavailable.',
      );
    }
  }

  try {
    const { applied } = await runSqlMigrations();
    if (applied.length) {
      // eslint-disable-next-line no-console
      console.log(`[migrations] applied ${applied.length}: ${applied.join(', ')}`);
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[migrations] failed to apply:', (err as Error).message);
  }

  const app = await NestFactory.create(AppModule, {
    bodyParser: false,
  });
  // Security headers (CSP, HSTS, X-Frame-Options, etc.). This is a JSON API
  // behind nginx, so the default CSP is safe and does not serve HTML.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const helmet = require('helmet');
  app.use(helmet());
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const express = require('express');
  // Preserve raw body only for the webhook route so HMAC verification stays exact.
  app.use('/api/payments/webhook', express.json({
    verify: (req: any, _res: any, buf: Buffer) => {
      req.rawBody = buf;
    },
  }));
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.setGlobalPrefix('api');
  const corsOrigins = (process.env.CORS_ORIGINS || 'https://procheck.mx,http://localhost:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  app.enableCors({
    origin: corsOrigins,
    credentials: true,
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalFilters(new SentryExceptionFilter());

  if (process.env.SWAGGER_ENABLED !== 'false') {
    const config = new DocumentBuilder()
      .setTitle('PROCHEECK API')
      .setDescription('Safety training & certification platform — NOM/STPS compliance')
      .setVersion('0.1')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = Number(process.env.PORT) || 4000;
  await app.listen(port);
  // eslint-disable-next-line no-console
  console.log(`PROCHEECK API listening on http://localhost:${port}/api`);
}
bootstrap();
