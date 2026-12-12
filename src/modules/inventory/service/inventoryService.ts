import * as repo from "../repository/stockRepository";

/** Read-only stock info for the storefront ("in stock" badges). */
export async function getAvailability(skus: string[]): Promise<Record<string, number>> {
  return Object.fromEntries(await repo.getStockForSkus(skus));
}

export const getStockLevel = (sku: string) => repo.getStock(sku);
