import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { NextRequest } from 'next/server';

export const COOKIE_NAME = 'nl_session';

export type UserRole = 'customer' | 'employee';

export interface SessionPayload {
  userId: number;
  clientId: string;
  email: string;
  role: UserRole;
  fullName: string;
  currencyCode: string;
}

function getSecretKey(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('JWT_SECRET must be set in environment variables and be at least 32 characters long');
  }
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(getSecretKey());
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (
      typeof payload.userId !== 'number' ||
      typeof payload.email !== 'string' ||
      (payload.role !== 'customer' && payload.role !== 'employee')
    ) {
      return null;
    }
    return {
      userId: payload.userId,
      clientId: String(payload.clientId ?? ''),
      email: payload.email,
      role: payload.role,
      fullName: String(payload.fullName ?? ''),
      currencyCode: String(payload.currencyCode ?? 'EGP'),
    };
  } catch {
    return null;
  }
}

export async function setSessionCookie(token: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 7, // 7 days
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

export async function getSession(req?: NextRequest): Promise<SessionPayload | null> {
  let token: string | undefined;
  if (req) {
    token = req.cookies.get(COOKIE_NAME)?.value;
    if (!token) {
      const authHeader = req.headers.get('authorization');
      if (authHeader?.startsWith('Bearer ')) {
        token = authHeader.slice(7);
      }
    }
  } else {
    const cookieStore = await cookies();
    token = cookieStore.get(COOKIE_NAME)?.value;
  }
  if (!token) return null;
  return verifySessionToken(token);
}

/**
 * Helper to enforce authentication and optional role checks inside API routes.
 */
export async function requireAuth(
  req: NextRequest,
  allowedRoles?: UserRole[]
): Promise<{ session: SessionPayload } | { error: Response }> {
  const session = await getSession(req);
  if (!session) {
    return {
      error: Response.json({ error: 'Unauthorized: valid session required.' }, { status: 401 }),
    };
  }
  if (allowedRoles && !allowedRoles.includes(session.role)) {
    return {
      error: Response.json(
        { error: `Forbidden: requires role ${allowedRoles.join(' or ')}.` },
        { status: 403 }
      ),
    };
  }
  return { session };
}
