import { z } from "zod";
import { MAX_PRICE_SANTIM } from "./inventory.js";

export const PAYMENT_METHODS = {
  cash: "Cash",
  telebirr: "telebirr",
  cbe_birr: "CBE Birr",
  bank: "Bank transfer",
  card: "Card",
} as const;
export type PaymentMethod = keyof typeof PAYMENT_METHODS;
export const paymentMethodSchema = z.enum(Object.keys(PAYMENT_METHODS) as [PaymentMethod, ...PaymentMethod[]]);

export const EXPENSE_CATEGORIES = {
  rent: "Rent",
  utilities: "Utilities",
  salaries: "Salaries and wages",
  supplies: "Supplies",
  maintenance: "Repairs and maintenance",
  cleaning: "Cleaning",
  marketing: "Marketing",
  equipment: "Equipment",
  taxes_fees: "Taxes and fees",
  other: "Other",
} as const;
export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES;
export const expenseCategorySchema = z.enum(Object.keys(EXPENSE_CATEGORIES) as [ExpenseCategory, ...ExpenseCategory[]]);

export const DEFAULT_APPROVAL_THRESHOLD = 100_000;
export const MAX_SALE_LINE_QUANTITY = 1000;

const santim = z.number().int("Amount must be in whole santim").min(0).max(MAX_PRICE_SANTIM);
const positiveSantim = santim.min(1, "Amount must be more than zero");
const isoDate = z.iso.date("Use a valid date");
const reason = z.string().trim().min(5, "Give a reason of at least 5 characters").max(300);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();
const reference = z
  .string()
  .trim()
  .max(60)
  .transform((v) => v || null)
  .nullable()
  .optional();

export const paymentSchema = z
  .object({ method: paymentMethodSchema, amount: positiveSantim, reference })
  .refine((p) => p.method === "cash" || (p.reference?.length ?? 0) >= 4, { message: "Enter the transaction reference (at least 4 characters)", path: ["reference"] });
export type PaymentInput = z.input<typeof paymentSchema>;

const discount = santim.default(0);

export const saleLineSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("product"), productId: z.uuid(), quantity: z.number().int().min(1).max(MAX_SALE_LINE_QUANTITY), discount }),
  z.object({ kind: z.literal("membership"), membershipId: z.uuid(), discount }),
  z.object({ kind: z.literal("day_pass"), passProductId: z.uuid(), quantity: z.number().int().min(1).max(50), holderName: optionalText(100), discount }),
]);
export type SaleLineInput = z.input<typeof saleLineSchema>;

export const approvalSchema = z.object({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().min(1).max(256),
  code: z
    .string()
    .trim()
    .regex(/^(\d{6})?$/, "Enter the 6-digit code")
    .optional(),
});
export type ApprovalInput = z.input<typeof approvalSchema>;

export const createSaleSchema = z
  .object({
    clientRef: z.uuid(),
    memberId: z.uuid().nullable().optional(),
    lines: z.array(saleLineSchema).min(1, "The cart is empty").max(100),
    discount,
    discountReason: optionalText(200),
    payments: z.array(paymentSchema).max(5).default([]),
    cashTendered: santim.optional(),
    note: optionalText(300),
  })
  .refine((s) => (s.discount === 0 && s.lines.every((l) => l.discount === 0)) || !!s.discountReason, { message: "Give a reason for the discount", path: ["discountReason"] })
  .refine(
    (s) => {
      const ids = s.lines.flatMap((l) => (l.kind === "membership" ? [l.membershipId] : []));
      return new Set(ids).size === ids.length;
    },
    { message: "A membership can only be in the cart once", path: ["lines"] },
  );
export type CreateSaleInput = z.input<typeof createSaleSchema>;

export const refundSchema = z.object({
  lines: z
    .array(z.object({ saleLineId: z.uuid(), quantity: z.number().int().min(1).max(MAX_SALE_LINE_QUANTITY), restock: z.boolean().default(true) }))
    .min(1, "Pick what is being refunded")
    .max(100)
    .refine((lines) => new Set(lines.map((l) => l.saleLineId)).size === lines.length, "Each line can appear only once"),
  reason,
  payments: z.array(paymentSchema).max(5).default([]),
  approval: approvalSchema.optional(),
});
export type RefundInput = z.input<typeof refundSchema>;

export const voidSchema = z.object({ reason, approval: approvalSchema.optional() });
export type VoidInput = z.input<typeof voidSchema>;

