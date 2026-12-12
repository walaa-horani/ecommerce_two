import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@/generated/prisma/client";
import { dbEnv } from "@/shared/env";

/**
 * Single Prisma client. Import ONLY from a module's repository/ layer or from
 * src/shared/events (enforced by ESLint). A repository must only touch the
 * models of its own module's schema.
 */
const globalForPrisma = globalThis as unknown as { __prisma?: PrismaClient };

export function db(): PrismaClient {
  if (!globalForPrisma.__prisma) {
    const adapter = new PrismaPg({ connectionString: dbEnv().DATABASE_URL });
    globalForPrisma.__prisma = new PrismaClient({ adapter });
  }
  return globalForPrisma.__prisma;
}

export type Tx = Prisma.TransactionClient;

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export async function disconnectDb(): Promise<void> {
  await globalForPrisma.__prisma?.$disconnect();
  globalForPrisma.__prisma = undefined;
}
