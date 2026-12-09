// Next.js 16 request proxy. Sign-in redirects arrive with accounts (Task 3.1);
// until then every page is public and the API remains the real boundary.
import { NextResponse } from 'next/server';

export function proxy() {
  return NextResponse.next();
}

export const config = { matcher: [] };
