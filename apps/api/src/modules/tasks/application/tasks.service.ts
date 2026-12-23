import { Injectable } from '@nestjs/common';
import {
  BULK_TASK_LIMIT,
  isClosedCategory,
  PLANNING_VIEW_LIMIT,
  wouldCreateBlockCycle,
  type BulkUpdateTasksRequest,
  type BulkUpdateTasksResponse,
  type CreateTaskRequest,
  type Paginated,
  type SpaceScopedPermission,
  type TaskActivityResponse,
  type TaskRelationKind,
  type TaskRelationResponse,
  type TaskResponse,
  type TaskStatusResponse,
  type UpdateTaskRequest,
} from '@taskflow/shared-types';
import { SpaceGuard } from '../../../core/access/space-guard.js';
import { Cached } from '../../../core/cache/cached.decorator.js';
import { UnitOfWork } from '../../../core/database/unit-of-work.port.js';
import { DomainError } from '../../../core/domain/domain-error.js';
import { found } from '../../../core/domain/found.js';
import { domainEvent, type ChangeKind } from '../../../core/events/domain-event.js';
import { EventBus } from '../../../core/events/event-bus.port.js';
import type { Actor, WorkspaceAccess } from '../../../core/http/types/authenticated-request.js';
import type { NormalizedQuery } from '../../../core/query/normalize-query.js';
import { CustomFieldsService } from '../../custom-fields/application/custom-fields.service.js';
import { ListsService } from '../../lists/application/lists.service.js';
import { MembersService } from '../../members/application/members.service.js';
import { SpacesService } from '../../spaces/application/spaces.service.js';
import { SprintsService } from '../../sprints/application/sprints.service.js';
import { StatusesService } from '../../statuses/application/statuses.service.js';
import { describeChanges, type TaskChange } from '../domain/task-changes.js';
import { TaskActivityRepository, TaskRelationRepository, TaskWatcherRepository } from '../domain/task-extras.repository.js';
import { TaskStructurePolicy } from '../domain/task-structure.policy.js';
import { mergeMetadata, mergeValues, taskAssignees, TASK_POSITION_STEP, type Task } from '../domain/task.js';
import { TaskAssignmentPolicy } from '../domain/task-assignment.policy.js';
import { TaskPlanningPolicy } from '../domain/task-planning.policy.js';
import { TaskRepository, type TaskCursor, type TaskSearchScope } from '../domain/task.repository.js';
import { TaskMapper, type TaskContext } from './task.mapper.js';

const ACTIVITY_LIMIT = 100;

@Injectable()
export class TasksService {
  constructor(
    private readonly tasks: TaskRepository,
    private readonly watchers: TaskWatcherRepository,
    private readonly relations: TaskRelationRepository,
    private readonly activity: TaskActivityRepository,
    private readonly listsService: ListsService,
    private readonly membersService: MembersService,
    private readonly spacesService: SpacesService,
    private readonly sprintsService: SprintsService,
    private readonly statusesService: StatusesService,
    private readonly customFieldsService: CustomFieldsService,
    private readonly eventBus: EventBus,
    private readonly unitOfWork: UnitOfWork,
  ) {}

  /** A position and ID remain usable even if the boundary task has been deleted. */
  async taskWindow(workspaceId: string, listId: string, spaceId: string | null, query: NormalizedQuery, after: TaskCursor | null) {
    const [sort] = query.sort;
    if (query.page !== 1 || query.sort.length !== 1 || sort?.field.name !== 'position' || sort.direction !== 'asc') {
      throw DomainError.invalid('Task windows require manual ascending order and no page offset');
    }
    const list = await this.listsService.getInWorkspace(workspaceId, listId);
    if (spaceId && list.spaceId !== spaceId) throw DomainError.notFound('List');
    const rows = await this.tasks.window(workspaceId, listId, { ...query, pageSize: query.pageSize + 1 }, after);
    const hasMore = rows.length > query.pageSize;
    if (hasMore) rows.pop();
    return { items: await this.respond(workspaceId, rows), hasMore };
  }

