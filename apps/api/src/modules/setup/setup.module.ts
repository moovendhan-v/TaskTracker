import { Module } from '@nestjs/common';
import { AuthModule } from '../../core/auth/auth.module.js';
import { SetupService } from './application/setup.service.js';
import { SetupTokenService } from './application/setup-token.service.js';
import { SetupRepository } from './domain/setup.repository.js';
import { TypeOrmSetupRepository } from './infrastructure/typeorm-setup.repository.js';
import { SetupResolver } from './presentation/graphql/setup.resolver.js';

/** First-run setup: create the first platform admin on a fresh instance (A5). */
@Module({
  imports: [AuthModule],
  providers: [SetupService, SetupTokenService, SetupResolver, { provide: SetupRepository, useClass: TypeOrmSetupRepository }],
})
export class SetupModule {}