export const saleListQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  cashierId: z.uuid().optional(),
  memberId: z.uuid().optional(),
  sessionId: z.uuid().optional(),
  search: z.string().trim().max(40).optional(),
  cursor: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const openDrawerSchema = z.object({ openingFloat: santim });
export const closeDrawerSchema = z.object({ counted: santim, note: optionalText(300) });
export const forceCloseDrawerSchema = closeDrawerSchema.extend({ note: reason });
export const cashMovementSchema = z.object({ type: z.enum(["pay_in", "pay_out"]), amount: positiveSantim, reason });

export const expenseSchema = z
  .object({
    date: isoDate,
    category: expenseCategorySchema,
    description: z.string().trim().min(2, "Describe the expense").max(200),
    amount: positiveSantim,
    method: paymentMethodSchema,
    reference,
    payee: optionalText(100),
    fromDrawer: z.boolean().default(false),
  })
  .refine((e) => e.method === "cash" || (e.reference?.length ?? 0) >= 4, { message: "Enter the transaction reference (at least 4 characters)", path: ["reference"] })
  .refine((e) => e.method === "cash" || !e.fromDrawer, { message: "Only cash can come from the drawer", path: ["fromDrawer"] });
export type ExpenseInput = z.input<typeof expenseSchema>;

export const expenseListQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  category: expenseCategorySchema.optional(),
});

export const reverseSchema = z.object({ reason });
export const closeDaySchema = z.object({ note: optionalText(300) });

export type LineAmounts = { net: number; tax: number; total: number };

export function lineAmounts(gross: number, taxRateBp: number, priceIncludesTax: boolean): LineAmounts {
  if (priceIncludesTax) {
    const tax = Math.round((gross * taxRateBp) / (10_000 + taxRateBp));
    return { net: gross - tax, tax, total: gross };
  }
  const tax = Math.round((gross * taxRateBp) / 10_000);
  return { net: gross, tax, total: gross + tax };
}

