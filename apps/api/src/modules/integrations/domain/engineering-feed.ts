import { z } from 'zod';

const prQuery = `pullRequests(first:50,states:OPEN,orderBy:{field:UPDATED_AT,direction:DESC}) {
  nodes { number title updatedAt isDraft author {login} reviewDecision mergeStateStatus }
}`;
const deployQuery = `deployments(first:50,orderBy:{field:CREATED_AT,direction:DESC}) {
  nodes { databaseId environment createdAt state latestStatus {state} commit {oid associatedPullRequests(first:5){nodes{number}}} }
}`;
export function engineeringQuery(deployments: boolean) {
  return (
    'query Engineering($owner:String!,$name:String!){repository(owner:$owner,name:$name){' + (deployments ? deployQuery : prQuery) + '}}'
  );
}

const pr = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  updatedAt: z.iso.datetime(),
  isDraft: z.boolean(),
  author: z.object({ login: z.string() }).nullable(),
  reviewDecision: z.string().nullable(),
  mergeStateStatus: z.string().nullable(),
});
const deployment = z.object({
  databaseId: z.number().int().positive(),
  environment: z.string().nullable(),
  createdAt: z.iso.datetime(),
  state: z.string().nullable(),
  latestStatus: z.object({ state: z.string() }).nullable(),
  commit: z
    .object({
      oid: z.string().regex(/^[a-f0-9]{40,64}$/i),
      associatedPullRequests: z.object({ nodes: z.array(z.object({ number: z.number().int().positive() })) }),
    })
    .nullable(),
});
function response<T extends z.ZodType>(shape: T) {
  return z.object({ errors: z.never().optional(), data: z.object({ repository: shape }) });
}
export function engineeringRows(raw: unknown, deployments: boolean) {
  if (deployments)
    return response(z.object({ deployments: z.object({ nodes: z.array(deployment) }) }))
      .parse(raw)
      .data.repository.deployments.nodes.map((d) => ({
        number: d.databaseId,
        title: d.environment ?? 'Unspecified',
        detail: d.commit?.oid ?? '',
        updatedAt: d.createdAt,
        state: d.state ?? d.latestStatus?.state ?? 'PENDING',
        prs: d.commit?.associatedPullRequests.nodes.map((p) => p.number) ?? [],
      }));
  return response(z.object({ pullRequests: z.object({ nodes: z.array(pr) }) }))
    .parse(raw)
    .data.repository.pullRequests.nodes.map((p) => ({
      number: p.number,
      title: p.title,
      detail: p.author?.login ?? 'Unknown author',
      updatedAt: p.updatedAt,
      prs: [p.number],
      state: p.isDraft
        ? 'Draft'
        : p.reviewDecision === 'CHANGES_REQUESTED'
          ? 'Changes requested'
          : p.reviewDecision === 'APPROVED'
            ? p.mergeStateStatus === 'CLEAN'
              ? 'Ready to merge'
              : 'Approved · check merge status'
            : 'Needs review',
    }));
}
