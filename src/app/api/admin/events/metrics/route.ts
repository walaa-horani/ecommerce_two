import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_COOKIE, isAdminCookie } from "@/shared/auth/tokens";
import { outboxMetrics } from "@/shared/events/monitor";
import { jsonError } from "../../../../_lib/http";

/** Admin-only outbox health: counts, lag, rate, latest failures. Never payloads. */
export async function GET(req: NextRequest): Promise<NextResponse> {
  if (!(await isAdminCookie(req.cookies.get(ADMIN_COOKIE)?.value))) return jsonError(401, "Unauthorized");
  const metrics = await outboxMetrics();
  return NextResponse.json(metrics, { headers: { "cache-control": "private, no-store" } });
}
