# Nile Ledger

Next.js application with PostgreSQL-backed API routes.

## Deploying to Vercel

Import this repository into Vercel and use the detected Next.js settings (`npm run build`, Node.js 20). The root page serves the accounting prototype stored at `public/prototype.html`; API routes and middleware remain part of the Next.js deployment.

Set these environment variables in **Project Settings → Environment Variables** before deploying the database-backed API:

- `DATABASE_URL`: connection string for a reachable PostgreSQL database. Apply the SQL files in `db/` to initialize the schema.
- `JWT_SECRET`: a private random string of at least 32 characters.

Do not use the example local database URL in production. Redeploy after changing environment variables.

## Local development

```sh
npm install
npm run dev
```

