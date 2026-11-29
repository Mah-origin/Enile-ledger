import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withTransaction } from '@/lib/db';
import { hashPassword } from '@/lib/password';
import { signSessionToken, setSessionCookie } from '@/lib/session';

const signupSchema = z
  .object({
    full_name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120),
    email: z.string().trim().email('Invalid email address').max(255),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
    currency_code: z.enum(['EGP', 'USD', 'EUR', 'SAR']).default('EGP'),
    role: z.enum(['customer', 'employee']).default('customer'),
    // Customer fields
    company_name: z.string().trim().min(1).max(150).optional(),
    phone: z.string().trim().max(40).optional(),
    assigned_employee_id: z.coerce.number().int().positive().nullable().optional(),
    // Employee fields
    job_title: z.string().trim().min(1).max(100).optional(),
    department: z.enum(['Tax', 'Audit', 'Advisory']).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.role === 'customer' && !data.company_name) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['company_name'],
        message: 'Company name is required for customer accounts.',
      });
    }
    if (data.role === 'employee') {
      if (!data.job_title) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['job_title'],
          message: 'Job title is required for employee accounts.',
        });
      }
      if (!data.department) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['department'],
          message: 'Department (Tax, Audit, or Advisory) is required for employee accounts.',
        });
      }
    }
  });

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed.', details: parsed.error.flatten().fieldErrors },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const normalizedEmail = input.email.toLowerCase();
    const passwordHash = await hashPassword(input.password);

    const created = await withTransaction(async (client) => {
      // Check case-insensitive email uniqueness in clients & users
      const existing = await client.query(
        'SELECT 1 FROM public.clients WHERE lower(email) = $1 LIMIT 1',
        [normalizedEmail]
      );
      if (existing.rowCount && existing.rowCount > 0) {
        throw new Error('EMAIL_EXISTS');
      }

      // 1. Insert into public.users
      const userRes = await client.query<{
        user_id: number;
        full_name: string;
        email: string;
        currency_code: string;
        role: 'customer' | 'employee';
      }>(
        `INSERT INTO public.users (full_name, email, currency_code, role)
         VALUES ($1, $2, $3, $4)
         RETURNING user_id, full_name, email, currency_code, role`,
        [input.full_name, normalizedEmail, input.currency_code, input.role]
      );
      const user = userRes.rows[0];

      // 2. Insert into public.clients (credentials table)
      const clientRes = await client.query<{ client_id: string }>(
        `INSERT INTO public.clients (user_id, email, password_hash, role)
         VALUES ($1, $2, $3, $4)
         RETURNING client_id`,
        [user.user_id, normalizedEmail, passwordHash, input.role]
      );
      const clientRow = clientRes.rows[0];

      // 3. Insert role-specific profile
      let profile: Record<string, unknown> = {};
      if (input.role === 'customer') {
        const custRes = await client.query(
          `INSERT INTO public.customers (user_id, company_name, phone, assigned_employee_id)
           VALUES ($1, $2, $3, $4)
           RETURNING customer_id, company_name, phone, assigned_employee_id`,
          [
            user.user_id,
            input.company_name,
            input.phone ?? null,
            input.assigned_employee_id ?? null,
          ]
        );
        profile = custRes.rows[0];
      } else {
        const empRes = await client.query(
          `INSERT INTO public.employees (user_id, job_title, department)
           VALUES ($1, $2, $3)
           RETURNING employee_id, job_title, department`,
          [user.user_id, input.job_title, input.department]
        );
        profile = empRes.rows[0];
      }

      return { user, clientId: clientRow.client_id, profile };
    });

    const token = await signSessionToken({
      userId: created.user.user_id,
      clientId: created.clientId,
      email: created.user.email,
      role: created.user.role,
      fullName: created.user.full_name,
      currencyCode: created.user.currency_code,
    });

    await setSessionCookie(token);

    // Never return password_hash
    return NextResponse.json(
      {
        message: 'Account created successfully.',
        token,
        user: {
          ...created.user,
          profile: created.profile,
        },
      },
      { status: 201 }
    );
  } catch (err: any) {
    if (err?.message === 'EMAIL_EXISTS' || err?.code === '23505') {
      return NextResponse.json(
        { error: 'An account with this email already exists.' },
        { status: 409 }
      );
    }
    if (err?.code === '23503') {
      return NextResponse.json(
        { error: 'Assigned employee ID does not exist.' },
        { status: 400 }
      );
    }
    console.error('Signup error:', err);
    return NextResponse.json({ error: 'Internal server error during signup.' }, { status: 500 });
  }
}
