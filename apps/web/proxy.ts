// Next.js 16 request proxy: sends guests who open a signed-in page to /login.
// It only looks for the cookie; the API checks the session and is the real boundary.
import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  if (request.cookies.has('dg_session')) return NextResponse.next();
  const login = new URL('/login', request.url);
  login.searchParams.set('next', request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(login);
}

// Guests may use the home page, token pages and the glossary.
export const config = {
  matcher: [
    '/settings/:path*',
    '/watchlist/:path*',
    '/alerts/:path*',
    '/positions/:path*',
    '/onboarding/:path*',
    '/admin/:path*',
  ],
};
