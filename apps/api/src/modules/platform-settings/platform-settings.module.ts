import { Module } from '@nestjs/common';
import { PlatformAdminGuard } from '../../core/access/platform-admin.guard.js';
import { PlatformSettingsService } from './application/platform-settings.service.js';
import { PlatformSettingsRepository } from './domain/platform-settings.repository.js';
import { TypeOrmPlatformSettingsRepository } from './infrastructure/typeorm-platform-settings.repository.js';
import { PlatformSettingsResolver } from './presentation/graphql/platform-settings.resolver.js';

/** Platform-wide runtime settings, set from the SUPER_ADMIN console. */
@Module({
  providers: [
    PlatformAdminGuard,
    PlatformSettingsService,
    PlatformSettingsResolver,
    { provide: PlatformSettingsRepository, useClass: TypeOrmPlatformSettingsRepository },
  ],
  exports: [PlatformSettingsService],
})
export class PlatformSettingsModule {}
