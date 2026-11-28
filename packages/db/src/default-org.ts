import { count, eq } from "drizzle-orm";

import type { Database } from "./index";
import { member, organization, user } from "./schema/auth";

export const DEFAULT_ORGANIZATION = {
  id: "default-org",
  name: "monorepo-boilerplate",
  slug: "default",
} as const;

/**
 * Idempotently creates the single-tenant default Organization and attaches any
 * users who have no organization memberships yet so internal-tool checkouts
 * work out of the box after `vp run db:seed` or `vp run setup`.
 */
export async function ensureDefaultOrganization(db: Database) {
  await db
    .insert(organization)
    .values({
      id: DEFAULT_ORGANIZATION.id,
      name: DEFAULT_ORGANIZATION.name,
      slug: DEFAULT_ORGANIZATION.slug,
      createdAt: new Date(Date.UTC(2026, 0, 1)),
    })
    .onConflictDoNothing({ target: organization.id });

  const [users, existingMembers, defaultMembersCount] = await Promise.all([
    db.select({ id: user.id }).from(user),
    db.select({ userId: member.userId }).from(member),
    db
      .select({ value: count() })
      .from(member)
      .where(eq(member.organizationId, DEFAULT_ORGANIZATION.id)),
  ]);

  const usersWithMembership = new Set(existingMembers.map((row) => row.userId));
  let hasOwnerOrMember = (defaultMembersCount[0]?.value ?? 0) > 0;

  const missingMembers = users
    .filter((row) => !usersWithMembership.has(row.id))
    .map((row) => {
      const role = hasOwnerOrMember ? "member" : "owner";
      hasOwnerOrMember = true;
      return {
        id: crypto.randomUUID(),
        organizationId: DEFAULT_ORGANIZATION.id,
        userId: row.id,
        role,
        createdAt: new Date(),
      };
    });

  if (missingMembers.length > 0) {
    await db.insert(member).values(missingMembers).onConflictDoNothing();
  }

  return DEFAULT_ORGANIZATION;
}
