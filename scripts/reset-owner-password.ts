// Resets an Owner's password straight in the database, for when the owner has forgotten it
// (there is no in-app reset for the owner; docs/DEPLOY.md, "Rolling back"). Also ends every
// session of that owner, as an in-app password change does (FR-060).
// Run with: npx tsx scripts/reset-owner-password.ts
//   (reads DATABASE_URL, RESET_OWNER_EMAIL, RESET_OWNER_PASSWORD; shell values beat .env)
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import { PrismaClient } from "../src/generated/prisma/client";

dotenv.config({ quiet: true });

// Same as src/lib/auth.ts; not imported so this script loads no Next.js server code.
const BCRYPT_ROUNDS = 12;
const END_ALL_SESSIONS = { sessionVersion: { increment: 1 } } as const;

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const email = process.env.RESET_OWNER_EMAIL?.trim().toLowerCase();
  const password = process.env.RESET_OWNER_PASSWORD ?? "";
  if (!email) throw new Error("RESET_OWNER_EMAIL must be set");
  if (password.length < 8) throw new Error("RESET_OWNER_PASSWORD must be at least 8 characters");

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    const user = await prisma.user.findUnique({ where: { email }, select: { role: true } });
    if (!user) {
      const owners = await prisma.user.findMany({ where: { role: "OWNER" }, select: { email: true } });
      const list = owners.map((o) => o.email).join(", ") || "none";
      throw new Error(`No account has the email ${email}. Owner accounts here: ${list}`);
    }
    if (user.role !== "OWNER") throw new Error(`${email} is not an Owner account`);

    await prisma.user.update({
      where: { email },
      data: { passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS), ...END_ALL_SESSIONS },
    });
    console.log(`Password reset for ${email}; every session of this owner has been signed out.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
