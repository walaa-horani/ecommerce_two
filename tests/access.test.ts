import { randomUUID } from "node:crypto";
import { sealData } from "iron-session";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as outboxMetrics } from "@/app/api/admin/events/metrics/route";
import { GET as adminEvents } from "@/app/api/admin/events/route";
import { GET as orderStatus } from "@/app/api/orders/[token]/route";
import { priceItems } from "@/modules/catalog";
import { getOrderForOwner, placeOrder } from "@/modules/orders";
import { ADMIN_COOKIE, GUEST_COOKIE, isAdminCookie, sealAdmin, sealGuest } from "@/shared/auth/tokens";
import { db, disconnectDb } from "@/shared/db/prisma";
import { hasDb, resetDb, seedProduct } from "./helpers/db";

function request(url: string, cookies: Record<string, string> = {}): NextRequest {
  const cookie = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ");
  return new NextRequest(new URL(url, "http://localhost:3000"), { headers: cookie ? { cookie } : {} });
}

describe("admin access", () => {
  it("rejects a missing, forged or wrongly-signed admin cookie", async () => {
    expect(await isAdminCookie(undefined)).toBe(false);
    expect(await isAdminCookie("admin")).toBe(false);
    expect(await isAdminCookie("Fe26.2**forged**cookie")).toBe(false);
    const otherSecret = await sealData({ role: "admin", iat: Date.now() }, { password: "x".repeat(40) });
    expect(await isAdminCookie(otherSecret)).toBe(false);
    // A guest cookie is not an admin cookie.
    expect(await isAdminCookie(await sealGuest("g".repeat(43)))).toBe(false);
    expect(await isAdminCookie(await sealAdmin())).toBe(true);
  });

  it("GET /api/admin/events returns 401 for non-admins", async () => {
    expect((await adminEvents(request("/api/admin/events"))).status).toBe(401);
    expect((await adminEvents(request("/api/admin/events", { [ADMIN_COOKIE]: "forged" }))).status).toBe(401);
    expect((await adminEvents(request("/api/admin/events", { [GUEST_COOKIE]: await sealGuest("g".repeat(43)) }))).status).toBe(401);
  });

  it("GET /api/admin/events/metrics returns 401 for non-admins", async () => {
    const url = "/api/admin/events/metrics";
    expect((await outboxMetrics(request(url))).status).toBe(401);
    expect((await outboxMetrics(request(url, { [ADMIN_COOKIE]: "forged" }))).status).toBe(401);
    expect((await outboxMetrics(request(url, { [GUEST_COOKIE]: await sealGuest("g".repeat(43)) }))).status).toBe(401);
  });

  it.skipIf(!hasDb)("admin outbox metrics carry counts and errors, never payloads or PII", async () => {
    await resetDb();
    await seedProduct({ sku: "MET-1", priceMinor: 500, stock: 5 });
    await placeOrder({ sessionId: "m".repeat(43), idempotencyKey: randomUUID(), correlationId: randomUUID(), email: "metrics.person@example.com", cart: await priceItems([{ sku: "MET-1", quantity: 1 }]) });
    // A FAILED row whose error text mentions an email: it must come back masked.
    await db().outboxEvent.updateMany({ data: { status: "FAILED", attempts: 10, lastError: "boom for metrics.person@example.com" } });
    const res = await outboxMetrics(request("/api/admin/events/metrics", { [ADMIN_COOKIE]: await sealAdmin() }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const text = await res.text();
    const body = JSON.parse(text) as { failed: number; latestFailed: unknown[] };
    expect(body.failed).toBe(1);
    expect(body.latestFailed).toHaveLength(1);
    expect(text).not.toContain("metrics.person@example.com");
    expect(text).not.toContain("payload");
  });

  it.skipIf(!hasDb)("admins get metadata only, never payloads or PII", async () => {
    await resetDb();
    await seedProduct({ sku: "ADM-1", priceMinor: 500, stock: 5 });
    await placeOrder({ sessionId: "a".repeat(43), idempotencyKey: randomUUID(), correlationId: randomUUID(), email: "secret.person@example.com", cart: await priceItems([{ sku: "ADM-1", quantity: 1 }]) });
    const res = await adminEvents(request("/api/admin/events", { [ADMIN_COOKIE]: await sealAdmin() }));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("OrderPlaced");
    expect(text).not.toContain("secret.person@example.com");
    expect(text).not.toContain("payload");
  });
});

describe.skipIf(!hasDb)("order ownership", () => {
  const owner = "o".repeat(43);
  const intruder = "i".repeat(43);
  let token = "";

  beforeAll(async () => {
    await resetDb();
    await seedProduct({ sku: "OWN-1", priceMinor: 1200, stock: 5 });
    ({ trackingToken: token } = await placeOrder({
      sessionId: owner,
      idempotencyKey: randomUUID(),
      correlationId: randomUUID(),
      email: "owner@example.com",
      cart: await priceItems([{ sku: "OWN-1", quantity: 1 }]),
    }));
  });
  afterAll(() => disconnectDb());

  it("service: only the owning session can read the order", async () => {
    expect(await getOrderForOwner(token, owner)).not.toBeNull();
    expect(await getOrderForOwner(token, intruder)).toBeNull();
    expect(await getOrderForOwner(token, null)).toBeNull();
  });

  it("API: other users and anonymous callers get 404, the owner gets 200", async () => {
    const ctx = { params: Promise.resolve({ token }) };
    expect((await orderStatus(request(`/api/orders/${token}`, { [GUEST_COOKIE]: await sealGuest(intruder) }), ctx)).status).toBe(404);
    expect((await orderStatus(request(`/api/orders/${token}`), ctx)).status).toBe(404);
    const ok = await orderStatus(request(`/api/orders/${token}`, { [GUEST_COOKIE]: await sealGuest(owner) }), ctx);
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as Record<string, unknown>;
    expect(body).not.toHaveProperty("id");
    expect(JSON.stringify(body)).not.toContain("owner@example.com");
  });

  it("tracking tokens are not guessable or enumerable", async () => {
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const ctx = { params: Promise.resolve({ token: "1" }) };
    expect((await orderStatus(request("/api/orders/1", { [GUEST_COOKIE]: await sealGuest(owner) }), ctx)).status).toBe(404);
  });
});

describe("admin proxy", () => {
  it("redirects non-admins away from /admin/events and lets admins through", async () => {
    const { proxy } = await import("@/proxy");
    const anon = await proxy(request("/admin/events"));
    expect(anon.status).toBe(307);
    expect(anon.headers.get("location")).toContain("/admin/login");
    const forged = await proxy(request("/admin/events", { [ADMIN_COOKIE]: "forged" }));
    expect(forged.status).toBe(307);
    const admin = await proxy(request("/admin/events", { [ADMIN_COOKIE]: await sealAdmin() }));
    expect(admin.headers.get("location")).toBeNull();
  });
});
