type Member = { userId: string; name: string };

function indexMembers(members: readonly Member[]) {
  const byId = new Map(members.map((member) => [member.userId, member]));
  return {
    members,
    get: (userId: string) => byId.get(userId),
    nameOf: (userId: string | null) => (userId ? (byId.get(userId)?.name ?? 'Former member') : null),
  };
}

// React Query shares immutable arrays between subscribers. Let the index expire with its array.
const directories = new WeakMap<readonly Member[], ReturnType<typeof indexMembers>>();
const empty: readonly Member[] = [];

export function memberDirectory(members: readonly Member[] = empty) {
  let directory = directories.get(members);
  if (!directory) {
    directory = indexMembers(members);
    directories.set(members, directory);
  }
  return directory;
}