  /** Tasks matching a validated resource query, optionally limited to a list or a space. */
  @Cached({ entities: ['task', 'list', 'status'], shared: true })
  async search(workspaceId: string, scope: TaskSearchScope, query: NormalizedQuery): Promise<Paginated<TaskResponse>> {
    if (scope.listId) await this.listsService.getInWorkspace(workspaceId, scope.listId);
    if (scope.spaceId) await this.spacesService.getInWorkspace(workspaceId, scope.spaceId);
    const result = await this.tasks.search(workspaceId, scope, query);
    return { items: await this.respond(workspaceId, result.items), total: result.total, page: query.page, pageSize: query.pageSize };
  }

  @Cached({ entities: ['task', 'sprint', 'status'], shared: true })
  async listInSprint(workspaceId: string, sprintId: string): Promise<TaskResponse[]> {
    await this.sprintsService.getInWorkspace(workspaceId, sprintId);
    return this.respond(workspaceId, await this.tasks.listInSprint(workspaceId, sprintId, PLANNING_VIEW_LIMIT));
  }

  /** Unfinished tasks of a space, e.g. to save the space as a template. */
  async openInSpace(workspaceId: string, spaceId: string, limit: number): Promise<TaskResponse[]> {
    return this.respond(workspaceId, await this.tasks.openInSpace(workspaceId, spaceId, limit));
  }

  @Cached({ entities: ['task', 'sprint', 'status'], shared: true })
  async backlog(workspaceId: string, spaceId: string): Promise<TaskResponse[]> {
    await this.spacesService.getInWorkspace(workspaceId, spaceId);
    return this.respond(workspaceId, await this.tasks.backlogInSpace(workspaceId, spaceId, PLANNING_VIEW_LIMIT));
  }

  @Cached({ entities: ['task', 'status'], shared: true })
  async get(workspaceId: string, taskId: string): Promise<TaskResponse> {
    return this.respondOne(workspaceId, await this.getInWorkspace(workspaceId, taskId));
  }

  @Cached({ entities: ['task', 'status'], shared: true })
  async getByNumber(workspaceId: string, number: number): Promise<TaskResponse> {
    return this.respondOne(workspaceId, found(await this.tasks.findByNumber(workspaceId, number), 'Task'));
  }

  @Cached({ entities: ['task', 'status'], shared: true })
  async subtasks(workspaceId: string, taskId: string): Promise<TaskResponse[]> {
    await this.getInWorkspace(workspaceId, taskId);
    return this.respond(workspaceId, await this.tasks.listSubtasks(workspaceId, taskId, PLANNING_VIEW_LIMIT));
  }

  /** Creates a task straight in a space (project), in its default list. */
  async createInSpace(actor: Actor, access: WorkspaceAccess, spaceId: string, request: CreateTaskRequest): Promise<TaskResponse> {
    const list = await this.listsService.defaultFor(actor, access.workspaceId, spaceId);
    return this.create(actor, access, list.id, request);
  }

