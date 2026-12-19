import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentActor } from '../../../../core/http/decorators/current-actor.decorator.js';
import type { Actor } from '../../../../core/http/types/authenticated-request.js';
import { RequirePermissions } from '../../../../core/access/require-permissions.decorator.js';
import { SpaceGuard } from '../../../../core/access/space-guard.js';
import { AgentTool } from '../../../../core/agent/agent-tool.decorator.js';
import { UuidArg, WorkspaceIdArg } from '../../../../core/graphql/args.js';
import { TasksService } from '../../application/tasks.service.js';
import { ExceptionRepository } from '../../domain/exception.repository.js';
import { ExceptionChange, ExceptionEvent, ExceptionReview } from './exception.types.js';

@Resolver()
export class ExceptionResolver {
  constructor(
    private readonly store: ExceptionRepository,
    private readonly tasks: TasksService,
  ) {}
  @Query(() => [ExceptionEvent])
  @RequirePermissions('task.view')
  async exceptionHistory(@WorkspaceIdArg() workspace: string, @UuidArg('taskId') task: string) {
    SpaceGuard.assert(await this.tasks.spaceIdOf(workspace, task), 'task.view');
    return this.store.history(workspace, task);
  }
  @Query(() => [ExceptionReview])
  @RequirePermissions('task.view')
  myExceptionReviews(@WorkspaceIdArg() workspace: string, @CurrentActor() actor: Actor) {
    return this.store.reviews(workspace, actor.userId);
  }
  @Mutation(() => Boolean)
  @AgentTool(false)
  @RequirePermissions('task.update')
  async changeTaskException(
    @WorkspaceIdArg() workspace: string,
    @UuidArg('taskId') task: string,
    @Args('input') input: ExceptionChange,
    @CurrentActor() actor: Actor,
  ) {
    SpaceGuard.assert(await this.tasks.spaceIdOf(workspace, task), 'task.update');
    return this.store.append(workspace, task, actor.userId, input);
  }
}
