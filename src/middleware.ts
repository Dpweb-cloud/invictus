import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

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
      return NextResponse.redirect(url);
    }

    // For in-app fetch requests by the canvas previewer, force inline display headers
    const response = NextResponse.next();
    response.headers.set('Content-Disposition', 'inline');
    response.headers.set('X-Content-Type-Options', 'nosniff');
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/sample-documentation/:path*'],
};
