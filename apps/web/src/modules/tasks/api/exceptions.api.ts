import { ChangeTaskExceptionDocument, ExceptionHistoryDocument, MyExceptionReviewsDocument, type ExceptionChange } from '@taskflow/sdk';
import { graphql } from '@/core/api/graphql-client';

export const exceptionsApi = {
  history: async (workspaceId: string, taskId: string) =>
    (await graphql(ExceptionHistoryDocument, { workspaceId, taskId })).exceptionHistory,
  reviews: async (workspaceId: string) => (await graphql(MyExceptionReviewsDocument, { workspaceId })).myExceptionReviews,
  change: (workspaceId: string, taskId: string, input: ExceptionChange) =>
    graphql(ChangeTaskExceptionDocument, { workspaceId, taskId, input }),
};