export function allocate(amount: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (amount === 0 || sum === 0) return weights.map(() => 0);
  const exact = weights.map((w) => (amount * w) / sum);
  const shares = exact.map(Math.floor);
  let left = amount - shares.reduce((a, b) => a + b, 0);
  const order = exact.map((e, i) => [e - Math.floor(e), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    shares[i]! += 1;
    left -= 1;
  }
  return shares;
}

export type CartLinePricing = { unitPrice: number; quantity: number; discount: number; taxRateBp: number; priceIncludesTax: boolean };
export type PricedLine = LineAmounts & { gross: number; discount: number };
export type PricedCart = { lines: PricedLine[]; subtotal: number; discount: number; tax: number; total: number };

export function priceCart(lines: CartLinePricing[], saleDiscount: number): PricedCart {
  const afterLine = lines.map((l) => l.unitPrice * l.quantity - l.discount);
  const shares = allocate(saleDiscount, afterLine.map((v) => Math.max(0, v)));
  const priced = lines.map((l, i) => {
    const discount = l.discount + shares[i]!;
    const gross = l.unitPrice * l.quantity;
    return { gross, discount, ...lineAmounts(gross - discount, l.taxRateBp, l.priceIncludesTax) };
  });
  const sum = (k: keyof PricedLine) => priced.reduce((a, l) => a + l[k], 0);
  return { lines: priced, subtotal: sum("gross"), discount: sum("discount"), tax: sum("tax"), total: sum("total") };
}

export type PersonRef = { id: string; fullName: string };
export type SaleStatus = "completed" | "partially_refunded" | "refunded" | "voided";
export type SaleLineKind = "product" | "membership" | "day_pass";

export type PaymentEntry = { method: PaymentMethod; amount: number; reference: string | null };

export type SaleSummary = {
  id: string;
  number: string;
  at: string;
  businessDate: string;
  cashier: PersonRef | null;
  customer: { id: string; fullName: string; memberNumber: string } | null;
  itemCount: number;
  discount: number;
  tax: number;
  total: number;
  refunded: number;
  status: SaleStatus;
  methods: PaymentMethod[];
};

export type SaleLineDetail = {
  id: string;
  kind: SaleLineKind;
  description: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  taxRateBp: number;
  priceIncludesTax: boolean;
  net: number;
  tax: number;
  total: number;
  refundedQuantity: number;
  refundedAmount: number;
  productId: string | null;
  membership: { id: string; number: string } | null;
  passes: { id: string; code: string; status: string }[];
};

export type RefundDetail = {
  id: string;
  number: string;
  kind: "refund" | "void";
  at: string;
  businessDate: string;
  reason: string;
  total: number;
  tax: number;
  by: PersonRef | null;
  approvedBy: PersonRef | null;
  lines: { saleLineId: string; description: string; quantity: number; total: number; restocked: boolean }[];
  payments: PaymentEntry[];
};

export type SaleDetail = SaleSummary & {
  subtotal: number;
  discountReason: string | null;
  note: string | null;
  cashTendered: number | null;
  change: number | null;
  sessionId: string | null;
  lines: SaleLineDetail[];
  payments: PaymentEntry[];
  refunds: RefundDetail[];
  fiscalStatus: "pending";
};

export type SalePage = { entries: SaleSummary[]; nextCursor: string | null };

export type PosCatalog = {
  products: { id: string; name: string; sku: string; barcode: string | null; category: string | null; unit: string; price: number; taxRateBp: number; priceIncludesTax: boolean; trackStock: boolean; onHand: number }[];
  passes: { id: string; name: string; area: "gym" | "spa"; price: number; taxRateBp: number; priceIncludesTax: boolean; validityDays: number; entries: number }[];
  plans: { id: string; name: string; kind: "single" | "group"; maxMembers: number; price: number; taxRateBp: number; priceIncludesTax: boolean; durationLabel: string }[];
  approvalThreshold: number;
};

export type PendingMembership = {
  id: string;
  number: string;
  planName: string;
  price: number;
  taxRateBp: number;
  priceIncludesTax: boolean;
  startDate: string;
  endDate: string;
  owner: { id: string; fullName: string; memberNumber: string };
};

export type DrawerStatus = "open" | "closed";

export type DrawerSummary = {
  id: string;
  blind: boolean;
  number: string;
  status: DrawerStatus;
  user: PersonRef;
  businessDate: string;
  openedAt: string;
  closedAt: string | null;
  closedBy: PersonRef | null;
  forceClosed: boolean;
  openingFloat: number;
  cashSales: number;
  cashRefunds: number;
  payIns: number;
  payOuts: number;
  cashExpenses: number;
  expected: number | null;
  counted: number | null;
  variance: number | null;
  saleCount: number;
  note: string | null;
};

export type CashMovementEntry = { id: string; type: "pay_in" | "pay_out"; amount: number; reason: string; at: string; by: PersonRef | null };

export type DrawerDetail = DrawerSummary & { movements: CashMovementEntry[]; byMethod: Record<PaymentMethod, number> };

export type ExpenseEntry = {
  id: string;
  number: string;
  date: string;
  category: ExpenseCategory;
  description: string;
  amount: number;
  method: PaymentMethod;
  reference: string | null;
  payee: string | null;
  fromDrawer: boolean;
  by: PersonRef | null;
  createdAt: string;
  reverses: { id: string; number: string } | null;
  reversedBy: { id: string; number: string } | null;
  reason: string | null;
};

export type DaySummary = {
  date: string;
  closed: { at: string; by: PersonRef | null; note: string | null } | null;
  sales: { count: number; subtotal: number; discount: number; tax: number; total: number };
  refunds: { count: number; tax: number; total: number };
  netSales: number;
  netTax: number;
  payments: Record<PaymentMethod, number>;
  expenses: { count: number; total: number; byMethod: Record<PaymentMethod, number> };
  drawers: DrawerSummary[];
  openDrawers: number;
  cashVariance: number;
  costOfGoods: number;
};

export type DayListEntry = { date: string; closed: boolean; closedAt: string | null; netSales: number; saleCount: number };

const pad = (n: number, width = 6) => String(n).padStart(width, "0");
export const formatSaleNumber = (n: number) => `S-${pad(n)}`;
export const formatRefundNumber = (n: number) => `RF-${pad(n)}`;
export const formatDrawerNumber = (n: number) => `D-${pad(n, 5)}`;
export const formatExpenseNumber = (n: number) => `EX-${pad(n)}`;

export function emptyByMethod(): Record<PaymentMethod, number> {
  return { cash: 0, telebirr: 0, cbe_birr: 0, bank: 0, card: 0 };
}

const share = (value: number, done: number, qty: number) => Math.floor((value * done) / qty);

// Shares are taken on the cumulative quantity, so refunding a line in several steps adds up to exactly its total.
export function refundShare(line: { quantity: number; net: number; tax: number }, alreadyRefunded: number, quantity: number): LineAmounts {
  const after = alreadyRefunded + quantity;
  const net = share(line.net, after, line.quantity) - share(line.net, alreadyRefunded, line.quantity);
  const tax = share(line.tax, after, line.quantity) - share(line.tax, alreadyRefunded, line.quantity);
  return { net, tax, total: net + tax };
}
