import type { BulkUpdateTasksRequest, CreateTaskRequest, ResourceQuery, TaskRelationKind, UpdateTaskRequest } from '@taskflow/shared-types';
import {
  RelocateTaskDocument,
  CreateTaskDocument,
  CreateTaskInSpaceDocument,
  DeleteTaskDocument,
  RelateTasksDocument,
  SearchTasksDocument,
  TaskWindowDocument,
  StatusesDocument,
  SubtasksDocument,
  TaskActivityDocument,
  TaskByNumberDocument,
  TaskDocument,
  TaskRelationsDocument,
  TaskWatchersDocument,
  UnrelateTasksDocument,
  UpdateTaskDocument,
  UpdateTasksDocument,
  WatchTaskDocument,
  type ResourceQueryInput,
} from '@taskflow/sdk';
import { graphql } from '@/core/api/graphql-client';

/** Where a search looks: one list, one space (project) or the whole workspace. */
export interface TaskScope {
  spaceId?: string | null;
  listId?: string | null;
}

export const tasksApi = {
  relocate: async (workspaceId:string, taskId:string, sourceListId:string, spaceId:string, listId:string|null, sprintId:string|null) =>
    (await graphql(RelocateTaskDocument,{workspaceId,taskId,sourceListId,spaceId,listId,sprintId})).relocateTask,
  search: async (workspaceId: string, scope: TaskScope, query: ResourceQuery) =>
    (await graphql(SearchTasksDocument, { workspaceId, listId: scope.listId ?? null, spaceId: scope.spaceId ?? null, query: query as ResourceQueryInput })).searchTasks,
  window: async (workspaceId: string, listId: string, spaceId: string | null, query: ResourceQuery, after: { id: string; position: number }) =>
    (await graphql(TaskWindowDocument, {
      workspaceId, listId, spaceId, query: query as ResourceQueryInput, afterId: after.id, afterPosition: after.position,
    })).taskWindow,
  get: async (workspaceId: string, taskId: string) => (await graphql(TaskDocument, { workspaceId, taskId })).task,
  byNumber: async (workspaceId: string, number: number) => (await graphql(TaskByNumberDocument, { workspaceId, number })).taskByNumber,
  subtasks: async (workspaceId: string, taskId: string) => (await graphql(SubtasksDocument, { workspaceId, taskId })).subtasks,
  relations: async (workspaceId: string, taskId: string) => (await graphql(TaskRelationsDocument, { workspaceId, taskId })).taskRelations,
  activity: async (workspaceId: string, taskId: string) => (await graphql(TaskActivityDocument, { workspaceId, taskId })).taskActivity,
  watchers: async (workspaceId: string, taskId: string) => (await graphql(TaskWatchersDocument, { workspaceId, taskId })).taskWatchers,
  create: async (workspaceId: string, listId: string, input: CreateTaskRequest) =>
    (await graphql(CreateTaskDocument, { workspaceId, listId, input })).createTask,
  /** Into the space's first list, which the API adds if the space has none. */
  createInSpace: async (workspaceId: string, spaceId: string, input: CreateTaskRequest) =>
    (await graphql(CreateTaskInSpaceDocument, { workspaceId, spaceId, input })).createTaskInSpace,
  update: async (workspaceId: string, taskId: string, input: UpdateTaskRequest) =>
    (await graphql(UpdateTaskDocument, { workspaceId, taskId, input })).updateTask,
  /** The same status, priority or assignee for several tasks, in one request. */
  updateMany: async (workspaceId: string, { taskIds, ...input }: BulkUpdateTasksRequest) =>
    (await graphql(UpdateTasksDocument, { workspaceId, taskIds, input })).updateTasks,
  remove: async (workspaceId: string, taskId: string) => (await graphql(DeleteTaskDocument, { workspaceId, taskId })).deleteTask,
  watch: async (workspaceId: string, taskId: string, watching: boolean) => (await graphql(WatchTaskDocument, { workspaceId, taskId, watching })).watchTask,
  relate: async (workspaceId: string, taskId: string, relatedTaskId: string, kind: TaskRelationKind) =>
    (await graphql(RelateTasksDocument, { workspaceId, taskId, relatedTaskId, kind })).relateTasks,
  unrelate: async (workspaceId: string, relationId: string) => (await graphql(UnrelateTasksDocument, { workspaceId, relationId })).unrelateTasks,
  statuses: async (workspaceId: string, spaceId: string) => (await graphql(StatusesDocument, { workspaceId, spaceId })).statuses,
};
