import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  const configuredSurface = process.env.APP_SURFACE;
  const hostname = (request.headers.get('host') ?? request.nextUrl.hostname)
    .split(':')[0]
    .toLowerCase();
  const surface = configuredSurface === 'cliente' || configuredSurface === 'colaborador'
    ? configuredSurface
    : hostname.startsWith('cliente.') || hostname.startsWith('cliente-')
      ? 'cliente'
      : hostname === 'reservastophaus.netlify.app' || hostname.endsWith('--reservastophaus.netlify.app')
        ? 'colaborador'
        : undefined;
  const { pathname } = request.nextUrl;

  if (surface === 'colaborador') {
    if (pathname === '/') {
      return NextResponse.rewrite(new URL('/entrar', request.url));
    }
    if (pathname.startsWith('/minha-reserva')) {
      return NextResponse.redirect(new URL('/', request.url));
    }
  }

  if (surface === 'cliente' && (pathname.startsWith('/entrar') || pathname.startsWith('/painel'))) {
    return NextResponse.redirect(new URL('/', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/', '/cliente/:path*', '/minha-reserva/:path*', '/entrar/:path*', '/painel/:path*', '/avaliar', '/api/:path*'],
};