  async create(actor: Actor, access: WorkspaceAccess, listId: string, request: CreateTaskRequest): Promise<TaskResponse> {
    const { workspaceId } = access;
    const list = await this.listsService.getInWorkspace(workspaceId, listId);
    SpaceGuard.assert(list.spaceId, 'task.create');
    const assigneeIds = requestedAssignees(request);
    if (assigneeIds.length) {
      await this.validateAssignment(access, list.spaceId, assigneeIds);
    }
    if (request.parentId) {
      const parent = await this.getInWorkspace(workspaceId, request.parentId);
      TaskStructurePolicy.assertValidParent(listId, parent, await this.tasks.depthOf(workspaceId, parent.id));
    }
    const status = request.statusId
      ? await this.statusInSpace(workspaceId, request.statusId, list.spaceId)
      : await this.statusesService.defaultFor(workspaceId, list.spaceId);
    const startDate = toDate(request.startDate);
    const dueDate = toDate(request.dueDate);
    TaskStructurePolicy.assertDates(startDate, dueDate);
    const customFields = mergeValues({}, await this.customFieldsService.normalizePatch(workspaceId, 'task', list.spaceId, request.customFields ?? {}));

    const task = await this.tasks.create({
      workspaceId,
      number: await this.tasks.nextNumber(workspaceId),
      listId,
      parentId: request.parentId ?? null,
      type: request.type ?? 'task',
      title: request.title.trim(),
      description: request.description ?? '',
      statusId: status.id,
      priority: request.priority ?? 'none',
      startDate,
      dueDate,
      assigneeId: assigneeIds[0] ?? null,
      assigneeIds,
      sprintId: null,
      position: (await this.tasks.maxPosition(workspaceId, listId)) + TASK_POSITION_STEP,
      estimateMinutes: request.estimateMinutes ?? null,
      storyPoints: request.storyPoints ?? null,
      progress: null,
      metadata: mergeMetadata({}, request.metadata ?? {}),
      customFields,
      completedAt: isClosedCategory(status.category) ? new Date() : null,
      createdById: actor.userId,
    });
    await this.watchers.add(workspaceId, task.id, [actor.userId, ...assigneeIds].filter((id): id is string => !!id));
    await this.activity.record([{ workspaceId, taskId: task.id, actorId: actor.userId, kind: 'created', field: null, fromValue: null, toValue: null }]);
    await this.publish('created', actor, task, { spaceId: list.spaceId, statusCategory: status.category });
    return this.respondOne(workspaceId, { ...task, spaceId: list.spaceId });
  }

  async update(actor: Actor, access: WorkspaceAccess, taskId: string, request: UpdateTaskRequest): Promise<TaskResponse> {
    const { saved, statuses } = await this.applyUpdate(actor, access, taskId, request);
    return this.respondOne(access.workspaceId, saved, statuses);
  }

  /**
   * The same change to several tasks, in one transaction. Each task goes through the same checks as
   * `update` (its space's permissions, the blocked-task guard, activity, automations) inside its own
   * savepoint: one that can't change is reported with the reason and the others still change.
   * Answers with ids, not tasks; callers refetch what they show.
   */
  async updateMany(actor: Actor, access: WorkspaceAccess, request: BulkUpdateTasksRequest): Promise<BulkUpdateTasksResponse> {
    const taskIds = [...new Set(request.taskIds)];
    if (taskIds.length === 0) throw DomainError.invalid('Choose at least one task');
    if (taskIds.length > BULK_TASK_LIMIT) throw DomainError.invalid(`Change at most ${BULK_TASK_LIMIT} tasks at once`);
    const change: UpdateTaskRequest = {
      ...(request.statusId !== undefined ? { statusId: request.statusId } : {}),
      ...(request.priority !== undefined ? { priority: request.priority } : {}),
      ...(request.assigneeId !== undefined ? { assigneeId: request.assigneeId } : {}),
    };
    if (Object.keys(change).length === 0) throw DomainError.invalid('Choose a status, priority or assignee to change');

    // Lock every task first, in a fixed order, so two bulk edits of overlapping tasks can't deadlock.
    await this.tasks.lockForUpdate(access.workspaceId, taskIds);
    const result: BulkUpdateTasksResponse = { updatedIds: [], failed: [] };
    for (const taskId of taskIds) {
      try {
        await this.unitOfWork.savepoint(() => this.applyUpdate(actor, access, taskId, change));
        result.updatedIds.push(taskId);
      } catch (error) {
        // Only messages written for people (DomainError) go back; anything else is rethrown.
        if (!(error instanceof DomainError)) throw error;
        result.failed.push({ taskId, message: error.message });
      }
    }
    return result;
  }

