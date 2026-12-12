import "server-only";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import {
  ADMIN_COOKIE,
  ADMIN_TTL_SECONDS,
  cookieOptions,
  GUEST_COOKIE,
  GUEST_TTL_SECONDS,
  isAdminCookie,
  newSessionId,
  readGuestCookie,
  sealAdmin,
  sealGuest,
} from "./tokens";

/** Current guest session id, or null. Read-only (safe in Server Components). */
export async function getGuestSessionId(): Promise<string | null> {
  return readGuestCookie((await cookies()).get(GUEST_COOKIE)?.value);
}

/** Get or create the guest session. Only call from Route Handlers / Server Actions. */
export async function ensureGuestSessionId(): Promise<string> {
  const existing = await getGuestSessionId();
  if (existing) return existing;
  const sid = newSessionId();
  (await cookies()).set(GUEST_COOKIE, await sealGuest(sid), cookieOptions(GUEST_TTL_SECONDS));
  return sid;
}

export async function isAdmin(): Promise<boolean> {
  return isAdminCookie((await cookies()).get(ADMIN_COOKIE)?.value);
}

/** Server-side gate for admin pages. Non-admins get a 404 (the page's existence is not revealed). */
export async function requireAdmin(): Promise<void> {
  if (!(await isAdmin())) notFound();
}

export async function startAdminSession(): Promise<void> {
  (await cookies()).set(ADMIN_COOKIE, await sealAdmin(), cookieOptions(ADMIN_TTL_SECONDS));
}

export async function endAdminSession(): Promise<void> {
  (await cookies()).delete(ADMIN_COOKIE);
}
