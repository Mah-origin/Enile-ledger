import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { query } from '@/lib/db';
import { requireAuth } from '@/lib/session';

const createExpenseSchema = z
  .object({
    category_id: z.coerce.number().int().positive().optional(),
    category_name: z.string().trim().min(1).optional(),
    amount: z.coerce.number().positive('Expense amount must be greater than 0'),
    expense_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
    payment_method: z.string().trim().min(1, 'Payment method is required').max(60),
    description: z.string().trim().max(300).optional().default(''),
    target_user_id: z.coerce.number().int().positive().optional(),
  })
  .refine((data) => Boolean(data.category_id || data.category_name), {
    message: 'Provide either category_id or category_name.',
    path: ['category_id'],
  });

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if ('error' in auth) return auth.error;
  const { session } = auth;

  const { searchParams } = new URL(req.url);
  const requestedUserId = searchParams.get('user_id');
  const from = searchParams.get('from');
  const to = searchParams.get('to');

  const targetUserId =
    session.role === 'employee' && requestedUserId ? Number(requestedUserId) : session.userId;

  const params: any[] = [targetUserId];
  let where = 'WHERE e.user_id = $1';

  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
    params.push(from);
    where += ` AND e.expense_date >= $${params.length}`;
  }
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
    params.push(to);
    where += ` AND e.expense_date <= $${params.length}`;
  }

  const res = await query(
    `SELECT e.expense_id, e.user_id, e.category_id, c.name AS category_name,
            e.amount::float8 AS amount, e.expense_date, e.payment_method, e.description
       FROM public.expenses e
       JOIN public.categories c ON c.category_id = e.category_id
       ${where}
      ORDER BY e.expense_date DESC, e.expense_id DESC`,
    params
  );

  return NextResponse.json({ expenses: res.rows });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if ('error' in auth) return auth.error;
  const { session } = auth;

  const body = await req.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = createExpenseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed.', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const ownerUserId =
    session.role === 'employee' && input.target_user_id ? input.target_user_id : session.userId;

  let categoryId = input.category_id;
  if (!categoryId && input.category_name) {
    const catRes = await query<{ category_id: number }>(
      `INSERT INTO public.categories (name)
       VALUES ($1)
       ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
       RETURNING category_id`,
      [input.category_name]
    );
    categoryId = catRes.rows[0].category_id;
  }

  try {
    const res = await query(
      `WITH inserted AS (
         INSERT INTO public.expenses (user_id, category_id, amount, expense_date, payment_method, description)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING expense_id, user_id, category_id, amount::float8 AS amount, expense_date, payment_method, description
       )
       SELECT i.*, c.name AS category_name
         FROM inserted i
         JOIN public.categories c ON c.category_id = i.category_id`,
      [ownerUserId, categoryId, input.amount, input.expense_date, input.payment_method, input.description]
    );

    return NextResponse.json({ message: 'Expense logged.', expense: res.rows[0] }, { status: 201 });
  } catch (err: any) {
    if (err?.code === '23503') {
      return NextResponse.json({ error: 'Invalid category_id.' }, { status: 400 });
    }
    console.error('Create expense error:', err);
    return NextResponse.json({ error: 'Failed to log expense.' }, { status: 500 });
  }
}
