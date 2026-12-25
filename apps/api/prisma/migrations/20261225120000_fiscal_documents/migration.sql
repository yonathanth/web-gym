-- CreateEnum
CREATE TYPE "FiscalKind" AS ENUM ('invoice', 'credit_note', 'cancellation');

-- CreateEnum
CREATE TYPE "FiscalState" AS ENUM ('pending', 'sending', 'issued', 'failed', 'unconfirmed');

-- CreateTable
CREATE TABLE "fiscal_documents" (
    "id" UUID NOT NULL,
    "kind" "FiscalKind" NOT NULL,
    "state" "FiscalState" NOT NULL DEFAULT 'pending',
    "provider" TEXT NOT NULL,
    "test" BOOLEAN NOT NULL,
    "reference" TEXT NOT NULL,
    "sale_id" UUID NOT NULL,
    "refund_id" UUID,
    "payload" JSONB NOT NULL,
    "total" INTEGER NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_until" TIMESTAMP(3),
    "last_error" TEXT,
    "external_id" TEXT,
    "irn" TEXT,
    "rrn" TEXT,
    "qr" TEXT,
    "issued_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fiscal_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_documents_reference_key" ON "fiscal_documents"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_documents_refund_id_key" ON "fiscal_documents"("refund_id");

-- CreateIndex
CREATE INDEX "fiscal_documents_state_next_attempt_at_idx" ON "fiscal_documents"("state", "next_attempt_at");

-- CreateIndex
CREATE INDEX "fiscal_documents_sale_id_idx" ON "fiscal_documents"("sale_id");

-- AddForeignKey
ALTER TABLE "fiscal_documents" ADD CONSTRAINT "fiscal_documents_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_documents" ADD CONSTRAINT "fiscal_documents_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "fiscal_documents_one_invoice_per_sale" ON "fiscal_documents"("sale_id") WHERE "kind" = 'invoice';
ALTER TABLE "fiscal_documents" ADD CONSTRAINT "fiscal_documents_refund_link" CHECK (("kind" = 'invoice') = ("refund_id" IS NULL));
ALTER TABLE "fiscal_documents" ADD CONSTRAINT "fiscal_documents_issued_has_irn" CHECK ("state" <> 'issued' OR ("irn" IS NOT NULL AND "issued_at" IS NOT NULL));

-- What was sent is fixed, and an issued document never changes.
CREATE FUNCTION guard_fiscal_document() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.state = 'issued' THEN
    RAISE EXCEPTION 'fiscal document % cannot be changed', OLD.reference;
  END IF;
  IF (NEW.kind, NEW.provider, NEW.test, NEW.reference, NEW.sale_id, NEW.payload, NEW.total, NEW.created_at) IS DISTINCT FROM (OLD.kind, OLD.provider, OLD.test, OLD.reference, OLD.sale_id, OLD.payload, OLD.total, OLD.created_at)
     OR NEW.refund_id IS DISTINCT FROM OLD.refund_id THEN
    RAISE EXCEPTION 'fiscal document % content is fixed', OLD.reference;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER fiscal_documents_guard BEFORE UPDATE OR DELETE ON "fiscal_documents" FOR EACH ROW EXECUTE FUNCTION guard_fiscal_document();
CREATE TRIGGER fiscal_documents_no_truncate BEFORE TRUNCATE ON "fiscal_documents" FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();
