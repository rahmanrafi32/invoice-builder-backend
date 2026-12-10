import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { EnvironmentVariables } from './config/env.validation';
import { IDEMPOTENT_REPLAYED_HEADER } from './idempotency/idempotency.interceptor';

/**
 * HTTP-level configuration shared by `main.ts` and the e2e tests, so tests
 * exercise exactly what runs in production.
 */
export function configureApp(app: NestExpressApplication): void {
  const config =
    app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);
  const logger = new Logger('Bootstrap');

  // Behind Azure's load balancer: trust X-Forwarded-* so rate limiting sees client IPs.
  app.set('trust proxy', 1);
  app.use(helmet());

  const corsOrigins = config
    .get('CORS_ORIGINS', { infer: true })
    ?.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (!corsOrigins?.length) {
    // Kept permissive for backward compatibility; set CORS_ORIGINS to lock it down.
    logger.warn('CORS_ORIGINS is not set: accepting requests from any origin');
  }
  app.enableCors({
    origin: corsOrigins?.length ? corsOrigins : true,
    exposedHeaders: [IDEMPOTENT_REPLAYED_HEADER],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // strip properties that are not declared in the DTO
      transform: true, // build DTO instances (enables defaults and @Type conversions)
    }),
  );
}
