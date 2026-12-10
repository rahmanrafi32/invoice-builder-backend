import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable, tap } from 'rxjs';

/** Logs method, URL, status and latency of every handled request. */
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();

    const http = context.switchToHttp();
    const { method, originalUrl } = http.getRequest<Request>();
    const startedAt = Date.now();

    return next.handle().pipe(
      tap({
        next: () => {
          const { statusCode } = http.getResponse<Response>();
          this.logger.log(
            `${method} ${originalUrl} ${statusCode} ${Date.now() - startedAt}ms`,
          );
        },
        error: (err: { status?: number }) => {
          this.logger.warn(
            `${method} ${originalUrl} ${err?.status ?? 500} ${Date.now() - startedAt}ms`,
          );
        },
      }),
    );
  }
}
