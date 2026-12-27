import { NextResponse } from 'next/server';
import { currentUnit, otherUnitUrl } from '@/lib/domain/unit';

type RouteContext = { params: Promise<{ path: string[] }> };

const allowedMethods: Record<string, string[]> = {
  'configuracoes/publicas': ['GET'],
  disponibilidade: ['GET'],
  reservas: ['POST'],
  'minha-reserva': ['POST', 'PATCH', 'DELETE'],
};

async function forward(request: Request, context: RouteContext) {
  if (currentUnit !== 'Piçarras' || !otherUnitUrl) {
    return NextResponse.json({ error: 'Rota indisponível.' }, { status: 404 });
  }

  const { path } = await context.params;
  const resource = path.join('/');
  if (!allowedMethods[resource]?.includes(request.method)) {
    return NextResponse.json({ error: 'Operação não permitida.' }, { status: 405 });
  }

  const target = new URL(`/api/${resource}`, otherUnitUrl);
  target.search = new URL(request.url).search;
  const body = request.method === 'GET' ? undefined : await request.text();
  if (body && body.length > 40_000) {
    return NextResponse.json({ error: 'Solicitação muito grande.' }, { status: 413 });
  }

  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body,
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(20_000),
    });
    if (upstream.status >= 300 && upstream.status < 400) {
      return NextResponse.json({ error: 'A unidade Navegantes está temporariamente indisponível.' }, { status: 503 });
    }
    if (!upstream.headers.get('content-type')?.includes('application/json')) {
      return NextResponse.json({ error: 'Não foi possível consultar a unidade Navegantes.' }, { status: 502 });
    }
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  } catch {
    return NextResponse.json({ error: 'A unidade Navegantes está temporariamente indisponível. Tente novamente.' }, { status: 503 });
  }
}

export const GET = forward;
export const POST = forward;
export const PATCH = forward;
export const DELETE = forward;
