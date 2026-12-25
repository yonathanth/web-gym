-- CreateEnum
CREATE TYPE "PromotionKind" AS ENUM ('percent', 'amount');

-- CreateEnum
CREATE TYPE "PromotionScope" AS ENUM ('all', 'product', 'membership', 'day_pass');


-- AlterTable
ALTER TABLE "fiscal_documents" ADD COLUMN     "debit_note_id" UUID,
ADD COLUMN     "needs_rrn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "receipt_id" UUID,
ADD COLUMN     "withholding_id" UUID;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "debit_note_id" UUID,
ADD COLUMN     "receipt_id" UUID;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "excise_rate_bp" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "hs_code" TEXT;

-- AlterTable
ALTER TABLE "refunds" ADD COLUMN     "withheld" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "sale_lines" ADD COLUMN     "excise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "excise_rate_bp" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "hs_code" TEXT;

-- AlterTable
ALTER TABLE "sales" ADD COLUMN     "company_id" UUID,
ADD COLUMN     "credit" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "due_date" DATE,
ADD COLUMN     "promotion_discount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "promotion_id" UUID;

-- CreateTable
CREATE TABLE "companies" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "tin" TEXT NOT NULL,
    "vat_number" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "region" TEXT,
    "city" TEXT,
    "address" TEXT,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotions" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "kind" "PromotionKind" NOT NULL,
    "value" INTEGER NOT NULL,
    "scope" "PromotionScope" NOT NULL DEFAULT 'all',
    "min_spend" INTEGER NOT NULL DEFAULT 0,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "usage_limit" INTEGER,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "promotions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "debit_notes" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "client_ref" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "business_date" DATE NOT NULL,
    "session_id" UUID,
    "reason" TEXT NOT NULL,
    "net" INTEGER NOT NULL,
    "tax" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "debit_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "debit_note_lines" (
    "id" UUID NOT NULL,
    "debit_note_id" UUID NOT NULL,
    "sale_line_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_amount" INTEGER NOT NULL,
    "net" INTEGER NOT NULL,
    "tax" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,

    CONSTRAINT "debit_note_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_receipts" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "client_ref" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "business_date" DATE NOT NULL,
    "session_id" UUID,
    "total" INTEGER NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "withholdings" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "sale_id" UUID NOT NULL,
    "business_date" DATE NOT NULL,
    "rate_bp" INTEGER NOT NULL,
    "base" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "withholdings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "companies_tin_key" ON "companies"("tin");

-- CreateIndex
CREATE INDEX "companies_name_idx" ON "companies"("name");

-- CreateIndex
CREATE UNIQUE INDEX "promotions_code_key" ON "promotions"("code");

-- CreateIndex
CREATE UNIQUE INDEX "debit_notes_number_key" ON "debit_notes"("number");

-- CreateIndex
CREATE UNIQUE INDEX "debit_notes_client_ref_key" ON "debit_notes"("client_ref");

-- CreateIndex
CREATE INDEX "debit_notes_sale_id_idx" ON "debit_notes"("sale_id");

-- CreateIndex
CREATE INDEX "debit_notes_business_date_idx" ON "debit_notes"("business_date");

-- CreateIndex
CREATE INDEX "debit_note_lines_debit_note_id_idx" ON "debit_note_lines"("debit_note_id");

