import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { query, withTransaction } from '@/lib/db';
import { requireAuth } from '@/lib/session';

const budgetItemSchema = z.object({
  category_name: z.string().trim().min(1).optional(),
  category_id: z.coerce.number().int().positive().optional(),
  planned_amount: z.coerce.number().min(0, 'Planned amount cannot be negative'),
});

const createBudgetSchema = z.object({
  name: z.string().trim().min(1, 'Budget name is required').max(150),
  status: z.enum(['active', 'draft', 'closed']).default('active'),
  period_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  period_end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  items: z.array(budgetItemSchema).min(1, 'At least one budget category item is required'),
  target_user_id: z.coerce.number().int().positive().optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if ('error' in auth) return auth.error;
  const { session } = auth;

  const { searchParams } = new URL(req.url);
  const requestedUserId = searchParams.get('user_id');

  // Employees may inspect a specific customer's budget; customers only see their own
  const targetUserId =
    session.role === 'employee' && requestedUserId ? Number(requestedUserId) : session.userId;

  const budgetsRes = await query(
    `SELECT budget_id, user_id, name, status, period_start, period_end
       FROM public.budgets
      WHERE user_id = $1
      ORDER BY period_start DESC, budget_id DESC`,
    [targetUserId]
  );

  const budgets = await Promise.all(
    budgetsRes.rows.map(async (b) => {
      const itemsRes = await query(
        `SELECT bi.budget_item_id, bi.category_id, c.name AS category_name, bi.planned_amount::float8 AS planned_amount
           FROM public.budget_items bi
           JOIN public.categories c ON c.category_id = bi.category_id
          WHERE bi.budget_id = $1
          ORDER BY bi.budget_item_id ASC`,
        [b.budget_id]
      );
      return { ...b, items: itemsRes.rows };
    })
  );

  return NextResponse.json({ budgets });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if ('error' in auth) return auth.error;
  const { session } = auth;

  const body = await req.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = createBudgetSchema.safeParse(body);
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

  const ownerUserId =
    session.role === 'employee' && input.target_user_id ? input.target_user_id : session.userId;

  try {
    const saved = await withTransaction(async (client) => {
      const budgetRes = await client.query(
        `INSERT INTO public.budgets (user_id, name, status, period_start, period_end)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING budget_id, user_id, name, status, period_start, period_end`,
        [ownerUserId, input.name, input.status, input.period_start, input.period_end]
      );
      const budget = budgetRes.rows[0];

      const insertedItems = [];
      for (const item of input.items) {
        let catId = item.category_id;
        if (!catId && item.category_name) {
          const catRes = await client.query<{ category_id: number }>(
            `INSERT INTO public.categories (name)
             VALUES ($1)
             ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
             RETURNING category_id`,
            [item.category_name]
          );
          catId = catRes.rows[0].category_id;
        }
        if (!catId) {
          throw new Error('INVALID_CATEGORY');
        }

        const biRes = await client.query(
          `INSERT INTO public.budget_items (budget_id, category_id, planned_amount)
           VALUES ($1, $2, $3)
           ON CONFLICT (budget_id, category_id)
           DO UPDATE SET planned_amount = EXCLUDED.planned_amount
           RETURNING budget_item_id, budget_id, category_id, planned_amount::float8 AS planned_amount`,
          [budget.budget_id, catId, item.planned_amount]
        );
        insertedItems.push({
          ...biRes.rows[0],
          category_name: item.category_name ?? undefined,
        });
      }

      return { ...budget, items: insertedItems };
    });

    return NextResponse.json({ message: 'Budget saved.', budget: saved }, { status: 201 });
  } catch (err: any) {
    if (err?.message === 'INVALID_CATEGORY') {
      return NextResponse.json(
        { error: 'Each budget item requires a valid category_id or category_name.' },
        { status: 400 }
      );
    }
    console.error('Create budget error:', err);
    return NextResponse.json({ error: 'Failed to save budget.' }, { status: 500 });
  }
}
