import { formatMoney } from "@/shared/money";

export function Money({ minor, currency = "USD", className }: { minor: number; currency?: string; className?: string }) {
  return <span className={className}>{formatMoney(minor, currency)}</span>;
}
