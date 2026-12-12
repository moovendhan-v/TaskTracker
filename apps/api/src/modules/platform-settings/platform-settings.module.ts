import { Global, Module } from '@nestjs/common';
import { PlatformAdminGuard } from '../../core/access/platform-admin.guard.js';
import { RuntimeSettings } from '../../core/config/runtime-settings.port.js';
import { PlatformSettingsService } from './application/platform-settings.service.js';
import { PlatformSettingsRepository } from './domain/platform-settings.repository.js';
import { TypeOrmPlatformSettingsRepository } from './infrastructure/typeorm-platform-settings.repository.js';
import { PlatformSettingsResolver } from './presentation/graphql/platform-settings.resolver.js';

/**
 * Platform-wide runtime settings, set from the SUPER_ADMIN console. Global so core services (the
 * mailer, the CAPTCHA verifier) can read the effective values through the RuntimeSettings port
 * without importing this module and without a dependency cycle.
 */
@Global()
@Module({
  providers: [
    PlatformAdminGuard,
    PlatformSettingsService,
    PlatformSettingsResolver,
    { provide: PlatformSettingsRepository, useClass: TypeOrmPlatformSettingsRepository },
    { provide: RuntimeSettings, useExisting: PlatformSettingsService },
  ],
  exports: [PlatformSettingsService, RuntimeSettings],
})
export class PlatformSettingsModule {}
