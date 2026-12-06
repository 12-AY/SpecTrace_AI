import { Controller, Get } from '@nestjs/common';
import { Public } from './authz/decorators/markers';

@Controller('health')
export class HealthController {
  @Public()
  @Get()
  check() {
    return { status: 'ok' };
  }
}
