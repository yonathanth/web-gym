-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('cash', 'telebirr', 'cbe_birr', 'bank', 'card');

-- CreateEnum
CREATE TYPE "SaleLineKind" AS ENUM ('product', 'membership', 'day_pass');

-- CreateEnum
CREATE TYPE "RefundKind" AS ENUM ('refund', 'void');

-- CreateEnum
CREATE TYPE "CashMovementType" AS ENUM ('pay_in', 'pay_out');

-- CreateEnum
CREATE TYPE "ExpenseCategory" AS ENUM ('rent', 'utilities', 'salaries', 'supplies', 'maintenance', 'cleaning', 'marketing', 'equipment', 'taxes_fees', 'other');

-- AlterTable
ALTER TABLE "day_passes" ADD COLUMN     "sale_line_id" UUID;

-- CreateTable
CREATE TABLE "cash_sessions" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "user_id" UUID NOT NULL,
    "business_date" DATE NOT NULL,
    "opening_float" INTEGER NOT NULL,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMP(3),
    "closed_by_id" UUID,
    "expected_cash" INTEGER,
    "counted_cash" INTEGER,
    "variance" INTEGER,
    "force_closed" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,

    CONSTRAINT "cash_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "client_ref" UUID NOT NULL,
    "business_date" DATE NOT NULL,
    "cashier_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "member_id" UUID,
    "subtotal" INTEGER NOT NULL,
    "discount" INTEGER NOT NULL,
    "tax" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "discount_reason" TEXT,
    "note" TEXT,
    "cash_tendered" INTEGER,
    "change" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_lines" (
    "id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "kind" "SaleLineKind" NOT NULL,
    "product_id" UUID,
    "membership_id" UUID,
    "pass_product_id" UUID,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" INTEGER NOT NULL,
    "discount" INTEGER NOT NULL,
    "tax_rate_bp" INTEGER NOT NULL,
    "price_includes_tax" BOOLEAN NOT NULL,
    "net" INTEGER NOT NULL,
    "tax" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "cost_total" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "sale_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "sale_id" UUID NOT NULL,
    "kind" "RefundKind" NOT NULL,
    "business_date" DATE NOT NULL,
    "session_id" UUID,
    "reason" TEXT NOT NULL,
    "net" INTEGER NOT NULL,
    "tax" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "cost_total" BIGINT NOT NULL DEFAULT 0,
    "created_by_id" UUID NOT NULL,
    "approved_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refund_lines" (
    "id" UUID NOT NULL,
    "refund_id" UUID NOT NULL,
    "sale_line_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "net" INTEGER NOT NULL,
    "tax" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "cost_total" BIGINT NOT NULL DEFAULT 0,
    "restocked" BOOLEAN NOT NULL,

    CONSTRAINT "refund_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "sale_id" UUID,
    "refund_id" UUID,
    "method" "PaymentMethod" NOT NULL,
    "amount" INTEGER NOT NULL,
    "reference" TEXT,
    "session_id" UUID,
    "business_date" DATE NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_movements" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "type" "CashMovementType" NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "business_date" DATE NOT NULL,
    "actor_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "business_date" DATE NOT NULL,
    "category" "ExpenseCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" TEXT,
    "payee" TEXT,
    "session_id" UUID,
    "reverses_id" UUID,
    "reason" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_days" (
    "date" DATE NOT NULL,
    "closed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_by_id" UUID NOT NULL,
    "note" TEXT,
    "summary" JSONB NOT NULL,

    CONSTRAINT "business_days_pkey" PRIMARY KEY ("date")
);

-- CreateIndex
CREATE UNIQUE INDEX "cash_sessions_number_key" ON "cash_sessions"("number");

-- CreateIndex
CREATE INDEX "cash_sessions_user_id_closed_at_idx" ON "cash_sessions"("user_id", "closed_at");

-- CreateIndex
CREATE INDEX "cash_sessions_business_date_idx" ON "cash_sessions"("business_date");

-- CreateIndex
CREATE UNIQUE INDEX "sales_number_key" ON "sales"("number");

-- CreateIndex
CREATE UNIQUE INDEX "sales_client_ref_key" ON "sales"("client_ref");

-- CreateIndex
CREATE INDEX "sales_business_date_idx" ON "sales"("business_date");

-- CreateIndex
CREATE INDEX "sales_cashier_id_created_at_idx" ON "sales"("cashier_id", "created_at");

-- CreateIndex
CREATE INDEX "sales_member_id_idx" ON "sales"("member_id");

-- CreateIndex
CREATE INDEX "sales_session_id_idx" ON "sales"("session_id");

