export interface ExceptionEntry {
  version: number;
  action: string;
  reason: string;
  expiry: string | null;
  actorName: string;
  createdAt: string;
}
export interface ExceptionInput {
  version: number;
  action: string;
  reason: string;
  expiry?: string | null;
}
export abstract class ExceptionRepository {
  abstract history(workspace: string, task: string): Promise<ExceptionEntry[]>;
  abstract reviews(workspace: string, user: string): Promise<{ taskId: string; title: string; expiry: string }[]>;
  abstract append(workspace: string, task: string, user: string, change: ExceptionInput): Promise<boolean>;
}
