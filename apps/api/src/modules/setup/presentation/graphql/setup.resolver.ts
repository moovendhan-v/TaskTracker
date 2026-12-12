import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../../../core/http/decorators/public.decorator.js';
import { SetupService } from '../../application/setup.service.js';
import { CompleteSetupInput, SetupStatusGql } from './setup.types.js';

const PER_MINUTE = (limit: number) => ({ default: { limit, ttl: 60_000 } });

/**
 * First-run setup. Both operations are @Public: there is no account to authenticate as until the
 * admin is created. completeSetup is gated by the claim token and refused once an admin exists.
 */
@Resolver(() => SetupStatusGql)
export class SetupResolver {
  constructor(private readonly setupService: SetupService) {}

  @Public()
  @Query(() => SetupStatusGql, { description: 'Whether first-run setup still needs to create the platform admin.' })
  @Throttle(PER_MINUTE(60))
  setupStatus(): Promise<SetupStatusGql> {
    return this.setupService.status();
  }

  @Public()
  @Mutation(() => Boolean, { description: 'Creates the first platform admin from the setup wizard. Needs the claim token; refused once an admin exists.' })
  @Throttle(PER_MINUTE(10))
  async completeSetup(@Args('input') input: CompleteSetupInput): Promise<boolean> {
    await this.setupService.complete(input);
    return true;
  }
}
