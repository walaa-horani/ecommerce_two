import type { Metadata } from "next";
import { Breadcrumb } from "../../_components/Breadcrumb";
import { CartView } from "./CartView";

export const metadata: Metadata = { title: "Your Product List" };

export default function CartPage() {
  return (
    <div className="mx-auto max-w-6xl px-5 py-6">
      <Breadcrumb current="Product List" />
      <h1 className="mt-4 text-2xl font-semibold">Your Product List</h1>
      <CartView />
    </div>
  );
}
