import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ADMIN_COOKIE, isAdminCookie } from "@/shared/auth/tokens";
import { eventStats, listEvents } from "@/shared/events/monitor";
import { jsonError } from "../../../_lib/http";

const query = z.object({
  correlationId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

/** Admin-only event feed: metadata only, never payloads. */
export async function GET(req: NextRequest): Promise<NextResponse> {
  if (!(await isAdminCookie(req.cookies.get(ADMIN_COOKIE)?.value))) return jsonError(401, "Unauthorized");
  const parsed = query.safeParse({
    correlationId: req.nextUrl.searchParams.get("correlationId") || undefined,
    limit: req.nextUrl.searchParams.get("limit") || undefined,
  });
  if (!parsed.success) return jsonError(400, "Invalid query");
  const [events, stats] = await Promise.all([listEvents(parsed.data), eventStats()]);
  return NextResponse.json({ events, stats }, { headers: { "cache-control": "private, no-store" } });
}
