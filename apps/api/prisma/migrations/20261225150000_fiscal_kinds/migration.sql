-- New enum values can't be used in the transaction that adds them, so they get their own migration.
ALTER TYPE "FiscalKind" ADD VALUE 'debit_note';
ALTER TYPE "FiscalKind" ADD VALUE 'receipt';
ALTER TYPE "FiscalKind" ADD VALUE 'withholding';
