import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { getSession, requireAuth } from '@/lib/session';

/**
 * GET /api/employees
 * - Publicly returns minimal advisor dropdown info (employee_id, full_name, job_title, department)
 *   for the Sign Up form (`customers.assigned_employee_id`).
 * - If authenticated as an employee, also returns assigned customers.
 */
export async function GET(req: NextRequest) {
  const session = await getSession(req);

  const empRes = await query<{
    employee_id: number;
    user_id: number;
    full_name: string;
    email: string;
    job_title: string;
    department: string;
  }>(
    `SELECT e.employee_id, e.user_id, u.full_name, u.email, e.job_title, e.department
       FROM public.employees e
       JOIN public.users u ON u.user_id = e.user_id
      ORDER BY u.full_name ASC`
  );

  if (!session || session.role !== 'employee') {
    return NextResponse.json({
      employees: empRes.rows.map(({ employee_id, full_name, job_title, department }) => ({
        employee_id,
        full_name,
        job_title,
        department,
      })),
    });
  }

  // Authenticated employee view: include assigned customers
  const employeesWithClients = await Promise.all(
    empRes.rows.map(async (emp) => {
      const custRes = await query(
        `SELECT c.customer_id, c.user_id, u.full_name, u.email, c.company_name, c.phone
           FROM public.customers c
           JOIN public.users u ON u.user_id = c.user_id
          WHERE c.assigned_employee_id = $1
          ORDER BY c.company_name ASC`,
        [emp.employee_id]
      );
      return {
        ...emp,
        assigned_customers: custRes.rows,
      };
    })
  );

  return NextResponse.json({ employees: employeesWithClients });
}

/**
 * GET assigned customers for the currently signed-in employee via POST/PATCH or query,
 * plus allow an employee to assign a customer to themselves.
 */
export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req, ['employee']);
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const customerId = Number(body?.customer_id);
  const assignedEmployeeId =
    body?.assigned_employee_id === null ? null : Number(body?.assigned_employee_id);

  if (!Number.isInteger(customerId) || customerId <= 0) {
    return NextResponse.json({ error: 'Valid customer_id is required.' }, { status: 400 });
  }
  if (
    assignedEmployeeId !== null &&
    (!Number.isInteger(assignedEmployeeId) || assignedEmployeeId <= 0)
  ) {
    return NextResponse.json(
      { error: 'assigned_employee_id must be a positive integer or null.' },
      { status: 400 }
    );
  }

  const res = await query(
    `UPDATE public.customers
        SET assigned_employee_id = $1
      WHERE customer_id = $2
      RETURNING customer_id, user_id, company_name, phone, assigned_employee_id`,
    [assignedEmployeeId, customerId]
  );

  if (!res.rowCount) {
    return NextResponse.json({ error: 'Customer not found.' }, { status: 404 });
  }

  return NextResponse.json({ message: 'Customer assignment updated.', customer: res.rows[0] });
}
