import { NextResponse, type NextRequest } from "next/server";
import { getOrderForOwner } from "@/modules/orders";
import { GUEST_COOKIE, readGuestCookie } from "@/shared/auth/tokens";
import { jsonError } from "../../../_lib/http";

/** Owner-scoped order status. Anything but the owner's session gets 404. */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/orders/[token]">): Promise<NextResponse> {
  const { token } = await ctx.params;
  const sessionId = await readGuestCookie(req.cookies.get(GUEST_COOKIE)?.value);
  const order = await getOrderForOwner(token, sessionId);
  if (!order) return jsonError(404, "Not found");
  return NextResponse.json(order, { headers: { "cache-control": "private, no-store" } });
}
