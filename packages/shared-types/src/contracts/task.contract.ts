import type { CustomFieldValues, StatusCategory, TaskMetadata, TaskPriority, TaskRelationKind, TaskType } from '../domain/task.js';

export interface TaskStatusResponse {
  id: string;
  spaceId: string;
  name: string;
  color: string;
  category: StatusCategory;
  position: number;
  /** Work-in-progress limit for its board column (1–999); null for none. The board warns, nothing is blocked. */
  wipLimit: number | null;
}

export interface SaveTaskStatusRequest {
  name: string;
  color: string;
  category: StatusCategory;
  wipLimit?: number | null;
}

/** Highest column limit a status can have. */
export const WIP_LIMIT_MAX = 999;

export interface TaskResponse {
  id: string;
  /** Short number, unique in the workspace: #978. */
  number: number;
  listId: string;
  spaceId: string;
  parentId: string | null;
  type: TaskType;
  title: string;
  description: string;
  statusId: string;
  status: TaskStatusResponse;
  priority: TaskPriority;
  startDate: string | null;
  dueDate: string | null;
  assigneeId: string | null;
  assigneeIds: string[];
  /** Sprint the task is planned into; null when it's in the backlog. */
  sprintId: string | null;
  position: number;
  estimateMinutes: number | null;
  /** Story points (0–100); null when not estimated. */
  storyPoints: number | null;
  /** 0–100. */
  progress: number | null;
  subtaskCount: number;
  /** True when at least one task that blocks this one is not finished yet. */
  isBlocked: boolean;
  /** Linked GitHub pull requests by state; null when none are linked. */
  pullRequests?: TaskPullRequestSummary | null;
  /** Null unless a policy lets the caller read `task.metadata`. */
  metadata: TaskMetadata | null;
  customFields: CustomFieldValues;
  completedAt: string | null;
  createdById: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskPullRequestSummary {
  open: number;
  merged: number;
  closed: number;
}

export interface CreateTaskRequest {
  title: string;
  description?: string;
  type?: TaskType;
  statusId?: string;
  priority?: TaskPriority;
  startDate?: string | null;
  dueDate?: string | null;
  assigneeId?: string | null;
  assigneeIds?: string[];
  parentId?: string | null;
  estimateMinutes?: number | null;
  storyPoints?: number | null;
  metadata?: TaskMetadata;
  customFields?: CustomFieldValues;
}

/** `metadata` and `customFields` are merged into what the task has; a key set to null is removed. */
export interface UpdateTaskRequest extends Partial<Omit<CreateTaskRequest, 'parentId'>> {
  position?: number;
  /** Planning a task into a sprint needs sprint.manage. */
  sprintId?: string | null;
  progress?: number | null;
}

/** Most tasks one bulk edit may change. */
export const BULK_TASK_LIMIT = 100;

/** The same change to several tasks (the list's bulk bar). Only these fields can change in bulk. */
export interface BulkUpdateTasksRequest {
  taskIds: string[];
  statusId?: string;
  priority?: TaskPriority;
  /** null unassigns. */
  assigneeId?: string | null;
}

/**
 * Each task is changed on its own: one that can't be (no access, blocked, gone) is reported in
 * `failed` with the reason, and the others still change.
 */
export interface BulkUpdateTasksResponse {
  updatedIds: string[];
  failed: { taskId: string; message: string }[];
}

export interface TaskRelationResponse {
  id: string;
  kind: TaskRelationKind;
  /** True when this task is the source: "this task blocks the other". */
  outgoing: boolean;
  task: { id: string; number: number; title: string; status: TaskStatusResponse };
}

export interface TaskActivityResponse {
  id: string;
  taskId: string;
  actorId: string | null;
  actorName: string | null;
  /** The AI agent (an MCP connection) that made the change for the actor, or null for the person themselves. */
  agent: string | null;
  kind: string;
  /** Human-readable change, e.g. { field: 'status', from: 'To do', to: 'Done' }. */
  field: string | null;
  from: string | null;
  to: string | null;
  createdAt: string;
}

export interface TaskAttachmentResponse {
  id: string;
  taskId: string;
  fileName: string;
  contentType: string;
  size: number;
  isImage: boolean;
  /** A short-lived signed link (minutes); read the list again for fresh ones. */
  url: string;
  /** A small preview of an image (WebP, at most 480 px), when one was made; signed like `url`. */
  thumbnailUrl: string | null;
  uploaderId: string | null;
  uploaderName: string | null;
  createdAt: string;
}

export interface TaskUploadTicket {
  attachmentId: string;
  /** PUT the raw file here (same origin), with its Content-Length, within a few minutes. */
  uploadUrl: string;
  maxBytes: number;
}

/** The checked file, or why it was refused (it is deleted then). */
export interface TaskUploadResult {
  attachment: TaskAttachmentResponse | null;
  error: string | null;
}
