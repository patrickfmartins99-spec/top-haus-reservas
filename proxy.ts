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

  if (
    process.env.NEXT_PUBLIC_TOP_HAUS_UNIT === 'navegantes' &&
    pathname !== '/entrar/manifest.webmanifest'
  ) {
    if (pathname === '/api/status') return NextResponse.next();
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: 'O sistema de reservas de Navegantes está em manutenção.' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      );
    }
    const staffPage = pathname === '/entrar' || pathname.startsWith('/entrar/') ||
      pathname === '/painel' || pathname.startsWith('/painel/');
    return NextResponse.rewrite(
      new URL(staffPage ? '/manutencao/equipe' : '/manutencao', request.url),
    );
  }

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
