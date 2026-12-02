import { NextRequest, NextResponse } from 'next/server';
import { COOKIE_NAME, verifySessionToken } from './src/lib/session';

const PUBLIC_PAGES = ['/', '/signup', '/contact', '/prototype.html'];
const PUBLIC_API_PREFIXES = ['/api/auth/login', '/api/auth/signup', '/api/employees'];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Allow Next.js internals and static assets
  if (pathname.startsWith('/_next') || pathname === '/favicon.ico') {
    return NextResponse.next();
  }

  // Allow public auth endpoints and employee directory for signup dropdown
  if (PUBLIC_API_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return NextResponse.next();
  }

  // Allow public pages
  if (PUBLIC_PAGES.includes(pathname)) {
    return NextResponse.next();
  }

  // Extract token from HTTP-only cookie or Authorization Bearer header
  let token = req.cookies.get(COOKIE_NAME)?.value;
  if (!token) {
    const authHeader = req.headers.get('authorization');
    if (authHeader?.startsWith('Bearer ')) {
      token = authHeader.slice(7);
    }
  }

  const session = token ? await verifySessionToken(token) : null;

  if (!session) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: 'Unauthorized: please sign in to access this resource.' },
        { status: 401 }
      );
    }
    const loginUrl = new URL('/', req.url);
    loginUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Example role-based route protection: /api/users list is restricted to employees
  if (pathname === '/api/users' && req.method === 'GET' && session.role !== 'employee') {
    return NextResponse.json(
      { error: 'Forbidden: employee role required to list all users.' },
      { status: 403 }
    );
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};