  /** Applies a change to one task: checks, write, activity, watchers and events. */
  private async applyUpdate(actor: Actor, access: WorkspaceAccess, taskId: string, request: UpdateTaskRequest): Promise<{ saved: Task; statuses: TaskContext['statuses'] }> {
    const { workspaceId } = access;
    const before = await this.getInWorkspace(workspaceId, taskId);
    const task: Task = { ...before };
    const list = await this.listsService.getInWorkspace(workspaceId, task.listId);
    SpaceGuard.assert(list.spaceId, 'task.update');

    const previousIds = taskAssignees(before);
    let memberNames: ReadonlyMap<string, string> = new Map();
    if (request.assigneeIds !== undefined || (request.assigneeId !== undefined && request.assigneeId !== task.assigneeId)) {
      task.assigneeIds = requestedAssignees(request);
      task.assigneeId = task.assigneeIds[0] ?? null;
      memberNames = await this.validateAssignment(access, list.spaceId, task.assigneeIds, previousIds);
    }
    if (request.sprintId !== undefined && request.sprintId !== task.sprintId) {
      SpaceGuard.assert(list.spaceId, 'sprint.manage');
      await this.assertPlannable(access, task, request.sprintId);
      task.sprintId = request.sprintId;
    }
    let statusCategory: string | undefined;
    if (request.statusId !== undefined && request.statusId !== task.statusId) {
      const status = await this.statusInSpace(workspaceId, request.statusId, list.spaceId);
      // You can't mark a task done while something that blocks it is still open.
      if (status.category === 'done') {
        const blockers = await this.openBlockers(workspaceId, taskId);
        if (blockers.length > 0) {
          const numbers = blockers.map((blocker) => `#${blocker.number}`).join(', ');
          throw DomainError.invalid(`Blocked by ${numbers} — finish or unlink ${blockers.length > 1 ? 'them' : 'it'} before marking this done`);
        }
      }
      const wasClosed = task.completedAt !== null;
      task.statusId = status.id;
      statusCategory = status.category;
      if (isClosedCategory(status.category) && !wasClosed) task.completedAt = new Date();
      if (!isClosedCategory(status.category)) task.completedAt = null;
    }
    if (request.title !== undefined) task.title = request.title.trim();
    if (request.description !== undefined) task.description = request.description;
    if (request.type !== undefined) task.type = request.type;
    if (request.priority !== undefined) task.priority = request.priority;
    if (request.startDate !== undefined) task.startDate = toDate(request.startDate);
    if (request.dueDate !== undefined) task.dueDate = toDate(request.dueDate);
    TaskStructurePolicy.assertDates(task.startDate, task.dueDate);
    if (request.estimateMinutes !== undefined) task.estimateMinutes = request.estimateMinutes;
    if (request.storyPoints !== undefined) task.storyPoints = request.storyPoints;
    if (request.progress !== undefined) task.progress = request.progress;
    if (request.position !== undefined) task.position = request.position;
    if (request.metadata !== undefined) task.metadata = mergeMetadata(task.metadata, request.metadata);
    if (request.customFields !== undefined) {
      task.customFields = mergeValues(task.customFields, await this.customFieldsService.normalizePatch(workspaceId, 'task', list.spaceId, request.customFields));
    }

    const saved = await this.tasks.saveChanges(before, task);
    const statuses = await this.statusesService.byId(workspaceId);
    const changes = describeChanges(before, saved, {
      status: (id) => statuses.get(id)?.name ?? 'Unknown',
      user: (id) => (id ? (memberNames.get(id) ?? 'Someone') : null),
    });
    await this.activity.record(changes.map((change) => ({ workspaceId, taskId, actorId: actor.userId, kind: 'changed', field: change.field, fromValue: change.from, toValue: change.to })));
    const previous = new Set(previousIds);
    const newAssignees = taskAssignees(saved).filter((id) => !previous.has(id));
    if (newAssignees.length > 0) await this.watchers.add(workspaceId, taskId, newAssignees);
    await this.publish('updated', actor, saved, { previousAssigneeId: before.assigneeId, changes, spaceId: list.spaceId, statusCategory });
    return { saved, statuses };
  }

