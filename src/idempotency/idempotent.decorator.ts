import { applyDecorators, UseInterceptors } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import {
  IDEMPOTENCY_KEY_HEADER,
  IdempotencyInterceptor,
} from './idempotency.interceptor';

/** Makes a (POST) route safe to retry with an `Idempotency-Key` header. */
export const Idempotent = () =>
  applyDecorators(
    UseInterceptors(IdempotencyInterceptor),
    ApiHeader({
      name: IDEMPOTENCY_KEY_HEADER,
      required: false,
      description:
        'Unique key (e.g. a UUID) per logical request. Retrying with the same key returns the original response instead of creating a duplicate.',
    }),
  );
