import { NextResponse, type NextRequest } from "next/server";

/** Reject cross-site state-changing requests (defence in depth on top of SameSite=Lax). */
export function isSameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return req.headers.get("sec-fetch-site") !== "cross-site";
  try {
    return new URL(origin).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host"));
  } catch {
    return false;
  }
}

export function jsonError(status: number, error: string, correlationId?: string): NextResponse {
  return NextResponse.json(
    { error },
    { status, headers: { "cache-control": "no-store", ...(correlationId ? { "x-correlation-id": correlationId } : {}) } },
  );
}

export async function readJson(req: NextRequest, maxBytes = 16_384): Promise<unknown> {
  const text = await req.text();
  if (text.length > maxBytes) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}