  /**
   * Moves a task, with its subtasks, to the end of another list in the same space
   * (statuses, sprints and fields belong to the space, so they all stay valid).
   * Needs task.update in that space. A subtask moves with its parent, not alone.
   * Returns the task and whether it moved (false when it was already there).
   */
  async moveToList(actor: Actor, access: WorkspaceAccess, taskId: string, listId: string): Promise<{ task: TaskResponse; moved: boolean }> {
    const { workspaceId } = access;
    const task = await this.getInWorkspace(workspaceId, taskId);
    const from = await this.listsService.getInWorkspace(workspaceId, task.listId);
    SpaceGuard.assert(from.spaceId, 'task.update');
    if (task.listId === listId) return { task: await this.respondOne(workspaceId, task), moved: false };
    if (task.parentId) throw DomainError.invalid('A subtask moves with its parent task');
    const to = await this.listsService.getInWorkspace(workspaceId, listId);
    if (to.spaceId !== from.spaceId) throw DomainError.invalid('A task can move only to a list in its own space');

    await this.tasks.moveSubtree(workspaceId, taskId, to.id, (await this.tasks.maxPosition(workspaceId, to.id)) + TASK_POSITION_STEP);
    const saved = await this.getInWorkspace(workspaceId, taskId);
    const changes: TaskChange[] = [{ field: 'list', from: from.name, to: to.name }];
    await this.activity.record([{ workspaceId, taskId, actorId: actor.userId, kind: 'changed', field: 'list', fromValue: from.name.slice(0, 300), toValue: to.name.slice(0, 300) }]);
    await this.publish('updated', actor, saved, { changes, spaceId: to.spaceId });
    return { task: await this.respondOne(workspaceId, saved), moved: true };
  }

  /** A member-initiated move. The request transaction includes the entire subtree and its activity. */
  async relocate(
    actor: Actor,
    access: WorkspaceAccess,
    taskId: string,
    sourceListId: string,
    spaceId: string,
    listId: string | null,
    sprintId: string | null,
  ) {
    const w = access.workspaceId;
    const tree = await this.tasks.lockSubtree(w, taskId);
    const root = found(
      tree.find((t) => t.id === taskId),
      'Task',
    );
    if (root.listId !== sourceListId) throw DomainError.conflict('This task moved. Reopen it to choose its destination.');
    const from = await this.listsService.getInWorkspace(w, root.listId);
    SpaceGuard.assert(from.spaceId, 'task.update');
    SpaceGuard.assert(spaceId, 'task.update');
    const cross = from.spaceId !== spaceId;
    if (cross) {
      if (!access.permissions.has('task.create'))
        throw DomainError.missingPermission('task.create', spaceId, 'Cannot add tasks to this space.');
      SpaceGuard.assert(spaceId, 'task.create');
      if (tree.some((t) => t.assigneeId || t.assigneeIds?.length)) {
        TaskAssignmentPolicy.assertCanChangeAssignee(access.permissions);
        SpaceGuard.assert(spaceId, 'task.assign');
      }
    }
    const to = listId ? await this.listsService.getInWorkspace(w, listId) : await this.listsService.defaultFor(actor, w, spaceId);
    if (to.spaceId !== spaceId) throw DomainError.invalid('Choose a list in the destination space.');
    if (root.parentId && root.listId !== to.id) throw DomainError.invalid('Move the parent task to bring its subtasks.');
    if (root.sprintId !== sprintId || (cross && (sprintId || tree.some((t) => t.sprintId)))) {
      TaskPlanningPolicy.assertCanPlan(access.permissions);
      SpaceGuard.assert(from.spaceId, 'sprint.manage');
      SpaceGuard.assert(spaceId, 'sprint.manage');
      if (sprintId) TaskPlanningPolicy.assertSameSpace(spaceId, (await this.sprintsService.getPlannable(w, sprintId)).spaceId);
    }
    if (!cross) {
      if (to.id !== root.listId) await this.moveToList(actor, access, taskId, to.id);
      if (root.sprintId !== sprintId) return this.update(actor, access, taskId, { sprintId });
      return this.get(w, taskId);
    }
    const statuses = await this.statusesService.byId(w);
    const destination = await this.statusesService.listForSpace(w, spaceId);
    const position = (await this.tasks.maxPosition(w, to.id)) + TASK_POSITION_STEP;
    for (const t of tree) {
      const old = statuses.get(t.statusId);
      const match =
        destination.find((s) => s.category === old?.category && s.name === old?.name) ??
        destination.find((s) => s.category === old?.category);
      if (!match) throw DomainError.invalid('The destination needs a status in the ' + (old?.category ?? 'original') + ' category.');
      await this.customFieldsService.normalizePatch(w, 'task', spaceId, t.customFields);
      const saved = await this.tasks.save({
        ...t,
        listId: to.id,
        spaceId,
        statusId: match.id,
        sprintId: t.id === taskId ? sprintId : null,
        position: t.id === taskId ? position : t.position,
      });
      const changes: TaskChange[] = [
        { field: 'list', from: from.name, to: to.name },
        { field: 'space', from: from.spaceId, to: spaceId },
      ];
      await this.activity.record(
        changes.map((c) => ({
          workspaceId: w,
          taskId: t.id,
          actorId: actor.userId,
          kind: 'changed',
          field: c.field,
          fromValue: c.from,
          toValue: c.to,
        })),
      );
      await this.publish('updated', actor, saved, { changes, spaceId });
    }
    return this.get(w, taskId);
  }

