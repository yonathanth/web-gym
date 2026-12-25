import { z } from "zod";

export const MAX_PRICE_SANTIM = 1_000_000_000;
export const MAX_QUANTITY = 100_000;
export const DEFAULT_VAT_BP = 1500;

const santim = z.number().int("Amount must be in whole santim").min(0).max(MAX_PRICE_SANTIM);
const quantity = z.number().int("Use whole units").min(1, "Quantity must be at least 1").max(MAX_QUANTITY);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();

export const UNITS = ["pcs", "bottle", "bar", "pack", "box", "can", "kg", "litre"] as const;

export const ADJUSTMENT_REASONS = {
  count_correction: { label: "Count correction", direction: "both" },
  found: { label: "Found stock", direction: "in" },
  damaged: { label: "Damaged", direction: "out" },
  expired: { label: "Expired", direction: "out" },
  theft: { label: "Missing or stolen", direction: "out" },
  internal_use: { label: "Used by the gym", direction: "out" },
  supplier_return: { label: "Returned to supplier", direction: "out" },
  other: { label: "Other", direction: "both" },
} as const;

export type AdjustmentReason = keyof typeof ADJUSTMENT_REASONS;
export const adjustmentReasonSchema = z.enum(Object.keys(ADJUSTMENT_REASONS) as [AdjustmentReason, ...AdjustmentReason[]]);

export const MOVEMENT_TYPES = {
  receipt: "Received",
  adjustment: "Adjustment",
  count: "Stock count",
  sale: "Sale",
  sale_return: "Sale return",
} as const;
export type MovementType = keyof typeof MOVEMENT_TYPES;

export const categorySchema = z.object({
  name: z.string().trim().min(2, "Enter a category name").max(60),
  description: z.string().trim().max(200).optional().default(""),
});
export type CategoryInput = z.input<typeof categorySchema>;

export const supplierSchema = z.object({
  name: z.string().trim().min(2, "Enter the supplier's name").max(100),
  contactName: optionalText(100),
  phone: z
    .string()
    .trim()
    .regex(/^(\+?[0-9 ]{9,16})?$/, "Enter a valid phone number")
    .transform((v) => v.replace(/\s/g, "") || null)
    .nullable()
    .optional(),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.union([z.literal(""), z.email("Enter a valid email")]))
    .transform((v) => v || null)
    .nullable()
    .optional(),
  tin: z
    .string()
    .trim()
    .regex(/^(\d{10})?$/, "TIN is 10 digits")
    .transform((v) => v || null)
    .nullable()
    .optional(),
  address: optionalText(200),
  notes: optionalText(500),
});
export type SupplierInput = z.input<typeof supplierSchema>;

export const productSchema = z.object({
  name: z.string().trim().min(2, "Enter a product name").max(100),
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([A-Z0-9][A-Z0-9-]{1,31})?$/, "SKU: letters, numbers and dashes, 2 to 32 characters")
    .transform((v) => v || null)
    .nullable()
    .optional(),
  barcode: z
    .string()
    .trim()
    .regex(/^(\d{6,14})?$/, "Barcode: 6 to 14 digits")
    .transform((v) => v || null)
    .nullable()
    .optional(),
  categoryId: z.uuid().nullable().optional(),
  unit: z.enum(UNITS).default("pcs"),
  sellPrice: santim,
  taxRateBp: z.number().int().min(0).max(5000).optional(),
  exciseRateBp: z.number().int().min(0).max(50_000).default(0),
  hsCode: z
    .string()
    .trim()
    .regex(/^([0-9.]{4,14})?$/, "HS code: 4 to 14 digits")
    .transform((v) => v || null)
    .nullable()
    .optional(),
  priceIncludesTax: z.boolean().default(true),
  trackStock: z.boolean().default(true),
  reorderLevel: z.number().int().min(0).max(MAX_QUANTITY).default(0),
});
export type ProductInput = z.input<typeof productSchema>;
export const productUpdateSchema = productSchema.partial();

export const productListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  categoryId: z.uuid().optional(),
  status: z.enum(["active", "archived"]).default("active"),
  stock: z.enum(["low", "out"]).optional(),
});

