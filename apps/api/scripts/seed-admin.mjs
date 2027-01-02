import bcrypt from "bcryptjs";
import { email, newPassword } from "@jengapro/contracts";
import { audit } from "../src/core.ts";
import { db } from "../src/db.ts";
import { databaseUrl, hosted, publicLogin, preview, testing } from "../src/env.ts";

async function seed() {
  const previewSeed = process.argv.includes("--preview");
  if (testing || previewSeed !== preview || process.argv.includes("--public") !== publicLogin ||
      (!hosted && process.env.NODE_ENV === "production"))
    return "local-only";
  if (hosted && (process.env.RENDER === "true" || process.env.NODE_ENV !== "production"))
    return "local-only";
  const address = email.safeParse(process.env.SUPER_ADMIN_EMAIL);
  const secret = newPassword.safeParse(process.env.SUPER_ADMIN_PASSWORD);
  if (!address.success || !secret.success || !secret.data.trim()) return "invalid";
  if (
    [databaseUrl(), databaseUrl(true)].some(
      (raw) => decodeURIComponent(new URL(raw).password) === secret.data,
    )
  )
    return "reused";

  const passwordHash = await bcrypt.hash(secret.data, 12);
  return db.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({
      where: { email: address.data },
      select: { platform: true, passwordHash: true },
    });
    // Never promote a tenant user or replace an existing password on a rerun.
    if (existing) {
      if (!existing.platform || !(await bcrypt.compare(secret.data, existing.passwordHash)))
        return "conflict";
      return "unchanged";
    }
    const user = await tx.user.create({
      data: { email: address.data, name: "Super Admin", passwordHash, platform: true },
      select: { id: true },
    });
    await audit(tx, { userId: user.id, companyId: null }, "platform.admin.created", "User", user.id);
    return "created";
  });
}

try {
  const status = await seed();
  if (status === "created" || status === "unchanged") {
    console.log((publicLogin ? "Public" : preview ? "Preview" : "Local") + " Super Admin " + status + ".");
  } else {
    const errors = {
      "local-only": "Incorrect admin setup target.",
      invalid: "Check SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD (12+ characters, at most 72 bytes).",
      reused: "Use a separate password for Super Admin.",
      conflict: "An account already uses this address. No credentials or roles were changed.",
    };
    console.error(errors[status]);
    process.exitCode = 1;
  }
} catch {
  console.error("Admin setup failed. Check the database connection and migrations.");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
