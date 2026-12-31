-- AlterTable
ALTER TABLE "members" ADD COLUMN     "import_id" UUID;

-- AlterTable
ALTER TABLE "memberships" ADD COLUMN     "import_id" UUID;

-- CreateTable
CREATE TABLE "member_imports" (
    "id" UUID NOT NULL,
    "file_name" TEXT NOT NULL,
    "summary" JSONB NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undone_at" TIMESTAMP(3),

    CONSTRAINT "member_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "past_invoices" (
    "id" UUID NOT NULL,
    "import_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "membership_id" UUID,
    "number" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "service" TEXT NOT NULL,
    "amount" INTEGER,

    CONSTRAINT "past_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "past_invoices_date_idx" ON "past_invoices"("date");

-- CreateIndex
CREATE INDEX "past_invoices_number_idx" ON "past_invoices"("number");

-- CreateIndex
CREATE INDEX "past_invoices_import_id_idx" ON "past_invoices"("import_id");

-- CreateIndex
CREATE UNIQUE INDEX "past_invoices_member_id_number_key" ON "past_invoices"("member_id", "number");

-- AddForeignKey
ALTER TABLE "members" ADD CONSTRAINT "members_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "member_imports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "member_imports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_imports" ADD CONSTRAINT "member_imports_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "past_invoices" ADD CONSTRAINT "past_invoices_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "member_imports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "past_invoices" ADD CONSTRAINT "past_invoices_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "past_invoices" ADD CONSTRAINT "past_invoices_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "members_import_id_idx" ON "members"("import_id");
CREATE INDEX "memberships_import_id_idx" ON "memberships"("import_id");

-- Invoices issued by hand in SantimPay are recorded by their document number; the IRN is optional.
ALTER TABLE "fiscal_documents" DROP CONSTRAINT "fiscal_documents_issued_has_irn";
ALTER TABLE "fiscal_documents" ADD CONSTRAINT "fiscal_documents_issued_has_irn" CHECK (
  "state" <> 'issued' OR ("issued_at" IS NOT NULL AND ("irn" IS NOT NULL OR ("provider" = 'manual' AND "external_id" IS NOT NULL)))
);
CREATE UNIQUE INDEX "fiscal_documents_manual_number" ON "fiscal_documents"("kind", "external_id") WHERE "provider" = 'manual';

-- An issued document is fixed, except that a missing RRN may be filled in once and a hand-made link may be corrected.
CREATE OR REPLACE FUNCTION guard_fiscal_document() RETURNS trigger AS $$
DECLARE
  filled fiscal_documents;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'fiscal document % cannot be changed', OLD.reference;
  END IF;
  IF OLD.state = 'issued' AND OLD.provider <> 'manual' THEN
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
