"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { verifyPassword } from "@/shared/auth/crypto";
import { hitRateLimit } from "@/shared/auth/rateLimit";
import { endAdminSession, startAdminSession } from "@/shared/auth/session";
import { adminEnv } from "@/shared/env";
import { logger } from "@/shared/logger";

export type LoginState = { error: string | null };

const schema = z.object({ password: z.string().min(1).max(200) });

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = schema.safeParse({ password: formData.get("password") });
  if (!parsed.success) return { error: "Enter the admin password." };

  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
  if (!(await hitRateLimit(`admin-login:${ip}`, 5, 15 * 60))) {
    logger.warn("admin.login_rate_limited");
    return { error: "Too many attempts. Try again in 15 minutes." };
  }
  if (!verifyPassword(parsed.data.password, adminEnv().ADMIN_PASSWORD_HASH)) {
    logger.warn("admin.login_failed");
    return { error: "Wrong password." };
  }
  await startAdminSession();
  logger.info("admin.login_succeeded");
  redirect("/admin/events");
}

export async function logoutAction(): Promise<void> {
  await endAdminSession();
  redirect("/admin/login");
}
