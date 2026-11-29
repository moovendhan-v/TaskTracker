import type { NewSpace, Space } from './space.js';

import type { SpaceSidebarCountsResponse } from '@taskflow/shared-types';

export abstract class SpaceRepository {
  /** Every project's sidebar counts, for the caller (row-level security hides what they can't see). */
  abstract sidebarCounts(workspaceId: string, userId: string): Promise<SpaceSidebarCountsResponse[]>;
  abstract listByWorkspace(workspaceId: string): Promise<Space[]>;
  abstract findInWorkspace(workspaceId: string, spaceId: string): Promise<Space | null>;
  abstract create(space: NewSpace): Promise<Space>;
  abstract save(space: Space): Promise<Space>;
  abstract delete(workspaceId: string, spaceId: string): Promise<void>;
}
