/** Money is always integer minor units (cents). Formatting is display-only. */
export function formatMoney(minor: number, currency = "USD"): string {
  if (!Number.isSafeInteger(minor)) throw new Error("money must be an integer number of minor units");
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(minor / 100);
}
