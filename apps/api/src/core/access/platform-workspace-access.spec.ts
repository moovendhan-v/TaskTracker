import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../../config/env.schema.js';
import { AccessService } from './access.service.js';
import type { MembershipReader } from './membership-reader.port.js';

const admin = { id: 'admin', email: '', name: '', image: null, platformRole: 'SUPER_ADMIN' as const, emailVerified: true };
function fixture(twoStep: boolean, required = true) {
  const reader = {
    platformWorkspaceTwoStep: vi.fn().mockResolvedValue('off'),
    hasTwoStep: vi.fn().mockResolvedValue(twoStep),
    findGrant: vi.fn().mockResolvedValue(null),
    findOrganizationGrant: vi.fn().mockResolvedValue(null),
  };
  const service = new AccessService(reader as MembershipReader, { PLATFORM_ADMIN_REQUIRE_TWO_STEP: required } as Env);
  return { reader, service };
}
describe('platform workspace authority', () => {
  it('grants an authenticated platform administrator full workspace permissions regardless of local role', async () => {
    const { reader, service } = fixture(true);
    const access = await service.resolve(admin, 'workspace');
    expect(access?.viaPlatformRole).toBe(true);
    expect(access?.permissions.has('members.manage')).toBe(true);
    expect(reader.findGrant).not.toHaveBeenCalled();
  });
  it('requires the platform or tenant second factor before elevating', async () => {
    const { reader, service } = fixture(false, false);
    reader.platformWorkspaceTwoStep.mockResolvedValue('admins');
    expect(await service.resolve(admin, 'workspace')).toBeNull();
    expect(await fixture(false).service.resolve(admin, 'workspace')).toBeNull();
  });
  it('keeps ordinary members out of platform resolution and rejects missing workspaces', async () => {
    const { reader, service } = fixture(true);
    expect(await service.resolve({...admin, platformRole:'USER'}, 'workspace')).toBeNull();
    expect(reader.platformWorkspaceTwoStep).not.toHaveBeenCalled();
    reader.platformWorkspaceTwoStep.mockResolvedValue(null);
    expect(await service.resolve(admin,'missing')).toBeNull();
  });
});
