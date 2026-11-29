import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { query } from '@/lib/db';
import { verifyPassword } from '@/lib/password';
import { signSessionToken, setSessionCookie } from '@/lib/session';

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed.', details: parsed.error.flatten().fieldErrors },
        { status: 400 }
      );
    }

    const normalizedEmail = parsed.data.email.toLowerCase();

    const result = await query<{
      client_id: string;
      user_id: number;
      email: string;
      password_hash: string;
      role: 'customer' | 'employee';
      full_name: string;
      currency_code: string;
    }>(
      `SELECT c.client_id, c.user_id, c.email, c.password_hash, c.role,
              u.full_name, u.currency_code
         FROM public.clients c
         JOIN public.users u ON u.user_id = c.user_id
        WHERE lower(c.email) = $1
        LIMIT 1`,
      [normalizedEmail]
    );

    const account = result.rows[0];
    if (!account) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
    }

    const isMatch = await verifyPassword(parsed.data.password, account.password_hash);
    if (!isMatch) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
    }

    const token = await signSessionToken({
      userId: account.user_id,
      clientId: account.client_id,
      email: account.email,
      role: account.role,
      fullName: account.full_name,
      currencyCode: account.currency_code,
    });

    await setSessionCookie(token);

    // Strip password_hash before returning
    return NextResponse.json({
      message: 'Signed in successfully.',
      token,
      user: {
        user_id: account.user_id,
        full_name: account.full_name,
        email: account.email,
        role: account.role,
        currency_code: account.currency_code,
      },
    });
  } catch (err) {
    console.error('Login error:', err);
    return NextResponse.json({ error: 'Internal server error during login.' }, { status: 500 });
  }
}
