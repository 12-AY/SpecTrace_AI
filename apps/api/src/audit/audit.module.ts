import { Module } from '@nestjs/common';
import { AuditController } from './audit.controller';
import { AuditService } from './audit.service';
import { AuditWriter } from './audit.writer';

@Module({ controllers: [AuditController], providers: [AuditWriter, AuditService], exports: [AuditWriter] })
export class AuditModule {}
