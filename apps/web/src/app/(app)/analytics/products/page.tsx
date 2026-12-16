import type { Metadata } from "next";
import { ProductsView } from "./view";

export const metadata: Metadata = { title: "Product sales" };

export default function Page() {
  return <ProductsView />;
}
