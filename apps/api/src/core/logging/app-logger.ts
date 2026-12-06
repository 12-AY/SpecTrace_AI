import { Injectable, LoggerService } from '@nestjs/common';
import { redact } from './redact';

type Level = 'debug' | 'info' | 'warn' | 'error';

/** JSON-lines logger (NFR-OBS-001). Every line is one JSON object; sensitive keys are redacted. */
@Injectable()
export class AppLogger implements LoggerService {
  constructor(private readonly sink: (line: string) => void = (line) => process.stdout.write(line + '\n')) {}

  write(level: Level, msg: string, fields: Record<string, unknown> = {}): void {
    this.sink(JSON.stringify({ time: new Date().toISOString(), level, msg, ...(redact(fields) as object) }));
  }
  debug(msg: unknown, fields?: Record<string, unknown>) { this.write('debug', String(msg), fields); }
  info(msg: unknown, fields?: Record<string, unknown>) { this.write('info', String(msg), fields); }
  warn(msg: unknown, fields?: Record<string, unknown>) { this.write('warn', String(msg), fields); }
  error(msg: unknown, fields?: Record<string, unknown>) { this.write('error', String(msg), fields); }

  // Nest's LoggerService methods (framework messages).
  log(message: unknown, ...optional: unknown[]) { this.write('info', String(message), { context: optional.at(-1) }); }
  verbose(message: unknown) { this.write('debug', String(message)); }
  fatal(message: unknown) { this.write('error', String(message)); }
}
