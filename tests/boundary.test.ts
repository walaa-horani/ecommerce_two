import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({ cwd: process.cwd() });

async function restrictedErrors(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).filter((m) => m.ruleId === "no-restricted-imports").map((m) => m.message);
}

describe("module boundary lint rule", () => {
  it.each([
    ["value import of another module", `import { handleInventoryEvent } from "@/modules/inventory";\nexport const x = handleInventoryEvent;`, "src/modules/orders/service/x.ts"],
    ["type-only import of another module", `import type { Product } from "@/modules/catalog";\nexport type X = Product;`, "src/modules/orders/service/x.ts"],
    ["deep import into another module", `import { reserveLines } from "@/modules/inventory/repository/stockRepository";\nexport const x = reserveLines;`, "src/modules/payments/handlers/x.ts"],
    ["relative import into another module", `import { handleOrderEvent } from "../../orders";\nexport const x = handleOrderEvent;`, "src/modules/notifications/handlers/x.ts"],
    ["Prisma outside repository/", `import { db } from "@/shared/db/prisma";\nexport const x = db;`, "src/modules/orders/service/x.ts"],
    ["app deep-importing a module", `import { placeOrder } from "@/modules/orders/service/orderService";\nexport const x = placeOrder;`, "src/app/api/x/route.ts"],
    ["app using Prisma directly", `import { db } from "@/shared/db/prisma";\nexport const x = db;`, "src/app/api/x/route.ts"],
  ])("fails on %s", async (_name, code, file) => {
    expect(await restrictedErrors(code, file)).not.toHaveLength(0);
  });

  it.each([
    ["own module files", `import * as repo from "../repository/orderRepository";\nexport const x = repo;`, "src/modules/orders/service/x.ts"],
    ["shared event bus", `import { createEvent } from "@/shared/events";\nexport const x = createEvent;`, "src/modules/orders/service/x.ts"],
    ["Prisma inside repository/", `import { db } from "@/shared/db/prisma";\nexport const x = db;`, "src/modules/orders/repository/x.ts"],
    ["app using a module's public index", `import { placeOrder } from "@/modules/orders";\nexport const x = placeOrder;`, "src/app/api/x/route.ts"],
  ])("allows %s", async (_name, code, file) => {
    expect(await restrictedErrors(code, file)).toEqual([]);
  });
});