  /** Deletes the task and its subtasks. */
  async remove(actor: Actor, workspaceId: string, taskId: string): Promise<TaskResponse> {
    const task = await this.getInWorkspace(workspaceId, taskId);
    await this.assertInSpace(workspaceId, task, 'task.delete');
    const response = await this.respondOne(workspaceId, task);
    await this.tasks.delete(workspaceId, taskId);
    await this.publish('deleted', actor, task, {});
    return response;
  }

  /** The space a task sits in, for space-level checks in other modules. */
  async spaceIdOf(workspaceId: string, taskId: string): Promise<string> {
    const task = await this.getInWorkspace(workspaceId, taskId);
    return (await this.listsService.getInWorkspace(workspaceId, task.listId)).spaceId;
  }

  /** Who cares about a task: for notifying people about comments on it. */
  async participants(workspaceId: string, taskId: string): Promise<{ title: string; assigneeId: string | null; assigneeIds: string[]; createdById: string; watcherIds: string[] }> {
    const { title, assigneeId, assigneeIds, createdById } = await this.getInWorkspace(workspaceId, taskId);
    return { title, assigneeId, assigneeIds: assigneeIds ?? (assigneeId ? [assigneeId] : []), createdById, watcherIds: await this.watchers.list(workspaceId, taskId) };
  }

  async listWatchers(workspaceId: string, taskId: string): Promise<string[]> {
    await this.getInWorkspace(workspaceId, taskId);
    return this.watchers.list(workspaceId, taskId);
  }

  /** Makes someone watch a task (automations). Needs task.update in the task's space. */
  async addWatcher(actor: Actor, workspaceId: string, taskId: string, userId: string): Promise<string[]> {
    const task = await this.getInWorkspace(workspaceId, taskId);
    await this.assertInSpace(workspaceId, task, 'task.update');
    await this.watchers.add(workspaceId, taskId, [userId]);
    await this.publish('updated', actor, task, {});
    return this.watchers.list(workspaceId, taskId);
  }

  /** Follow or stop following a task. Anyone who can see it may watch it. */
  async setWatching(actor: Actor, workspaceId: string, taskId: string, watching: boolean): Promise<string[]> {
    const task = await this.getInWorkspace(workspaceId, taskId);
    if (watching) await this.watchers.add(workspaceId, taskId, [actor.userId]);
    else await this.watchers.remove(workspaceId, taskId, actor.userId);
    await this.publish('updated', actor, task, {});
    return this.watchers.list(workspaceId, taskId);
  }

  @Cached({ entities: ['task', 'status'], shared: true })
  async listRelations(workspaceId: string, taskId: string): Promise<TaskRelationResponse[]> {
    await this.getInWorkspace(workspaceId, taskId);
    const relations = await this.relations.listFor(workspaceId, taskId);
    const others = await this.tasks.findMany(workspaceId, relations.map((relation) => (relation.taskId === taskId ? relation.relatedTaskId : relation.taskId)));
    const responses = new Map((await this.respond(workspaceId, others)).map((task) => [task.id, task]));
    return relations.flatMap((relation) => {
      const outgoing = relation.taskId === taskId;
      const other = responses.get(outgoing ? relation.relatedTaskId : relation.taskId);
      return other ? [{ id: relation.id, kind: relation.kind, outgoing, task: { id: other.id, number: other.number, title: other.title, status: other.status } }] : [];
    });
  }

