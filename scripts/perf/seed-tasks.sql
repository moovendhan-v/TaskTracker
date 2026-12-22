-- Synthetic tasks for load testing. NEVER run against production data.
--
--   psql -v workspace=<uuid> -v tasks=100000 -v confirm=synthetic -f scripts/perf/seed-tasks.sql
--
-- Spreads `tasks` new tasks over the workspace's lists, cycling through each space's statuses,
-- priorities, assignees (members) and due dates, with titles that the search box can match.
-- Advances the workspace's task numbers like the API does. Runs as one transaction; run it as a
-- role that may write the tables (the cluster superuser in a disposable stack). Synthetic only:
-- no activity history, automations or realtime events are produced for these rows.
\set ON_ERROR_STOP on
\if :{?confirm}
\else
  \echo 'Pass -v confirm=synthetic to confirm this is a disposable database.'
  \quit
\endif
SELECT :'confirm' = 'synthetic' AS confirmed \gset
\if :confirmed
\else
  \echo 'Pass -v confirm=synthetic to confirm this is a disposable database.'
  \quit
\endif

BEGIN;
SET LOCAL synchronous_commit = off;

CREATE TEMP TABLE seed_lists ON COMMIT DROP AS
  SELECT l.id, l.space_id, row_number() OVER (ORDER BY l.id) - 1 AS n,
         (SELECT array_agg(s.id ORDER BY s.position) FROM task_status s WHERE s.space_id = l.space_id) AS statuses,
         COALESCE((SELECT max(t.position) FROM task t WHERE t.list_id = l.id), 0) AS top
    FROM task_list l
   WHERE l.workspace_id = :'workspace';

CREATE TEMP TABLE seed_people ON COMMIT DROP AS
  SELECT array_agg(m.user_id ORDER BY m.user_id) AS ids FROM workspace_member m WHERE m.workspace_id = :'workspace';

SELECT next_task_number AS first_number FROM workspace WHERE id = :'workspace' FOR UPDATE \gset

INSERT INTO task (workspace_id, list_id, space_id, title, description, priority, status_id, position,
                  number, created_by_id, assignee_id, assignee_ids, due_date, type)
SELECT :'workspace', l.id, l.space_id,
       format('%s %s #%s', (ARRAY['Design', 'Fix', 'Review', 'Write', 'Plan', 'Ship', 'Test', 'Refactor'])[1 + g % 8],
              (ARRAY['onboarding flow', 'billing page', 'search index', 'mobile layout', 'release notes',
                     'sign-in bug', 'reports export', 'API limits', 'board drag', 'email digest'])[1 + (g / 8) % 10], g),
       '', (ARRAY['urgent', 'high', 'normal', 'low', 'none'])[1 + g % 5],
       l.statuses[1 + (g / 3) % cardinality(l.statuses)],
       l.top + 1000 + g * 1000.0,
       :first_number + g,
       p.ids[1 + g % cardinality(p.ids)],
       CASE WHEN g % 4 = 0 THEN NULL ELSE p.ids[1 + (g / 7) % cardinality(p.ids)] END,
       CASE WHEN g % 4 = 0 THEN '{}'::text[] ELSE ARRAY[p.ids[1 + (g / 7) % cardinality(p.ids)]] END,
       CASE WHEN g % 3 = 0 THEN now() + make_interval(days => (g % 60) - 20) END,
       (ARRAY['task', 'bug', 'feature'])[1 + g % 3]
  FROM generate_series(0, :tasks - 1) AS g
  JOIN seed_lists l ON l.n = g % (SELECT count(*) FROM seed_lists)
 CROSS JOIN seed_people p;

UPDATE workspace SET next_task_number = :first_number + :tasks WHERE id = :'workspace';
COMMIT;

ANALYZE task;
SELECT count(*) AS tasks_in_workspace FROM task WHERE workspace_id = :'workspace';
