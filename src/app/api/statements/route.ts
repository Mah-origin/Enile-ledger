import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { query, withTransaction } from '@/lib/db';
import { requireAuth } from '@/lib/session';

const lineSchema = z.object({
  section: z.enum(['sales_revenue', 'cost_of_sales', 'operating_expense', 'other_income']),
  description: z.string().trim().min(1, 'Line description is required').max(200),
  amount: z.coerce.number().min(0, 'Line amount must be non-negative'),
  category_id: z.coerce.number().int().positive().nullable().optional(),
});

const createStatementSchema = z.object({
  title: z.string().trim().min(1, 'Statement title is required').max(150),
  period_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  period_end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  tax_rate: z.coerce.number().min(0).max(100).default(22.5),
  currency_code: z.enum(['EGP', 'USD', 'EUR', 'SAR']).optional(),
  lines: z.array(lineSchema).min(1, 'At least one statement line is required'),
});

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if ('error' in auth) return auth.error;
  const { session } = auth;

  const statementsRes = await query(
    `SELECT statement_id, user_id, title, period_start, period_end,
            tax_rate::float8 AS tax_rate, currency_code, created_at
       FROM public.income_statements
      WHERE user_id = $1
      ORDER BY created_at DESC`,
    [session.userId]
  );

  const statements = await Promise.all(
    statementsRes.rows.map(async (st) => {
      const linesRes = await query(
        `SELECT line_id, statement_id, section, description, amount::float8 AS amount, category_id
           FROM public.statement_lines
          WHERE statement_id = $1
          ORDER BY line_id ASC`,
        [st.statement_id]
      );
      return { ...st, lines: linesRes.rows };
    })
  );

  return NextResponse.json({ statements });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if ('error' in auth) return auth.error;
  const { session } = auth;

  const body = await req.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = createStatementSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed.', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const input = parsed.data;
  if (input.period_end < input.period_start) {
    return NextResponse.json(
      { error: 'period_end must be on or after period_start.' },
      { status: 400 }
    );
  }

  const saved = await withTransaction(async (client) => {
    const stRes = await client.query(
      `INSERT INTO public.income_statements (user_id, title, period_start, period_end, tax_rate, currency_code)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING statement_id, user_id, title, period_start, period_end, tax_rate::float8 AS tax_rate, currency_code, created_at`,
      [
        session.userId,
        input.title,
        input.period_start,
        input.period_end,
        input.tax_rate,
        input.currency_code ?? session.currencyCode,
      ]
    );
    const statement = stRes.rows[0];

    const insertedLines = [];
    for (const line of input.lines) {
      const lRes = await client.query(
        `INSERT INTO public.statement_lines (statement_id, section, description, amount, category_id)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING line_id, statement_id, section, description, amount::float8 AS amount, category_id`,
        [statement.statement_id, line.section, line.description, line.amount, line.category_id ?? null]
      );
      insertedLines.push(lRes.rows[0]);
    }

    return { ...statement, lines: insertedLines };
  });

  return NextResponse.json(
    { message: 'Income statement saved.', statement: saved },
    { status: 201 }
  );
}
