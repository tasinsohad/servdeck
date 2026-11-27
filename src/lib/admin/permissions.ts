// Platform admin roles. Task 6 adds the actions each role may take; the database enforces the same split.

export const ADMIN_ROLES = ["owner", "support"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ADMIN_ROLE_LABEL: Record<AdminRole, string> = {
  owner: "Owner admin",
  support: "Support admin",
};
