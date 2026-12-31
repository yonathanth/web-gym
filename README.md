# Web Gym

Sales and management system for a gym: point of sale for retail items, memberships and day passes, member check-in, inventory, cash drawers, expenses, day close, analytics and reports, with role-based access that admins configure. Built to pass the Ethiopian INSA web application security assessment.

## Documents

- [Installing on the gym server](docs/deployment-docker.md)
- [Installing without Docker](docs/deployment-windows.md)
- [Security document (INSA)](docs/security.md)
- [Staff guide](docs/user-guide.md)
- [Roadmap](ROADMAP.md)

## Stack

pnpm + turbo monorepo, TypeScript.

- `apps/api`: NestJS, Prisma, PostgreSQL.
- `apps/web`: Next.js, React, Tailwind.
- `packages/shared`: schemas, permissions, money and pricing helpers shared by both.

## Development

Requires Node 22, pnpm 10 and Docker.

```sh
cp .env.example .env    # set POSTGRES_PASSWORD (also in DATABASE_URL), DATA_ENCRYPTION_KEY, SEED_OWNER_*
pnpm install
pnpm db:up && pnpm db:deploy && pnpm db:seed
pnpm dev                # web on http://localhost:3000, API on :4000
```

Checks before merging:

```sh
pnpm typecheck && pnpm lint && pnpm test   # unit and API integration tests (real PostgreSQL)
pnpm e2e                                   # browser tests: production build, HTTPS, restricted DB user (uses installed Edge)
pnpm audit
```

Database tools:

- `pnpm db:backup`: encrypted backup.
- `pnpm db:restore <file> --verify`: restore into a new database and compare it with the live one.
- `pnpm db:roles`: create or refresh the least-privilege app user.
