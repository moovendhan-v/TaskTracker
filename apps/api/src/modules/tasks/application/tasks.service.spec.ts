import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Permission, TaskStatusResponse } from '@taskflow/shared-types';
import type { UnitOfWork } from '../../../core/database/unit-of-work.port.js';
import { DomainError } from '../../../core/domain/domain-error.js';
import type { DomainEvent } from '../../../core/events/domain-event.js';
import { InProcessEventBus } from '../../../core/events/in-process-event-bus.js';
import type { Actor, WorkspaceAccess } from '../../../core/http/types/authenticated-request.js';
import type { CustomFieldsService } from '../../custom-fields/application/custom-fields.service.js';
import type { ListsService } from '../../lists/application/lists.service.js';
import type { MembersService } from '../../members/application/members.service.js';
import type { SpacesService } from '../../spaces/application/spaces.service.js';
import type { SprintsService } from '../../sprints/application/sprints.service.js';
import type { StatusesService } from '../../statuses/application/statuses.service.js';
import {
  InMemoryTaskActivityRepository,
  InMemoryTaskRelationRepository,
  InMemoryTaskRepository,
  InMemoryTaskWatcherRepository,
} from '../testing/in-memory-task.repository.js';
import { TasksService } from './tasks.service.js';

const WORKSPACE = '11111111-1111-4111-8111-111111111111';
const OTHER_WORKSPACE = '22222222-2222-4222-8222-222222222222';
const LIST = '33333333-3333-4333-8333-333333333333';
const OTHER_LIST = '44444444-4444-4444-8444-444444444444';
const SPACE = 'space-a';
const actor: Actor = { userId: 'user-1', platformRole: 'USER', ip: null };

const status = (id: string, name: string, category: TaskStatusResponse['category'], spaceId = SPACE): TaskStatusResponse => ({ id, spaceId, name, color: '#000000', category, position: 0, wipLimit: null });
const STATUSES = [status('s-todo', 'To do', 'unstarted'), status('s-doing', 'In progress', 'started'), status('s-done', 'Done', 'done'), status('s-other', 'Elsewhere', 'started', 'space-b')];

function accessWith(...permissions: Permission[]): WorkspaceAccess {
  return { workspaceId: WORKSPACE, roleId: 'role', permissions: new Set(permissions), readableFields: new Set(), spaceRules: [], viaPlatformRole: false };
}

