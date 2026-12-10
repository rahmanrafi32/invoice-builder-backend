import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { User } from '../../users/entities/user.entity';

/**
 * Injects the authenticated user (set by a Passport strategy) into a handler.
 * Optionally pass a property name: `@CurrentUser('id') userId: string`.
 */
export const CurrentUser = createParamDecorator(
  (property: keyof User | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest<Request>();
    const user = request.user as User;
    return property ? user?.[property] : user;
  },
);
