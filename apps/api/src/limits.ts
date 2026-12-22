import { currentSubscriptionExpired } from "./subscription.ts";
import { fail, type Tx } from "./core.ts";

// Call inside the same company lock used by route() or invite acceptance.
export async function enforceProjectLimit(tx: Tx, companyId: string) {
  const { projectLimit } = await tx.company.findUniqueOrThrow({ where: { id: companyId } });
  if (projectLimit !== null && (await tx.project.count({ where: { companyId } })) >= projectLimit)
    fail(409, "PROJECT_LIMIT", "Project limit reached. Contact your platform administrator.");
}

export async function enforceMemberLimit(tx: Tx, companyId: string, inviting?: string) {
  const company = await tx.company.findUniqueOrThrow({ where: { id: companyId } });
  if (company.status !== "ACTIVE") fail(403, "INACTIVE_COMPANY");
  if (currentSubscriptionExpired(company)) fail(403, "SUBSCRIPTION_EXPIRED");
  if (company.memberLimit === null) return;
  const active = await tx.membership.count({ where: { companyId, status: "ACTIVE" } });
  const reserved = inviting
    ? await tx.invite.count({
        where: {
          companyId,
          usedAt: null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          email: { not: inviting },
        },
      })
    : 0;
  if (active + reserved >= company.memberLimit)
    fail(
      409,
      "MEMBER_LIMIT",
      "Member limit reached. Check pending invitations or contact your platform administrator.",
    );
}
