import { NextResponse } from 'next/server';

import { getOperationalSettings } from '@/lib/domain/operational-settings';
import { getAdminDatabase } from '@/lib/firebase/admin';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const serviceDate = url.searchParams.get('data') ?? '';
  const service = url.searchParams.get('servico') ?? '';
  const partySize = Number(url.searchParams.get('pessoas'));
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(serviceDate) ||
    !['almoco', 'rodizio'].includes(service) ||
    !Number.isInteger(partySize) ||
    partySize < 1 ||
    partySize > 500
  ) {
    return NextResponse.json({ error: 'Confira data, serviço e quantidade de pessoas.' }, { status: 400 });
  }

  const database = getAdminDatabase();
  if (!database) return NextResponse.json({ error: 'Sistema temporariamente indisponível.' }, { status: 503 });
  const key = `${serviceDate}_${service}`;
  try {
    const [settings, capacity, exception] = await Promise.all([
      getOperationalSettings(database),
      database.collection('serviceCapacity').doc(key).get(),
      database.collection('specialDates').doc(key).get(),
    ]);
    const specialLimit = Number(exception.data()?.capacityLimit);
    const limit = Number.isInteger(specialLimit) && specialLimit > 0
      ? specialLimit : settings.capacityPerService;
    const heldSeats = Math.max(0, Number(capacity.data()?.heldSeats ?? 0));
    return NextResponse.json(
      { available: heldSeats + partySize <= limit },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return NextResponse.json({ error: 'Não foi possível consultar as vagas. Tente novamente.' }, { status: 503 });
  }
}
