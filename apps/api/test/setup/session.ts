import type { INestApplication } from '@nestjs/common';
import { SessionService } from '../../src/auth/session.service';

/** Cookie header value for a user, issued directly (tests of other features need not go through login). */
export const cookieFor = (app: INestApplication, userId: string): string => `st_session=${app.get(SessionService).issue(userId)}`;