-- CreateIndex
CREATE INDEX "debit_note_lines_sale_line_id_idx" ON "debit_note_lines"("sale_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_receipts_number_key" ON "sale_receipts"("number");

-- CreateIndex
CREATE UNIQUE INDEX "sale_receipts_client_ref_key" ON "sale_receipts"("client_ref");

-- CreateIndex
CREATE INDEX "sale_receipts_sale_id_idx" ON "sale_receipts"("sale_id");

-- CreateIndex
CREATE INDEX "sale_receipts_business_date_idx" ON "sale_receipts"("business_date");

-- CreateIndex
CREATE UNIQUE INDEX "withholdings_number_key" ON "withholdings"("number");

-- CreateIndex
CREATE UNIQUE INDEX "withholdings_sale_id_key" ON "withholdings"("sale_id");

-- CreateIndex
CREATE INDEX "withholdings_business_date_idx" ON "withholdings"("business_date");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_documents_debit_note_id_key" ON "fiscal_documents"("debit_note_id");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_documents_receipt_id_key" ON "fiscal_documents"("receipt_id");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_documents_withholding_id_key" ON "fiscal_documents"("withholding_id");

-- CreateIndex
CREATE INDEX "sales_company_id_idx" ON "sales"("company_id");

-- CreateIndex
CREATE INDEX "sales_promotion_id_idx" ON "sales"("promotion_id");

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_promotion_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debit_notes" ADD CONSTRAINT "debit_notes_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debit_notes" ADD CONSTRAINT "debit_notes_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "cash_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debit_notes" ADD CONSTRAINT "debit_notes_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debit_note_lines" ADD CONSTRAINT "debit_note_lines_debit_note_id_fkey" FOREIGN KEY ("debit_note_id") REFERENCES "debit_notes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debit_note_lines" ADD CONSTRAINT "debit_note_lines_sale_line_id_fkey" FOREIGN KEY ("sale_line_id") REFERENCES "sale_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_receipts" ADD CONSTRAINT "sale_receipts_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_receipts" ADD CONSTRAINT "sale_receipts_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "cash_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_receipts" ADD CONSTRAINT "sale_receipts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "withholdings" ADD CONSTRAINT "withholdings_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "withholdings" ADD CONSTRAINT "withholdings_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_documents" ADD CONSTRAINT "fiscal_documents_debit_note_id_fkey" FOREIGN KEY ("debit_note_id") REFERENCES "debit_notes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_documents" ADD CONSTRAINT "fiscal_documents_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "sale_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_documents" ADD CONSTRAINT "fiscal_documents_withholding_id_fkey" FOREIGN KEY ("withholding_id") REFERENCES "withholdings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "sale_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_debit_note_id_fkey" FOREIGN KEY ("debit_note_id") REFERENCES "debit_notes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sales" ADD CONSTRAINT "sales_credit_terms" CHECK (
  ("credit" AND "due_date" IS NOT NULL AND ("member_id" IS NOT NULL OR "company_id" IS NOT NULL)) OR (NOT "credit" AND "due_date" IS NULL)
);
ALTER TABLE "sales" ADD CONSTRAINT "sales_promotion" CHECK ("promotion_discount" >= 0 AND "promotion_discount" <= "discount" AND ("promotion_id" IS NOT NULL OR "promotion_discount" = 0));
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_excise" CHECK ("excise" >= 0 AND "excise" <= "net" AND "excise_rate_bp" >= 0);
ALTER TABLE "products" ADD CONSTRAINT "products_excise" CHECK ("excise_rate_bp" >= 0);
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_withheld" CHECK ("withheld" >= 0 AND "withheld" <= "total");
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_values" CHECK ("value" > 0 AND ("kind" <> 'percent' OR "value" <= 10000) AND "min_spend" >= 0 AND "ends_on" >= "starts_on" AND ("usage_limit" IS NULL OR "usage_limit" > 0));
ALTER TABLE "debit_notes" ADD CONSTRAINT "debit_notes_amounts" CHECK ("net" >= 0 AND "tax" >= 0 AND "total" > 0 AND "total" = "net" + "tax");
ALTER TABLE "debit_note_lines" ADD CONSTRAINT "debit_note_lines_amounts" CHECK ("quantity" > 0 AND "unit_amount" > 0 AND "net" >= 0 AND "tax" >= 0 AND "total" = "net" + "tax");
ALTER TABLE "sale_receipts" ADD CONSTRAINT "sale_receipts_amount" CHECK ("total" > 0);
ALTER TABLE "withholdings" ADD CONSTRAINT "withholdings_amount" CHECK ("amount" > 0 AND "base" >= "amount" AND "rate_bp" > 0);
ALTER TABLE "payments" ADD CONSTRAINT "payments_source" CHECK (("receipt_id" IS NULL OR "debit_note_id" IS NULL) AND ("refund_id" IS NULL OR ("receipt_id" IS NULL AND "debit_note_id" IS NULL)));
CREATE INDEX "payments_receipt_id_idx" ON "payments"("receipt_id");
CREATE INDEX "payments_debit_note_id_idx" ON "payments"("debit_note_id");

