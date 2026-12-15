import { BadRequestException } from "@nestjs/common";
import { refundShare } from "@gym/shared";

export type RefundableLine = {
  id: string;
  kind: "product" | "membership" | "day_pass";
  description: string;
  quantity: number;
  net: number;
  tax: number;
  costTotal: bigint;
  productId: string | null;
  membershipId: string | null;
  refunded: number;
};

export type RefundRequest = { saleLineId: string; quantity: number; restock: boolean };

export type PlannedRefundLine = {
  line: RefundableLine;
  quantity: number;
  net: number;
  tax: number;
  total: number;
  costTotal: bigint;
  unitCost: number;
  restock: boolean;
};

export type RefundPlan = { lines: PlannedRefundLine[]; net: number; tax: number; total: number; costTotal: bigint };

const portionBig = (value: bigint, done: number, qty: number) => (value * BigInt(done)) / BigInt(qty);

export function planRefund(lines: RefundableLine[], requests: RefundRequest[]): RefundPlan {
  const planned = requests.map((r) => {
    const line = lines.find((l) => l.id === r.saleLineId);
    if (!line) throw new BadRequestException({ message: "That item isn't on this sale.", code: "unknown_line" });
    const remaining = line.quantity - line.refunded;
    if (remaining <= 0) throw new BadRequestException({ message: `${line.description} has already been refunded.`, code: "already_refunded" });
    if (r.quantity > remaining) throw new BadRequestException({ message: `Only ${remaining} of ${line.description} can still be refunded.`, code: "refund_too_many" });
    const after = line.refunded + r.quantity;
    const { net, tax } = refundShare(line, line.refunded, r.quantity);
    const restock = line.kind === "product" && r.restock;
    const share = portionBig(line.costTotal, after, line.quantity) - portionBig(line.costTotal, line.refunded, line.quantity);
    const unitCost = restock ? Number((share + BigInt(r.quantity) / 2n) / BigInt(r.quantity)) : 0;
    return { line, quantity: r.quantity, net, tax, total: net + tax, restock, unitCost, costTotal: BigInt(unitCost) * BigInt(r.quantity) };
  });
  return {
    lines: planned,
    net: planned.reduce((a, l) => a + l.net, 0),
    tax: planned.reduce((a, l) => a + l.tax, 0),
    total: planned.reduce((a, l) => a + l.total, 0),
    costTotal: planned.reduce((a, l) => a + l.costTotal, 0n),
  };
}