export const receiptSchema = z.object({
  supplierId: z.uuid().nullable().optional(),
  reference: optionalText(60),
  note: optionalText(500),
  lines: z
    .array(z.object({ productId: z.uuid(), quantity, unitCost: santim }))
    .min(1, "Add at least one product")
    .max(200)
    .refine((lines) => new Set(lines.map((l) => l.productId)).size === lines.length, "Each product can appear only once"),
});
export type ReceiptInput = z.input<typeof receiptSchema>;

export const adjustmentSchema = z
  .object({
    productId: z.uuid(),
    direction: z.enum(["in", "out"]),
    quantity,
    reason: adjustmentReasonSchema,
    note: optionalText(500),
    unitCost: santim.optional(),
  })
  .refine((a) => {
    const allowed = ADJUSTMENT_REASONS[a.reason].direction;
    return allowed === "both" || allowed === a.direction;
  }, "That reason doesn't fit this direction")
  .refine((a) => a.reason !== "other" || !!a.note, { message: "Explain the adjustment in the note", path: ["note"] });
export type AdjustmentInput = z.input<typeof adjustmentSchema>;

export const stockCountSchema = z.object({
  note: optionalText(500),
  lines: z
    .array(z.object({ productId: z.uuid(), counted: z.number().int().min(0).max(MAX_QUANTITY) }))
    .min(1, "Count at least one product")
    .max(1000)
    .refine((lines) => new Set(lines.map((l) => l.productId)).size === lines.length, "Each product can appear only once"),
});
export type StockCountInput = z.input<typeof stockCountSchema>;

export const movementQuerySchema = z.object({
  productId: z.uuid().optional(),
  type: z.enum(Object.keys(MOVEMENT_TYPES) as [MovementType, ...MovementType[]]).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  cursor: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type CategorySummary = { id: string; name: string; description: string; archived: boolean; productCount: number };

export type SupplierSummary = {
  id: string;
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  tin: string | null;
  address: string | null;
  notes: string | null;
  archived: boolean;
  receiptCount: number;
  lastReceiptAt: string | null;
};

export type StockStatus = "ok" | "low" | "out" | "untracked";

export type ProductSummary = {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  category: { id: string; name: string } | null;
  unit: string;
  sellPrice: number;
  taxRateBp: number;
  exciseRateBp: number;
  hsCode: string | null;
  priceIncludesTax: boolean;
  trackStock: boolean;
  reorderLevel: number;
  onHand: number;
  avgCost: number | null;
  stockValue: number | null;
  stockStatus: StockStatus;
  archived: boolean;
  updatedAt: string;
};

export type MovementEntry = {
  id: string;
  at: string;
  type: MovementType;
  product: { id: string; name: string; sku: string; unit: string };
  quantity: number;
  unitCost: number;
  totalCost: number;
  onHandAfter: number;
  valueAfter: number;
  reason: AdjustmentReason | null;
  note: string | null;
  receipt: { id: string; number: string } | null;
  actor: { id: string; fullName: string } | null;
};

export type MovementPage = { entries: MovementEntry[]; nextCursor: string | null };

export type ReceiptSummary = {
  id: string;
  number: string;
  supplier: { id: string; name: string } | null;
  reference: string | null;
  note: string | null;
  lineCount: number;
  totalCost: number;
  receivedAt: string;
  receivedBy: { id: string; fullName: string } | null;
};

export type ReceiptDetail = ReceiptSummary & {
  lines: { productId: string; name: string; sku: string; unit: string; quantity: number; unitCost: number; totalCost: number }[];
};

export type InventorySummary = { productCount: number; stockValue: number; lowStock: number; outOfStock: number; unitsOnHand: number };

export function formatReceiptNumber(n: number): string {
  return `GRN-${String(n).padStart(6, "0")}`;
}

export function stockStatus(p: { trackStock: boolean; onHand: number; reorderLevel: number }): StockStatus {
  if (!p.trackStock) return "untracked";
  if (p.onHand <= 0) return "out";
  if (p.onHand <= p.reorderLevel) return "low";
  return "ok";
}
