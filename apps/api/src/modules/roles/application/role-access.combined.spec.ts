import { describe, expect, it } from 'vitest';
import type { Permission } from '@taskflow/shared-types';
import type { PolicyRepository } from '../domain/policy.repository.js';
import type { WorkspaceRole } from '../domain/workspace-role.js';
import type { WorkspaceRoleRepository } from '../domain/workspace-role.repository.js';
import { RoleAccessService } from './role-access.service.js';

const WS = 'ws-1';

function role(id: string, permissions: Permission[], inline: WorkspaceRole['inlinePolicy'] = { statements: [] }): WorkspaceRole {
  return { id, workspaceId: WS, name: id, systemKey: null, permissions, inlinePolicy: inline, createdAt: new Date(), updatedAt: new Date() };
}

/** A RoleAccessService over fixed roles and no attached policies, enough to exercise multi-role evaluation. */
function serviceFor(roles: WorkspaceRole[]): RoleAccessService {
  const byId = new Map(roles.map((item) => [item.id, item]));
  const rolesRepo = { findInWorkspace: async (_ws: string, id: string) => byId.get(id) ?? null } as unknown as WorkspaceRoleRepository;
  const policiesRepo = { listAttachments: async () => [], findMany: async () => [] } as unknown as PolicyRepository;
  return new RoleAccessService(rolesRepo, policiesRepo);
}

describe('RoleAccessService.forRolesWithGrants (group access)', () => {
  it('unions the permissions of every role the person holds (own role + department roles)', async () => {
    const service = serviceFor([role('own', ['task.view']), role('dept', ['task.create', 'doc.view'])]);
    const access = await service.forRolesWithGrants(WS, ['own', 'dept'], []);
    expect(access?.permissions).toEqual(expect.arrayContaining(['task.view', 'task.create', 'doc.view']));
  });

  it('lets a deny in one role win over an allow in another (deny wins across roles)', async () => {
    const service = serviceFor([
      role('own', ['task.view', 'task.create']),
      role('dept', ['doc.view'], { statements: [{ effect: 'deny', permissions: ['task.create'] }] }),
    ]);
    const access = await service.forRolesWithGrants(WS, ['own', 'dept'], []);
    expect(access?.permissions).toContain('task.view');
    expect(access?.permissions).toContain('doc.view');
    expect(access?.permissions).not.toContain('task.create');
  });

  it('ignores role ids that no longer exist and de-duplicates', async () => {
    const service = serviceFor([role('own', ['task.view'])]);
    const access = await service.forRolesWithGrants(WS, ['own', 'own', 'gone'], []);
    expect(access?.permissions).toEqual(['task.view']);
  });

  it('returns null when none of the roles exist', async () => {
    const service = serviceFor([role('own', ['task.view'])]);
    expect(await service.forRolesWithGrants(WS, ['gone', 'also-gone'], [])).toBeNull();
  });
});
