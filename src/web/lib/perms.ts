/** One of the permissions is enough (ADMIN roles, 2026-12-20). */
export const hasAny = (user: { permissions: string[] } | null | undefined, ...perms: string[]) =>
  !!user && perms.some((p) => user.permissions.includes(p));
