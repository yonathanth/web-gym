-- CreateEnum
CREATE TYPE "PlanKind" AS ENUM ('single', 'group');

-- CreateEnum
CREATE TYPE "DurationUnit" AS ENUM ('day', 'week', 'month', 'year');

-- CreateEnum
CREATE TYPE "Area" AS ENUM ('gym', 'spa');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('female', 'male');

-- CreateEnum
CREATE TYPE "MembershipState" AS ENUM ('pending_payment', 'active', 'cancelled');

-- CreateEnum
CREATE TYPE "DayPassState" AS ENUM ('active', 'void');

-- CreateEnum
CREATE TYPE "CheckInMethod" AS ENUM ('search', 'card', 'pass');

-- CreateTable
CREATE TABLE "membership_plans" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "kind" "PlanKind" NOT NULL,
    "max_members" INTEGER NOT NULL DEFAULT 1,
    "duration_value" INTEGER NOT NULL,
    "duration_unit" "DurationUnit" NOT NULL,
    "price" INTEGER NOT NULL,
    "tax_rate_bp" INTEGER NOT NULL DEFAULT 1500,
    "price_includes_tax" BOOLEAN NOT NULL DEFAULT true,
    "access" "Area"[],
    "max_freeze_days" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "membership_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pass_products" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "area" "Area" NOT NULL,
    "price" INTEGER NOT NULL,
    "tax_rate_bp" INTEGER NOT NULL DEFAULT 1500,
    "price_includes_tax" BOOLEAN NOT NULL DEFAULT true,
    "validity_days" INTEGER NOT NULL DEFAULT 1,
    "entries" INTEGER NOT NULL DEFAULT 1,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pass_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "members" (
    "id" UUID NOT NULL,
    "member_number" SERIAL NOT NULL,
    "full_name" TEXT NOT NULL,
    "phone" TEXT,
    "gender" "Gender",
    "date_of_birth" DATE,
    "emergency_name" TEXT,
    "emergency_phone" TEXT,
    "notes" TEXT,
    "card_token" TEXT NOT NULL,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_by_id" UUID,

    CONSTRAINT "members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "memberships" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "plan_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "state" "MembershipState" NOT NULL DEFAULT 'pending_payment',
    "plan_name" TEXT NOT NULL,
    "kind" "PlanKind" NOT NULL,
    "max_members" INTEGER NOT NULL,
    "access" "Area"[],
    "price" INTEGER NOT NULL,
    "max_freeze_days" INTEGER NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "sale_id" UUID,
    "activated_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_by_id" UUID,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership_members" (
    "id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "added_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMP(3),

    CONSTRAINT "membership_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership_freezes" (
    "id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "ended_early_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_freezes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "day_passes" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "product_id" UUID NOT NULL,
    "product_name" TEXT NOT NULL,
    "area" "Area" NOT NULL,
    "holder_name" TEXT,
    "holder_phone" TEXT,
    "valid_from" DATE NOT NULL,
    "valid_until" DATE NOT NULL,
    "entries_allowed" INTEGER NOT NULL,
    "entries_used" INTEGER NOT NULL DEFAULT 0,
    "state" "DayPassState" NOT NULL DEFAULT 'active',
    "sale_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "day_passes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "check_ins" (
    "id" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "business_date" DATE NOT NULL,
    "area" "Area" NOT NULL,
    "allowed" BOOLEAN NOT NULL,
    "reason" TEXT,
    "method" "CheckInMethod" NOT NULL,
    "member_id" UUID,
    "membership_id" UUID,
    "day_pass_id" UUID,
    "note" TEXT,
    "actor_id" UUID,

    CONSTRAINT "check_ins_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "membership_plans_name_key" ON "membership_plans"("name");

-- CreateIndex
CREATE UNIQUE INDEX "pass_products_name_key" ON "pass_products"("name");

-- CreateIndex
CREATE UNIQUE INDEX "members_member_number_key" ON "members"("member_number");

-- CreateIndex
CREATE UNIQUE INDEX "members_card_token_key" ON "members"("card_token");

-- CreateIndex
CREATE INDEX "members_full_name_idx" ON "members"("full_name");

-- CreateIndex
CREATE INDEX "members_phone_idx" ON "members"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "memberships_number_key" ON "memberships"("number");

-- CreateIndex
CREATE INDEX "memberships_owner_id_idx" ON "memberships"("owner_id");

-- CreateIndex
CREATE INDEX "memberships_state_end_date_idx" ON "memberships"("state", "end_date");

-- CreateIndex
CREATE INDEX "membership_members_member_id_removed_at_idx" ON "membership_members"("member_id", "removed_at");

-- CreateIndex
CREATE INDEX "membership_members_membership_id_removed_at_idx" ON "membership_members"("membership_id", "removed_at");

-- CreateIndex
CREATE INDEX "membership_freezes_membership_id_idx" ON "membership_freezes"("membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "day_passes_code_key" ON "day_passes"("code");

-- CreateIndex
CREATE INDEX "day_passes_valid_until_idx" ON "day_passes"("valid_until");

-- CreateIndex
CREATE INDEX "check_ins_business_date_area_idx" ON "check_ins"("business_date", "area");

-- CreateIndex
CREATE INDEX "check_ins_member_id_at_idx" ON "check_ins"("member_id", "at");

-- CreateIndex
CREATE INDEX "check_ins_day_pass_id_idx" ON "check_ins"("day_pass_id");

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "membership_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_members" ADD CONSTRAINT "membership_members_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_members" ADD CONSTRAINT "membership_members_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_freezes" ADD CONSTRAINT "membership_freezes_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "day_passes" ADD CONSTRAINT "day_passes_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "pass_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "check_ins" ADD CONSTRAINT "check_ins_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "check_ins" ADD CONSTRAINT "check_ins_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "check_ins" ADD CONSTRAINT "check_ins_day_pass_id_fkey" FOREIGN KEY ("day_pass_id") REFERENCES "day_passes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "check_ins" ADD CONSTRAINT "check_ins_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "memberships" ADD CONSTRAINT "memberships_dates_ordered" CHECK ("end_date" >= "start_date");
ALTER TABLE "membership_freezes" ADD CONSTRAINT "membership_freezes_dates_ordered" CHECK ("end_date" >= "start_date");
ALTER TABLE "day_passes" ADD CONSTRAINT "day_passes_entries_within_limit" CHECK ("entries_used" >= 0 AND "entries_used" <= "entries_allowed");
ALTER TABLE "day_passes" ADD CONSTRAINT "day_passes_dates_ordered" CHECK ("valid_until" >= "valid_from");
CREATE UNIQUE INDEX "membership_members_one_active_seat" ON "membership_members" ("membership_id", "member_id") WHERE "removed_at" IS NULL;

CREATE TRIGGER check_ins_no_update_delete
  BEFORE UPDATE OR DELETE ON "check_ins"
  FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();

CREATE TRIGGER check_ins_no_truncate
  BEFORE TRUNCATE ON "check_ins"
  FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();
