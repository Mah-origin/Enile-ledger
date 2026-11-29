import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireAuth } from '@/lib/session';

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if ('error' in auth) return auth.error;

  const { session } = auth;

  const userRes = await query(
    `SELECT user_id, full_name, email, currency_code, role
       FROM public.users
      WHERE user_id = $1`,
    [session.userId]
  );

  const user = userRes.rows[0];
  if (!user) {
    return NextResponse.json({ error: 'User profile not found.' }, { status: 404 });
  }

  let profile = null;
  if (user.role === 'customer') {
    const custRes = await query(
      `SELECT c.customer_id, c.company_name, c.phone, c.assigned_employee_id,
              eu.full_name AS assigned_employee_name, e.job_title AS assigned_employee_title
         FROM public.customers c
         LEFT JOIN public.employees e ON e.employee_id = c.assigned_employee_id
         LEFT JOIN public.users eu ON eu.user_id = e.user_id
        WHERE c.user_id = $1`,
      [user.user_id]
    );
    profile = custRes.rows[0] ?? null;
  } else if (user.role === 'employee') {
    const empRes = await query(
      `SELECT employee_id, job_title, department
         FROM public.employees
        WHERE user_id = $1`,
      [user.user_id]
    );
    profile = empRes.rows[0] ?? null;
  }

  return NextResponse.json({
    user: {
      ...user,
      profile,
    },
  });
}