describe('TasksService', () => {
  let repository: InMemoryTaskRepository;
  let activity: InMemoryTaskActivityRepository;
  let watchers: InMemoryTaskWatcherRepository;
  let members: Set<string>;
  const namesByUserId = vi.fn(async (_workspaceId: string, ids: readonly string[]) =>
    new Map(ids.filter((id) => members.has(id)).map((id) => [id, id === 'user-1' ? 'Ada' : 'Grace'])),
  );
  let service: TasksService;
  let events: DomainEvent[];

  beforeEach(() => {
    repository = new InMemoryTaskRepository();
    activity = new InMemoryTaskActivityRepository();
    watchers = new InMemoryTaskWatcherRepository();
    members = new Set(['user-1', 'user-2']);
    const lists = {
      getInWorkspace: async (_workspaceId: string, listId: string) => ({ id: listId, name: listId, spaceId: listId === 'destination-list' ? 'space-b' : SPACE }),
      listForWorkspace: async () => [
        { id: LIST, spaceId: SPACE },
        { id: OTHER_LIST, spaceId: SPACE },
        { id: 'destination-list', spaceId: 'space-b' },
      ],
    } as unknown as ListsService;
    namesByUserId.mockClear();
    const membersService = { namesByUserId } as unknown as MembersService;
    const spaces = { getInWorkspace: async () => ({ id: SPACE }) } as unknown as SpacesService;
    const sprints = {
      getPlannable: async (_workspaceId: string, sprintId: string) => ({ id: sprintId, spaceId: sprintId === 'other-space-sprint' ? 'space-b' : SPACE }),
    } as unknown as SprintsService;
    const statuses = {
      listForSpace: async (_w:string,s:string) => STATUSES.filter(status=>status.spaceId===s),
      byId: async () => new Map(STATUSES.map((item) => [item.id, item])),
      defaultFor: async () => STATUSES[0],
      getInWorkspace: async (_workspaceId: string, id: string) => {
        const found = STATUSES.find((item) => item.id === id);
        if (!found) throw DomainError.notFound('Status');
        return found;
      },
    } as unknown as StatusesService;
    const customFields = { normalizePatch: async (_w: string, _e: string, _s: string, patch: object) => patch } as unknown as CustomFieldsService;
    events = [];
    const eventBus = new InProcessEventBus();
    eventBus.subscribe(async (event) => {
      events.push(event);
    });
    // No database here: a savepoint just runs the work (a refused task throws before it writes).
    const unitOfWork = { run: (work: () => Promise<unknown>) => work(), savepoint: (work: () => Promise<unknown>) => work() } as unknown as UnitOfWork;
    service = new TasksService(repository, watchers, new InMemoryTaskRelationRepository(), activity, lists, membersService, spaces, sprints, statuses, customFields, eventBus, unitOfWork);
  });

  describe('updateMany (bulk edit)', () => {
    const access = accessWith('task.create', 'task.update');

    it('changes every task and records each change like a single edit', async () => {
      const a = await service.create(actor, access, LIST, { title: 'A' });
      const b = await service.create(actor, access, LIST, { title: 'B' });
      const result = await service.updateMany(actor, access, { taskIds: [a.id, b.id, a.id], priority: 'urgent', statusId: 's-doing' });
      expect(result).toEqual({ updatedIds: [a.id, b.id], failed: [] });
      for (const id of [a.id, b.id]) expect(await repository.findInWorkspace(WORKSPACE, id)).toMatchObject({ priority: 'urgent', statusId: 's-doing' });
      expect(events.filter((event) => event.type === 'task.updated')).toHaveLength(2);
    });

    it('reports a task that cannot change and still changes the others', async () => {
      const blocker = await service.create(actor, access, LIST, { title: 'Blocker' });
      const blocked = await service.create(actor, access, LIST, { title: 'Blocked' });
      const free = await service.create(actor, access, LIST, { title: 'Free' });
      await service.addRelation(actor, WORKSPACE, blocker.id, blocked.id, 'blocks');
      const result = await service.updateMany(actor, access, { taskIds: [blocked.id, free.id, 'missing-task'], statusId: 's-done' });
      expect(result.updatedIds).toEqual([free.id]);
      expect(result.failed.map((failure) => failure.taskId)).toEqual([blocked.id, 'missing-task']);
      expect(result.failed[0]?.message).toMatch(/Blocked by #/);
      expect(await repository.findInWorkspace(WORKSPACE, blocked.id)).toMatchObject({ statusId: 's-todo' });
    });

    it('refuses an empty change, no tasks, or too many tasks', async () => {
      const a = await service.create(actor, access, LIST, { title: 'A' });
      await expect(service.updateMany(actor, access, { taskIds: [a.id] })).rejects.toThrow(/status, priority or assignee/);
      await expect(service.updateMany(actor, access, { taskIds: [], priority: 'low' })).rejects.toThrow(/at least one/);
      await expect(service.updateMany(actor, access, { taskIds: Array.from({ length: 101 }, (_, i) => `t-${i}`), priority: 'low' })).rejects.toThrow(/at most 100/);
    });
  });

  it('moves the subtree and maps statuses while planning only the parent into the destination sprint', async () => {
    const access = accessWith('task.create', 'task.update', 'sprint.manage');
    const parent = await service.create(actor, access, LIST, { title: 'Parent', statusId: 's-doing' });
    const child = await service.create(actor, access, LIST, { title: 'Child', parentId: parent.id, statusId: 's-doing' });
    await service.update(actor, access, child.id, { sprintId: 'old-sprint' });
    await expect(service.relocate(actor, accessWith('task.update'), parent.id, LIST, 'space-b', 'destination-list', null)).rejects.toThrow();
    await expect(service.relocate(actor, access, parent.id, LIST, 'space-b', 'destination-list', 'wrong-space')).rejects.toThrow();
    const moved = await service.relocate(actor, access, parent.id, LIST, 'space-b', 'destination-list', 'other-space-sprint');
    expect(moved).toMatchObject({ id: parent.id, listId: 'destination-list', statusId: 's-other', sprintId: 'other-space-sprint' });
    expect(await repository.findInWorkspace(WORKSPACE, child.id)).toMatchObject({ parentId: parent.id, listId: 'destination-list', sprintId: null });
    await expect(service.relocate(actor, access, parent.id, LIST, SPACE, LIST, null)).rejects.toThrow(/moved/);
  });

  it('numbers tasks, appends them after the last position and starts them in the first not-started status', async () => {
    const first = await service.create(actor, accessWith('task.create'), LIST, { title: '  First  ' });
    const second = await service.create(actor, accessWith('task.create'), LIST, { title: 'Second' });

    expect(first).toMatchObject({ number: 1, title: 'First', statusId: 's-todo', status: { name: 'To do' }, priority: 'none', position: 1024, type: 'task' });
    expect(second).toMatchObject({ number: 2, position: 2048 });
    expect(await watchers.list(WORKSPACE, first.id)).toEqual(['user-1']);
  });

  it('needs task.assign to set an assignee and only assigns members', async () => {
    await expect(service.create(actor, accessWith('task.create'), LIST, { title: 'x', assigneeId: 'user-2' })).rejects.toThrow(/task.assign/);
    await expect(service.create(actor, accessWith('task.create', 'task.assign'), LIST, { title: 'x', assigneeId: 'stranger' })).rejects.toThrow(/member/);
  });

  it("only accepts statuses from the task's own space and tracks completion", async () => {
    const task = await service.create(actor, accessWith('task.create'), LIST, { title: 'Ship' });
    await expect(service.update(actor, accessWith('task.update'), task.id, { statusId: 's-other' })).rejects.toThrow(/another space/);
    const done = await service.update(actor, accessWith('task.update'), task.id, { statusId: 's-done' });
    expect(done.completedAt).not.toBeNull();
    const reopened = await service.update(actor, accessWith('task.update'), task.id, { statusId: 's-doing' });
    expect(reopened.completedAt).toBeNull();
  });

  it('records readable activity and publishes the changes', async () => {
    const task = await service.create(actor, accessWith('task.create', 'task.assign'), LIST, { title: 'Hand over', assigneeId: 'user-1' });
    await service.update(actor, accessWith('task.update', 'task.assign'), task.id, { assigneeId: 'user-2', statusId: 's-doing', priority: 'high' });

    const entries = await service.listActivity(WORKSPACE, task.id);
    expect(entries.map((entry) => [entry.field, entry.from, entry.to])).toEqual(
      expect.arrayContaining([
        ['status', 'To do', 'In progress'],
        ['priority', 'none', 'high'],
        ['assignee', 'Ada', 'Grace'],
      ]),
    );
    expect(events[1]).toMatchObject({ type: 'task.updated', facts: { assigneeId: 'user-2', previousAssigneeId: 'user-1', statusCategory: 'started' } });
    expect(await watchers.list(WORKSPACE, task.id)).toEqual(['user-1', 'user-2']);
  });

  it('uses one lookup for 100 assignees and none for an unrelated edit', async () => {
    const ids = Array.from({ length: 100 }, (_, index) => 'person-' + index);
    members = new Set(ids);
    const task = await service.create(actor, accessWith('task.create', 'task.assign'), LIST, {
      title: 'Review', assigneeIds: [...ids, 'person-0'],
    });
    expect(task.assigneeIds).toEqual(ids);
    expect(namesByUserId).toHaveBeenCalledExactlyOnceWith(WORKSPACE, ids);
    namesByUserId.mockClear();
    await service.update(actor, accessWith('task.update'), task.id, { title: 'Reviewed' });
    expect(namesByUserId).not.toHaveBeenCalled();
    expect(await service.listActivity(WORKSPACE, task.id)).not.toContainEqual(expect.objectContaining({ field: 'assignee' }));
  });

  it('checks permission before reading members and rejects the whole edit for an unknown assignee', async () => {
    const task = await service.create(actor, accessWith('task.create'), LIST, { title: 'Review' });
    const patch = { assigneeIds: ['user-2', 'stranger'] };
    await expect(service.update(actor, accessWith('task.update'), task.id, patch)).rejects.toThrow(/task.assign/);
    expect(namesByUserId).not.toHaveBeenCalled();
    await expect(service.update(actor, accessWith('task.update', 'task.assign'), task.id, patch)).rejects.toThrow(/member/);
    expect(namesByUserId).toHaveBeenCalledExactlyOnceWith(WORKSPACE, patch.assigneeIds);
    expect((await service.get(WORKSPACE, task.id)).assigneeIds).toEqual([]);
    expect(events).toHaveLength(1);
  });

  it('allows replacing a former member and resolves both history labels in one lookup', async () => {
    const task = await service.create(actor, accessWith('task.create', 'task.assign'), LIST, { title: 'Review', assigneeId: 'user-1' });
    members.delete('user-1');
    namesByUserId.mockClear();
    await service.update(actor, accessWith('task.update', 'task.assign'), task.id, { assigneeIds: ['user-2'] });
    expect(namesByUserId).toHaveBeenCalledExactlyOnceWith(WORKSPACE, ['user-1', 'user-2']);
    expect(await service.listActivity(WORKSPACE, task.id)).toContainEqual(expect.objectContaining({ field: 'assignee', from: 'Someone', to: 'Grace' }));
  });

  it('supports assigning multiple members and keeps all as watchers', async () => {
    const task = await service.create(actor, accessWith('task.create', 'task.assign'), LIST, {
      title: 'Pair programming',
      assigneeIds: ['user-1', 'user-2'],
    });
    expect(task.assigneeIds).toEqual(['user-1', 'user-2']);
    expect(task.assigneeId).toBe('user-1');
    expect(await watchers.list(WORKSPACE, task.id)).toEqual(expect.arrayContaining(['user-1', 'user-2']));

    const updated = await service.update(actor, accessWith('task.update', 'task.assign'), task.id, {
      assigneeIds: ['user-2'],
    });
    expect(updated.assigneeIds).toEqual(['user-2']);
    expect(updated.assigneeId).toBe('user-2');
  });

  it('keeps subtasks in their parent list and limits nesting', async () => {
    const parent = await service.create(actor, accessWith('task.create'), LIST, { title: 'Parent' });
    await expect(service.create(actor, accessWith('task.create'), OTHER_LIST, { title: 'Wrong list', parentId: parent.id })).rejects.toThrow(/same list/);
    let current = parent;
    for (let level = 1; level <= 3; level += 1) current = await service.create(actor, accessWith('task.create'), LIST, { title: `Level ${level}`, parentId: current.id });
    await expect(service.create(actor, accessWith('task.create'), LIST, { title: 'Too deep', parentId: current.id })).rejects.toThrow(/at most 3/);
    expect((await service.get(WORKSPACE, parent.id)).subtaskCount).toBe(1);
  });

  it('rejects a start date after the due date', async () => {
    await expect(
      service.create(actor, accessWith('task.create'), LIST, { title: 'Backwards', startDate: '2026-05-10T00:00:00Z', dueDate: '2026-05-01T00:00:00Z' }),
    ).rejects.toThrow(/start date/);
  });

  it('relates tasks once, never to themselves', async () => {
    const a = await service.create(actor, accessWith('task.create'), LIST, { title: 'A' });
    const b = await service.create(actor, accessWith('task.create'), LIST, { title: 'B' });
    await expect(service.addRelation(actor, WORKSPACE, a.id, a.id, 'blocks')).rejects.toThrow(/itself/);
    const relations = await service.addRelation(actor, WORKSPACE, a.id, b.id, 'blocks');
    expect(relations).toMatchObject([{ kind: 'blocks', outgoing: true, task: { number: 2 } }]);
    expect(await service.listRelations(WORKSPACE, b.id)).toMatchObject([{ kind: 'blocks', outgoing: false, task: { number: 1 } }]);
    await expect(service.addRelation(actor, WORKSPACE, a.id, b.id, 'blocks')).rejects.toThrow(/already related/);
  });

  it('rejects a blocking link that would make a loop', async () => {
    const a = await service.create(actor, accessWith('task.create'), LIST, { title: 'A' });
    const b = await service.create(actor, accessWith('task.create'), LIST, { title: 'B' });
    const c = await service.create(actor, accessWith('task.create'), LIST, { title: 'C' });
    await service.addRelation(actor, WORKSPACE, a.id, b.id, 'blocks'); // A blocks B
    await service.addRelation(actor, WORKSPACE, b.id, c.id, 'blocks'); // B blocks C
    await expect(service.addRelation(actor, WORKSPACE, c.id, a.id, 'blocks')).rejects.toThrow(/loop/); // C blocks A → cycle
    // A non-blocking relation is free to form any shape.
    await expect(service.addRelation(actor, WORKSPACE, c.id, a.id, 'relates')).resolves.toBeDefined();
  });

  it("won't mark a task done while an unfinished task blocks it, and flags it as blocked", async () => {
    const blocker = await service.create(actor, accessWith('task.create'), LIST, { title: 'Blocker' });
    const target = await service.create(actor, accessWith('task.create'), LIST, { title: 'Target' });
    await service.addRelation(actor, WORKSPACE, blocker.id, target.id, 'blocks'); // blocker blocks target

    expect(await service.get(WORKSPACE, target.id)).toMatchObject({ isBlocked: true });
    expect(await service.get(WORKSPACE, blocker.id)).toMatchObject({ isBlocked: false });
    await expect(service.update(actor, accessWith('task.update'), target.id, { statusId: 's-done' })).rejects.toThrow(/Blocked by #\d/);

    // Finish the blocker, and the target can be completed and is no longer blocked.
    await service.update(actor, accessWith('task.update'), blocker.id, { statusId: 's-done' });
    expect(await service.get(WORKSPACE, target.id)).toMatchObject({ isBlocked: false });
    const done = await service.update(actor, accessWith('task.update'), target.id, { statusId: 's-done' });
    expect(done.completedAt).not.toBeNull();
  });

  it('does not find a task through another workspace', async () => {
    const task = await service.create(actor, accessWith('task.create'), LIST, { title: 'Private' });
    await expect(service.get(OTHER_WORKSPACE, task.id)).rejects.toBeInstanceOf(DomainError);
  });

  it('plans a task into a sprint only with sprint.manage and the same space', async () => {
    const task = await service.create(actor, accessWith('task.create'), LIST, { title: 'Plan me' });
    await expect(service.update(actor, accessWith('task.update'), task.id, { sprintId: 'sprint-1' })).rejects.toThrow(/sprint.manage/);
    await expect(service.update(actor, accessWith('task.update', 'sprint.manage'), task.id, { sprintId: 'other-space-sprint' })).rejects.toThrow(/own space/);
    const planned = await service.update(actor, accessWith('task.update', 'sprint.manage'), task.id, { sprintId: 'sprint-1' });
    expect(planned.sprintId).toBe('sprint-1');
  });
});
