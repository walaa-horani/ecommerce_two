import { existsSync } from "node:fs";
import { hashPassword } from "@/shared/auth/crypto";

if (existsSync(".env.test")) process.loadEnvFile(".env.test");

// Deterministic test secrets (never real ones).
process.env.SESSION_SECRET ??= "test-session-secret-0123456789-abcdefghijklmnop";
process.env.ADMIN_PASSWORD_HASH ??= hashPassword("correct horse battery staple");
process.env.MOCK_PAYMENT_DELAY_MS = "0";

// In CI the DB-backed tests must run, never silently skip.
if (process.env.REQUIRE_DB_TESTS === "1" && !process.env.DATABASE_URL) {
  throw new Error("REQUIRE_DB_TESTS=1 but DATABASE_URL is not set");
}
