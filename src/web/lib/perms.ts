/** One of the permissions is enough (ADMIN roles, 2026-12-20). */
export const hasAny = (user: { permissions: string[] } | null | undefined, ...perms: string[]) =>
  !!user && perms.some((p) => user.permissions.includes(p));

/** The super administrator: the company account, the salaries and validating money that leaves NOHIVO (2026-12-22). */
export const isSuperAdmin = (user: { adminRole: string | null; permissions: string[] } | null | undefined) =>
  user?.adminRole === "super_admin" && user.permissions.length > 0;