CREATE TRIGGER debit_notes_append_only BEFORE UPDATE OR DELETE ON "debit_notes" FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER debit_notes_no_truncate BEFORE TRUNCATE ON "debit_notes" FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER debit_notes_open_day BEFORE INSERT ON "debit_notes" FOR EACH ROW EXECUTE FUNCTION reject_closed_day();
CREATE TRIGGER debit_note_lines_append_only BEFORE UPDATE OR DELETE ON "debit_note_lines" FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER debit_note_lines_no_truncate BEFORE TRUNCATE ON "debit_note_lines" FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER sale_receipts_append_only BEFORE UPDATE OR DELETE ON "sale_receipts" FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER sale_receipts_no_truncate BEFORE TRUNCATE ON "sale_receipts" FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER sale_receipts_open_day BEFORE INSERT ON "sale_receipts" FOR EACH ROW EXECUTE FUNCTION reject_closed_day();
CREATE TRIGGER withholdings_append_only BEFORE UPDATE OR DELETE ON "withholdings" FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER withholdings_no_truncate BEFORE TRUNCATE ON "withholdings" FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER withholdings_open_day BEFORE INSERT ON "withholdings" FOR EACH ROW EXECUTE FUNCTION reject_closed_day();

ALTER TABLE "fiscal_documents" DROP CONSTRAINT "fiscal_documents_refund_link";
ALTER TABLE "fiscal_documents" ADD CONSTRAINT "fiscal_documents_source" CHECK (
  num_nonnulls("refund_id", "debit_note_id", "receipt_id", "withholding_id") = CASE WHEN "kind" = 'invoice' THEN 0 ELSE 1 END
  AND ("kind" NOT IN ('credit_note', 'cancellation') OR "refund_id" IS NOT NULL)
  AND ("kind" <> 'debit_note' OR "debit_note_id" IS NOT NULL)
  AND ("kind" <> 'receipt' OR "receipt_id" IS NOT NULL)
  AND ("kind" <> 'withholding' OR "withholding_id" IS NOT NULL)
);

-- An issued document is fixed, except that a missing RRN may be filled in once.
CREATE OR REPLACE FUNCTION guard_fiscal_document() RETURNS trigger AS $$
DECLARE
  filled fiscal_documents;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'fiscal document % cannot be changed', OLD.reference;
  END IF;
  IF OLD.state = 'issued' THEN
    filled := OLD;
    filled.next_attempt_at := NEW.next_attempt_at;
    filled.updated_at := NEW.updated_at;
    IF OLD.rrn IS NULL AND OLD.needs_rrn THEN
      filled.rrn := NEW.rrn;
    END IF;
    IF NEW IS DISTINCT FROM filled THEN
      RAISE EXCEPTION 'fiscal document % cannot be changed', OLD.reference;
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.kind, NEW.provider, NEW.test, NEW.reference, NEW.sale_id, NEW.payload, NEW.total, NEW.created_at, NEW.needs_rrn)
       IS DISTINCT FROM (OLD.kind, OLD.provider, OLD.test, OLD.reference, OLD.sale_id, OLD.payload, OLD.total, OLD.created_at, OLD.needs_rrn)
     OR (NEW.refund_id, NEW.debit_note_id, NEW.receipt_id, NEW.withholding_id) IS DISTINCT FROM (OLD.refund_id, OLD.debit_note_id, OLD.receipt_id, OLD.withholding_id) THEN
    RAISE EXCEPTION 'fiscal document % content is fixed', OLD.reference;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

INSERT INTO role_permissions (role_id, permission)
SELECT rp.role_id, p.permission
FROM role_permissions rp CROSS JOIN (VALUES ('sales.credit'), ('sales.debit')) AS p(permission)
WHERE rp.permission = 'sales.refund'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission)
SELECT id, 'sales.credit' FROM roles WHERE name = 'Accountant' AND is_system
ON CONFLICT DO NOTHING;
