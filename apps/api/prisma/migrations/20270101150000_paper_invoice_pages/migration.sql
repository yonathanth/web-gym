-- One page of the paper invoice book can cover several sales; SantimPay documents stay one to one.
DROP INDEX "fiscal_documents_manual_number";
CREATE UNIQUE INDEX "fiscal_documents_manual_number" ON "fiscal_documents"("kind", "external_id") WHERE "provider" = 'manual' AND "external_id" NOT LIKE 'FS-%';
