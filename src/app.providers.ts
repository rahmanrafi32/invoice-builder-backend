import { ClassSerializerInterceptor, Provider } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';

/**
 * App-wide guards, interceptors and filters (registered through DI so they can
 * inject dependencies). Kept out of app.module.ts so tests can reuse them without importing AppModule
 * (whose ConfigModule.forRoot() would load the local .env file).
 */
export const GLOBAL_PROVIDERS: Provider[] = [
  // Guards run in registration order: rate limit first, then authentication.
  { provide: APP_GUARD, useClass: ThrottlerGuard },
  { provide: APP_GUARD, useClass: JwtAuthGuard },
  { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
  // Applies @Exclude() (e.g. password hashes) to every response.
  { provide: APP_INTERCEPTOR, useClass: ClassSerializerInterceptor },
  { provide: APP_FILTER, useClass: AllExceptionsFilter },
];
