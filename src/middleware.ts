import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getClientIp, isIpBlocked } from '@/lib/security';

function applySecurityHeaders(response: NextResponse): NextResponse {
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'SAMEORIGIN');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.headers.set('X-DNS-Prefetch-Control', 'off');
  return response;
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Block banned/locked IPs on API routes
  if (pathname.startsWith('/api/')) {
    const clientIp = getClientIp(request);
    if (isIpBlocked(clientIp)) {
      return applySecurityHeaders(
        NextResponse.json(
          { error: 'Access denied for this IP address.' },
          { status: 403 }
        )
      );
    }
    return applySecurityHeaders(NextResponse.next());
  }

  if (pathname.startsWith('/sample-documentation/')) {
    const secFetchDest = request.headers.get('sec-fetch-dest');
    const acceptHeader = request.headers.get('accept') || '';

    // If navigated directly via browser tab (document view), redirect to the secure in-app previewer
    if (secFetchDest === 'document' || acceptHeader.includes('text/html')) {
      const fileName = decodeURIComponent(
        pathname.replace('/sample-documentation/', '').replace(/\.pdf$/i, '')
      );
      const url = request.nextUrl.clone();
      url.pathname = '/services/detail-engineering';
      url.searchParams.set('view', fileName);
      return applySecurityHeaders(NextResponse.redirect(url));
    }

    // For in-app fetch requests by the canvas previewer, force inline display headers
    const response = NextResponse.next();
    response.headers.set('Content-Disposition', 'inline');
    return applySecurityHeaders(response);
  }

  return applySecurityHeaders(NextResponse.next());
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'],
};
