#!/bin/sh
# Brings the database up to this version. Safe to run on every start.
set -e
cd /app/apps/api
npx prisma migrate deploy
node /app/scripts/db-roles.mjs
DATABASE_URL="$MIGRATION_DATABASE_URL" npx tsx prisma/seed.ts
