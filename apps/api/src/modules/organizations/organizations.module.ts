import { Module } from '@nestjs/common';
import { MembersModule } from '../members/members.module.js';
import { RolesModule } from '../roles/roles.module.js';
import { UsersModule } from '../users/users.module.js';
import { InvitationsService } from './application/invitations.service.js';
import { OrganizationsService } from './application/organizations.service.js';
import { OrganizationRepository } from './domain/organization.repository.js';
import { TypeOrmOrganizationRepository } from './infrastructure/typeorm-organization.repository.js';
import { InvitationsResolver } from './presentation/graphql/invitations.resolver.js';
import { OrganizationsResolver } from './presentation/graphql/organizations.resolver.js';

/** A3: organizations above workspaces. A5: every workspace is in one, and people join by invitation. */
@Module({
  imports: [MembersModule, RolesModule, UsersModule],
  providers: [
    OrganizationsService,
    OrganizationsResolver,
    InvitationsService,
    InvitationsResolver,
    { provide: OrganizationRepository, useClass: TypeOrmOrganizationRepository },
  ],
  exports: [OrganizationsService, InvitationsService],
})
export class OrganizationsModule {}