  async addRelation(actor: Actor, workspaceId: string, taskId: string, relatedTaskId: string, kind: TaskRelationKind): Promise<TaskRelationResponse[]> {
    TaskStructurePolicy.assertNotSelf(taskId, relatedTaskId);
    const task = await this.getInWorkspace(workspaceId, taskId);
    await this.assertInSpace(workspaceId, task, 'task.update');
    const related = await this.getInWorkspace(workspaceId, relatedTaskId);
    // A "blocks" link that closes a loop would make a task wait on itself.
    if (kind === 'blocks' && wouldCreateBlockCycle(await this.relations.blockEdges(workspaceId), taskId, relatedTaskId)) {
      throw DomainError.invalid('That blocking link would make a loop');
    }
    if (!(await this.relations.create({ workspaceId, taskId, relatedTaskId, kind, createdById: actor.userId }))) throw DomainError.conflict('Those tasks are already related that way');
    await this.activity.record([{ workspaceId, taskId, actorId: actor.userId, kind: 'related', field: kind, fromValue: null, toValue: `#${related.number}` }]);
    await this.publish('updated', actor, task, {});
    return this.listRelations(workspaceId, taskId);
  }

  async removeRelation(actor: Actor, workspaceId: string, relationId: string): Promise<boolean> {
    const relation = found(await this.relations.findInWorkspace(workspaceId, relationId), 'Relation');
    await this.assertInSpace(workspaceId, await this.getInWorkspace(workspaceId, relation.taskId), 'task.update');
    await this.relations.delete(workspaceId, relationId);
    await this.publish('updated', actor, await this.getInWorkspace(workspaceId, relation.taskId), {});
    return true;
  }

  @Cached({ entities: ['task'], shared: true })
  async listActivity(workspaceId: string, taskId: string): Promise<TaskActivityResponse[]> {
    await this.getInWorkspace(workspaceId, taskId);
    return (await this.activity.list(workspaceId, taskId, ACTIVITY_LIMIT)).map((entry) => ({
      id: entry.id,
      taskId: entry.taskId,
      actorId: entry.actorId,
      actorName: entry.actorName,
      agent: entry.agent ?? null,
      kind: entry.kind,
      field: entry.field,
      from: entry.fromValue,
      to: entry.toValue,
      createdAt: entry.createdAt.toISOString(),
    }));
  }

  /** Load response context once per batch, reusing the activity lookup on updates. */
  private async respond(workspaceId: string, tasks: readonly Task[], knownStatuses?: TaskContext['statuses']): Promise<TaskResponse[]> {
    if (!tasks.length) return [];
    const statuses = knownStatuses ?? await this.statusesService.byId(workspaceId);
    const ids = tasks.map((task) => task.id);
    const context: TaskContext = {
      statuses,
      // Tasks read from the database carry their space; only a fresh insert needs the lists.
      spaceOfList: tasks.every((task) => task.spaceId)
        ? new Map()
        : new Map((await this.listsService.listForWorkspace(workspaceId)).map((list) => [list.id, list.spaceId])),
      subtaskCounts: await this.tasks.countSubtasks(workspaceId, ids),
      pullRequests: await this.tasks.pullRequestSummaries(workspaceId, ids),
      blocked: await this.blockedTaskIds(workspaceId, ids, statuses),
    };
    return tasks.map((task) => TaskMapper.toResponse(task, context));
  }

  /** Of the given tasks, the ones with at least one unfinished blocker. Two queries, no joins. */
  private async blockedTaskIds(workspaceId: string, taskIds: readonly string[], statuses: ReadonlyMap<string, TaskStatusResponse>): Promise<Set<string>> {
    const blocks = await this.relations.incomingBlocks(workspaceId, taskIds);
    if (blocks.length === 0) return new Set();
    const blockers = await this.tasks.findMany(workspaceId, [...new Set(blocks.map((edge) => edge.blockerTaskId))]);
    const open = new Set(blockers.filter((task) => !isClosedCategory(statuses.get(task.statusId)?.category ?? 'unstarted')).map((task) => task.id));
    return new Set(blocks.filter((edge) => open.has(edge.blockerTaskId)).map((edge) => edge.taskId));
  }

