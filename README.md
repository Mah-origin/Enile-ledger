# Nile Ledger

Next.js application with PostgreSQL-backed API routes.

## Deploying to Netlify

Import this repository into Netlify and use the detected Next.js settings, or use the settings in `netlify.toml` (`npm run build`, Node.js 20). Netlify's Next.js runtime provides support for the app routes, API routes, and middleware.

Set these environment variables in **Site configuration → Environment variables** before deploying:

- `DATABASE_URL`: connection string for a reachable PostgreSQL database. Apply the SQL files in `db/` to initialize the schema.
- `JWT_SECRET`: a private random string of at least 32 characters.

Do not use the example local database URL in production. Redeploy after changing environment variables.

## Local development

```sh
npm install
npm run dev
```
