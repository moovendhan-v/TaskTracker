import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { RequirePlatformAdmin } from '../../../../core/access/require-platform-admin.decorator.js';
import { CurrentActor } from '../../../../core/http/decorators/current-actor.decorator.js';
import type { Actor } from '../../../../core/http/types/authenticated-request.js';
import { PlatformSettingsService } from '../../application/platform-settings.service.js';
import { PlatformSettingGql, UpdatePlatformSettingsInput } from './platform-settings.types.js';

/** SUPER_ADMIN only; everyone else gets NOT_FOUND. */
@Resolver()
@RequirePlatformAdmin()
export class PlatformSettingsResolver {
  constructor(private readonly settings: PlatformSettingsService) {}

  @Query(() => [PlatformSettingGql], { description: 'Platform-wide runtime settings and whether each is set. Secret values are never returned.' })
  platformSettings(): Promise<PlatformSettingGql[]> {
    return this.settings.list();
  }

  @Mutation(() => Boolean, { description: 'Set or clear platform settings (an empty value clears the override). Applies without a restart.' })
  async updatePlatformSettings(@Args('input') input: UpdatePlatformSettingsInput, @CurrentActor() actor: Actor): Promise<boolean> {
    await this.settings.update(actor, input.entries);
    return true;
  }
}