  /** The unfinished tasks that block this one, for the completion guard and its message. */
  private async openBlockers(workspaceId: string, taskId: string): Promise<Task[]> {
    const blocks = await this.relations.incomingBlocks(workspaceId, [taskId]);
    if (blocks.length === 0) return [];
    const statuses = await this.statusesService.byId(workspaceId);
    const blockers = await this.tasks.findMany(workspaceId, [...new Set(blocks.map((edge) => edge.blockerTaskId))]);
    return blockers.filter((task) => !isClosedCategory(statuses.get(task.statusId)?.category ?? 'unstarted'));
  }

  private async respondOne(workspaceId: string, task: Task, statuses?: TaskContext['statuses']): Promise<TaskResponse> {
    return found((await this.respond(workspaceId, [task], statuses))[0], 'Task');
  }

  private publish(change: ChangeKind, actor: Actor, task: Task, extra: { previousAssigneeId?: string | null; changes?: TaskChange[]; spaceId?: string; statusCategory?: string }): Promise<void> {
    return this.eventBus.publish(
      domainEvent('task', change, {
        workspaceId: task.workspaceId,
        entityId: task.id,
        actorId: actor.userId,
        facts: { title: task.title, assigneeId: task.assigneeId, createdById: task.createdById, number: task.number, listId: task.listId, ...extra },
      }),
    );
  }

  /** Applies the caller's space limits to a task's space. */
  private async assertInSpace(workspaceId: string, task: Task, permission: SpaceScopedPermission): Promise<void> {
    SpaceGuard.assert((await this.listsService.getInWorkspace(workspaceId, task.listId)).spaceId, permission);
  }

  private async getInWorkspace(workspaceId: string, taskId: string): Promise<Task> {
    return found(await this.tasks.findInWorkspace(workspaceId, taskId), 'Task');
  }

  private async statusInSpace(workspaceId: string, statusId: string, spaceId: string) {
    const status = await this.statusesService.getInWorkspace(workspaceId, statusId);
    if (status.spaceId !== spaceId) throw DomainError.invalid("That status belongs to another space; use one of this space's statuses");
    return status;
  }

  private async assertPlannable(access: WorkspaceAccess, task: Task, sprintId: string | null): Promise<void> {
    TaskPlanningPolicy.assertCanPlan(access.permissions);
    if (sprintId === null) return;
    // Sequential on purpose: an operation's queries share one transaction connection, which runs one query at a time.
    const sprint = await this.sprintsService.getPlannable(access.workspaceId, sprintId);
    const list = await this.listsService.getInWorkspace(access.workspaceId, task.listId);
    TaskPlanningPolicy.assertSameSpace(list.spaceId, sprint.spaceId);
  }

  /** Fetch old and new labels together for history. Only incoming assignees must still be members. */
  private async validateAssignment(
    access: WorkspaceAccess,
    spaceId: string,
    incoming: readonly string[],
    previous: readonly string[] = [],
  ): Promise<ReadonlyMap<string, string>> {
    SpaceGuard.assert(spaceId, 'task.assign');
    TaskAssignmentPolicy.assertCanChangeAssignee(access.permissions);
    const ids = [...new Set([...previous, ...incoming])];
    if (!ids.length) return new Map();
    const names = await this.membersService.namesByUserId(access.workspaceId, ids);
    TaskAssignmentPolicy.assertAssigneeIsMember(incoming.every((id) => names.has(id)));
    return names;
  }
}

function requestedAssignees(request: CreateTaskRequest | UpdateTaskRequest): string[] {
  if (request.assigneeIds !== undefined) return [...new Set(request.assigneeIds.filter(Boolean))];
  return request.assigneeId ? [request.assigneeId] : [];
}

function toDate(value: string | null | undefined): Date | null {
  return value ? new Date(value) : null;
}
