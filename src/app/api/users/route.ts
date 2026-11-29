import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { query } from '@/lib/db';
import { requireAuth } from '@/lib/session';

const updateUserSchema = z.object({
  full_name: z.string().trim().min(2).max(120).optional(),
  currency_code: z.enum(['EGP', 'USD', 'EUR', 'SAR']).optional(),
  company_name: z.string().trim().min(1).max(150).optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  job_title: z.string().trim().min(1).max(100).optional(),
  department: z.enum(['Tax', 'Audit', 'Advisory']).optional(),
});

/**
 * GET /api/users
 * Employee-only endpoint: lists all users (never returning password_hash).
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ['employee']);
  if ('error' in auth) return auth.error;

  const res = await query(
    `SELECT u.user_id, u.full_name, u.email, u.currency_code, u.role,
            c.customer_id, c.company_name, c.phone, c.assigned_employee_id,
            e.employee_id, e.job_title, e.department
       FROM public.users u
       LEFT JOIN public.customers c ON c.user_id = u.user_id
       LEFT JOIN public.employees e ON e.user_id = u.user_id
      ORDER BY u.user_id ASC`
  );

  return NextResponse.json({ users: res.rows });
}

/**
 * PATCH /api/users
 * Updates the currently logged-in user's profile (and role-specific details).
 */
export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req);
  if ('error' in auth) return auth.error;
  const { session } = auth;

  const body = await req.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed.', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const input = parsed.data;

  if (input.full_name || input.currency_code) {
    await query(
      `UPDATE public.users
          SET full_name = COALESCE($1, full_name),
              currency_code = COALESCE($2, currency_code)
        WHERE user_id = $3`,
      [input.full_name ?? null, input.currency_code ?? null, session.userId]
    );
  }

  if (session.role === 'customer' && (input.company_name || input.phone !== undefined)) {
    await query(
      `UPDATE public.customers
          SET company_name = COALESCE($1, company_name),
              phone = COALESCE($2, phone)
        WHERE user_id = $3`,
      [input.company_name ?? null, input.phone ?? null, session.userId]
    );
  }

  if (session.role === 'employee' && (input.job_title || input.department)) {
    await query(
      `UPDATE public.employees
          SET job_title = COALESCE($1, job_title),
              department = COALESCE($2, department)
        WHERE user_id = $3`,
      [input.job_title ?? null, input.department ?? null, session.userId]
    );
  }

  const updated = await query(
    `SELECT user_id, full_name, email, currency_code, role
       FROM public.users
      WHERE user_id = $1`,
    [session.userId]
  );

  return NextResponse.json({ message: 'Profile updated.', user: updated.rows[0] });
}
