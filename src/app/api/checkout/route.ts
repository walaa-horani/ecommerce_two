import { NextResponse, type NextRequest } from "next/server";
import { CatalogError, priceItems } from "@/modules/catalog";
import { checkoutRequestSchema, IdempotencyConflictError, placeOrder } from "@/modules/orders";
import { ensureGuestSessionId } from "@/shared/auth/session";
import { CORRELATION_HEADER, resolveCorrelationId } from "@/shared/correlation";
import { logger, withLogContext } from "@/shared/logger";
import { isSameOrigin, jsonError, readJson } from "../../_lib/http";

/**
 * Non-blocking checkout. Prices come from the catalog (server), the order and
 * its OrderPlaced outbox event commit in one transaction, and we answer 202
 * immediately. Stock, payment and notifications run in the worker process.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const correlationId = resolveCorrelationId(req.headers.get(CORRELATION_HEADER));
  return withLogContext({ correlationId }, async () => {
    if (!isSameOrigin(req)) return jsonError(403, "Forbidden", correlationId);

    const parsed = checkoutRequestSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError(400, "Invalid checkout request", correlationId);

    try {
      const sessionId = await ensureGuestSessionId();
      const cart = await priceItems(parsed.data.items);
      const result = await placeOrder({
        sessionId,
        idempotencyKey: parsed.data.idempotencyKey,
        correlationId,
        email: parsed.data.email,
        cart,
      });
      return NextResponse.json(
        { trackingToken: result.trackingToken, status: result.status },
        { status: result.created ? 202 : 200, headers: { [CORRELATION_HEADER]: correlationId, "cache-control": "no-store" } },
      );
    } catch (error) {
      if (error instanceof CatalogError) return jsonError(422, error.message, correlationId);
      if (error instanceof IdempotencyConflictError) return jsonError(409, "This checkout was already submitted with different items.", correlationId);
      logger.error("checkout.failed", { error });
      return jsonError(500, "Checkout failed. Please try again.", correlationId);
    }
  });
}
