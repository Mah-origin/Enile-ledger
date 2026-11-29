import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { query } from '@/lib/db';
import { requireAuth } from '@/lib/session';

const createIncomeSchema = z.object({
  income_type: z.enum(['salary', 'freelance', 'rental', 'other']),
  source_name: z.string().trim().min(1, 'Source name is required').max(150),
  amount: z.coerce.number().min(0, 'Amount must be 0 or greater'),
  frequency: z.enum(['monthly', 'weekly', 'one-time']),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  end_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format')
    .nullable()
    .optional()
    .or(z.literal('')),
  target_user_id: z.coerce.number().int().positive().optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if ('error' in auth) return auth.error;
  const { session } = auth;

  const { searchParams } = new URL(req.url);
  const requestedUserId = searchParams.get('user_id');
  const targetUserId =
    session.role === 'employee' && requestedUserId ? Number(requestedUserId) : session.userId;

  const res = await query(
    `SELECT income_id, user_id, income_type, source_name, amount::float8 AS amount,
            frequency, start_date, end_date
       FROM public.incomes
      WHERE user_id = $1
      ORDER BY start_date DESC, income_id DESC`,
    [targetUserId]
  );

  return NextResponse.json({ incomes: res.rows });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if ('error' in auth) return auth.error;
  const { session } = auth;

  const body = await req.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = createIncomeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed.', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const endDate = input.end_date ? input.end_date : null;
  if (endDate && endDate < input.start_date) {
    return NextResponse.json(
      { error: 'end_date must be on or after start_date.' },
      { status: 400 }
    );
  }

  const ownerUserId =
    session.role === 'employee' && input.target_user_id ? input.target_user_id : session.userId;

  const res = await query(
    `INSERT INTO public.incomes (user_id, income_type, source_name, amount, frequency, start_date, end_date)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING income_id, user_id, income_type, source_name, amount::float8 AS amount, frequency, start_date, end_date`,
    [ownerUserId, input.income_type, input.source_name, input.amount, input.frequency, input.start_date, endDate]
  );

  return NextResponse.json({ message: 'Income saved.', income: res.rows[0] }, { status: 201 });
}