-- CreateIndex
CREATE INDEX "sale_lines_product_id_idx" ON "sale_lines"("product_id");

-- CreateIndex
CREATE INDEX "sale_lines_membership_id_idx" ON "sale_lines"("membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_lines_sale_id_line_no_key" ON "sale_lines"("sale_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_number_key" ON "refunds"("number");

-- CreateIndex
CREATE INDEX "refunds_sale_id_idx" ON "refunds"("sale_id");

-- CreateIndex
CREATE INDEX "refunds_business_date_idx" ON "refunds"("business_date");

-- CreateIndex
CREATE INDEX "refund_lines_sale_line_id_idx" ON "refund_lines"("sale_line_id");

-- CreateIndex
CREATE INDEX "payments_sale_id_idx" ON "payments"("sale_id");

-- CreateIndex
CREATE INDEX "payments_refund_id_idx" ON "payments"("refund_id");

-- CreateIndex
CREATE INDEX "payments_session_id_method_idx" ON "payments"("session_id", "method");

-- CreateIndex
CREATE INDEX "payments_business_date_method_idx" ON "payments"("business_date", "method");

-- CreateIndex
CREATE INDEX "cash_movements_session_id_idx" ON "cash_movements"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_number_key" ON "expenses"("number");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_reverses_id_key" ON "expenses"("reverses_id");

-- CreateIndex
CREATE INDEX "expenses_business_date_idx" ON "expenses"("business_date");

-- CreateIndex
CREATE INDEX "expenses_category_business_date_idx" ON "expenses"("category", "business_date");

-- AddForeignKey
ALTER TABLE "day_passes" ADD CONSTRAINT "day_passes_sale_line_id_fkey" FOREIGN KEY ("sale_line_id") REFERENCES "sale_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_sessions" ADD CONSTRAINT "cash_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_sessions" ADD CONSTRAINT "cash_sessions_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_cashier_id_fkey" FOREIGN KEY ("cashier_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "cash_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_pass_product_id_fkey" FOREIGN KEY ("pass_product_id") REFERENCES "pass_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "cash_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund_lines" ADD CONSTRAINT "refund_lines_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund_lines" ADD CONSTRAINT "refund_lines_sale_line_id_fkey" FOREIGN KEY ("sale_line_id") REFERENCES "sale_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "cash_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "cash_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "cash_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_reverses_id_fkey" FOREIGN KEY ("reverses_id") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_days" ADD CONSTRAINT "business_days_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "cash_sessions_one_open_per_user" ON "cash_sessions" ("user_id") WHERE "closed_at" IS NULL;

ALTER TABLE "cash_sessions" ADD CONSTRAINT "cash_sessions_amounts" CHECK ("opening_float" >= 0 AND ("counted_cash" IS NULL OR "counted_cash" >= 0));
ALTER TABLE "cash_sessions" ADD CONSTRAINT "cash_sessions_closed_complete" CHECK (
  ("closed_at" IS NULL AND "counted_cash" IS NULL AND "expected_cash" IS NULL AND "variance" IS NULL)
  OR ("closed_at" IS NOT NULL AND "counted_cash" IS NOT NULL AND "expected_cash" IS NOT NULL AND "variance" = "counted_cash" - "expected_cash")
);

ALTER TABLE "sales" ADD CONSTRAINT "sales_amounts" CHECK (
  "subtotal" >= 0 AND "discount" >= 0 AND "discount" <= "subtotal" AND "tax" >= 0 AND "total" >= 0
  AND ("change" IS NULL OR "change" >= 0) AND ("cash_tendered" IS NULL OR "cash_tendered" >= 0)
);
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_amounts" CHECK (
  "quantity" > 0 AND "unit_price" >= 0 AND "discount" >= 0 AND "discount" <= "unit_price"::bigint * "quantity"
  AND "tax" >= 0 AND "net" >= 0 AND "total" = "net" + "tax" AND "cost_total" >= 0
);
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_kind_ref" CHECK (
  ("kind" = 'product' AND "product_id" IS NOT NULL AND "membership_id" IS NULL AND "pass_product_id" IS NULL)
  OR ("kind" = 'membership' AND "membership_id" IS NOT NULL AND "product_id" IS NULL AND "pass_product_id" IS NULL AND "quantity" = 1)
  OR ("kind" = 'day_pass' AND "pass_product_id" IS NOT NULL AND "product_id" IS NULL AND "membership_id" IS NULL)
);
CREATE UNIQUE INDEX "sale_lines_membership_once" ON "sale_lines" ("membership_id") WHERE "membership_id" IS NOT NULL;

ALTER TABLE "refunds" ADD CONSTRAINT "refunds_amounts" CHECK ("net" >= 0 AND "tax" >= 0 AND "total" = "net" + "tax" AND "cost_total" >= 0);
ALTER TABLE "refund_lines" ADD CONSTRAINT "refund_lines_amounts" CHECK ("quantity" > 0 AND "net" >= 0 AND "tax" >= 0 AND "total" = "net" + "tax" AND "cost_total" >= 0);
CREATE UNIQUE INDEX "refunds_one_void_per_sale" ON "refunds" ("sale_id") WHERE "kind" = 'void';

-- Money in is positive and belongs to a sale; money out is negative and belongs to a refund.
ALTER TABLE "payments" ADD CONSTRAINT "payments_direction" CHECK (
  ("sale_id" IS NOT NULL AND "refund_id" IS NULL AND "amount" > 0)
  OR ("refund_id" IS NOT NULL AND "sale_id" IS NULL AND "amount" < 0)
);
ALTER TABLE "payments" ADD CONSTRAINT "payments_cash_in_drawer" CHECK ("method" <> 'cash' OR "session_id" IS NOT NULL);

ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_amount" CHECK ("amount" > 0);
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_sign" CHECK (("reverses_id" IS NULL AND "amount" > 0) OR ("reverses_id" IS NOT NULL AND "amount" < 0));
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_drawer_cash" CHECK ("session_id" IS NULL OR "method" = 'cash');

CREATE TRIGGER sales_append_only BEFORE UPDATE OR DELETE ON "sales" FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER sales_no_truncate BEFORE TRUNCATE ON "sales" FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER sale_lines_append_only BEFORE UPDATE OR DELETE ON "sale_lines" FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER sale_lines_no_truncate BEFORE TRUNCATE ON "sale_lines" FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER refunds_append_only BEFORE UPDATE OR DELETE ON "refunds" FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER refunds_no_truncate BEFORE TRUNCATE ON "refunds" FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER refund_lines_append_only BEFORE UPDATE OR DELETE ON "refund_lines" FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER refund_lines_no_truncate BEFORE TRUNCATE ON "refund_lines" FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER payments_append_only BEFORE UPDATE OR DELETE ON "payments" FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER payments_no_truncate BEFORE TRUNCATE ON "payments" FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER cash_movements_append_only BEFORE UPDATE OR DELETE ON "cash_movements" FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER cash_movements_no_truncate BEFORE TRUNCATE ON "cash_movements" FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER expenses_append_only BEFORE UPDATE OR DELETE ON "expenses" FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER expenses_no_truncate BEFORE TRUNCATE ON "expenses" FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER business_days_append_only BEFORE UPDATE OR DELETE ON "business_days" FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER business_days_no_truncate BEFORE TRUNCATE ON "business_days" FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();

-- A drawer is closed exactly once and never deleted.
CREATE FUNCTION guard_cash_session() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'cash session % is closed', OLD.number;
  END IF;
  IF NEW.user_id <> OLD.user_id OR NEW.opening_float <> OLD.opening_float OR NEW.business_date <> OLD.business_date OR NEW.opened_at <> OLD.opened_at THEN
    RAISE EXCEPTION 'cash session opening details are fixed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER cash_sessions_guard BEFORE UPDATE OR DELETE ON "cash_sessions" FOR EACH ROW EXECUTE FUNCTION guard_cash_session();
CREATE TRIGGER cash_sessions_no_truncate BEFORE TRUNCATE ON "cash_sessions" FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();

-- Nothing posts into a closed business day.
CREATE FUNCTION reject_closed_day() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM business_days WHERE date = NEW.business_date) THEN
    RAISE EXCEPTION 'business day % is closed', NEW.business_date USING ERRCODE = 'P0001', HINT = 'day_closed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER sales_open_day BEFORE INSERT ON "sales" FOR EACH ROW EXECUTE FUNCTION reject_closed_day();
CREATE TRIGGER refunds_open_day BEFORE INSERT ON "refunds" FOR EACH ROW EXECUTE FUNCTION reject_closed_day();
CREATE TRIGGER payments_open_day BEFORE INSERT ON "payments" FOR EACH ROW EXECUTE FUNCTION reject_closed_day();
CREATE TRIGGER cash_movements_open_day BEFORE INSERT ON "cash_movements" FOR EACH ROW EXECUTE FUNCTION reject_closed_day();
CREATE TRIGGER expenses_open_day BEFORE INSERT ON "expenses" FOR EACH ROW EXECUTE FUNCTION reject_closed_day();
CREATE TRIGGER cash_sessions_open_day BEFORE INSERT ON "cash_sessions" FOR EACH ROW EXECUTE FUNCTION reject_closed_day();
