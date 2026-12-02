# Nile Ledger

Next.js application with PostgreSQL-backed API routes.

## Deploying to Vercel

Import this repository into Vercel and use the detected Next.js settings (`npm run build`, Node.js 20). The root page serves the accounting prototype stored at `public/prototype.html`; its sign-in, sign-up, budget, income, expense, and income statement actions call the Next.js API routes.

Set these environment variables in **Project Settings → Environment Variables** before deploying the database-backed API:

- `DATABASE_URL`: connection string for a reachable PostgreSQL database. Apply the SQL files in `db/` to initialize the schema.
- `JWT_SECRET`: a private random string of at least 32 characters.

Run `db/schema.sql` against the PostgreSQL database before using signup, login, budgets, income, expenses, or statements. The credentials table stores bcrypt password hashes, not plaintext passwords. Set `DATABASE_URL` on the `enile-ledger` Vercel project to a reachable PostgreSQL connection string. `JWT_SECRET` is configured there for session signing. The project still needs a real production `DATABASE_URL` before database requests can work. Do not use the example local database URL in production. Redeploy after changing environment variables.

## Local development

```sh
npm install
npm run dev
```

