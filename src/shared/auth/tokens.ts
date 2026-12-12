import { randomBytes } from "node:crypto";
import { sealData, unsealData } from "iron-session";
import { z } from "zod";
import { isProduction, sessionEnv } from "@/shared/env";

/**
 * Framework-free session primitives (sealed, encrypted cookies via
 * iron-session). Kept separate from next/headers so tests can call them.
 */
export const GUEST_COOKIE = "snz_sid";
export const ADMIN_COOKIE = "snz_admin";
export const GUEST_TTL_SECONDS = 60 * 60 * 24 * 30;
export const ADMIN_TTL_SECONDS = 60 * 60 * 8;

const guestSchema = z.object({ sid: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
const adminSchema = z.object({ role: z.literal("admin"), iat: z.number().int() });

export function cookieOptions(maxAge: number) {
  return { httpOnly: true, secure: isProduction(), sameSite: "lax" as const, path: "/", maxAge };
}

export const newSessionId = () => randomBytes(32).toString("base64url");

export async function sealGuest(sid: string): Promise<string> {
  return sealData({ sid }, { password: sessionEnv().SESSION_SECRET, ttl: GUEST_TTL_SECONDS });
}

export async function readGuestCookie(value: string | undefined): Promise<string | null> {
  if (!value) return null;
  try {
    const data = await unsealData<unknown>(value, { password: sessionEnv().SESSION_SECRET, ttl: GUEST_TTL_SECONDS });
    const parsed = guestSchema.safeParse(data);
    return parsed.success ? parsed.data.sid : null;
  } catch {
    return null;
  }
}

export async function sealAdmin(): Promise<string> {
  return sealData({ role: "admin", iat: Date.now() }, { password: sessionEnv().SESSION_SECRET, ttl: ADMIN_TTL_SECONDS });
}

/** True only for a valid, unexpired, correctly sealed admin cookie. */
export async function isAdminCookie(value: string | undefined): Promise<boolean> {
  if (!value) return false;
  try {
    const data = await unsealData<unknown>(value, { password: sessionEnv().SESSION_SECRET, ttl: ADMIN_TTL_SECONDS });
    return adminSchema.safeParse(data).success;
  } catch {
    return false;
  }
}
