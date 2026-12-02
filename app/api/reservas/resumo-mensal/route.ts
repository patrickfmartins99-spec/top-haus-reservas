import { NextResponse } from 'next/server';

import { requireStaff } from '@/lib/auth/staff-request';
import { getAdminDatabase } from '@/lib/firebase/admin';

const ACTIVE_STATUSES = new Set([
  'pending_approval',
  'confirmed',
  'presence_confirmed',
  'seated',
  'completed',
]);

export async function GET(request: Request) {
  const context = await requireStaff(request);
  if (!context)
    return NextResponse.json(
      { error: 'Acesso restrito à equipe.' },
      { status: 403 },
    );

  const database = getAdminDatabase();
  if (!database)
    return NextResponse.json(
      { error: 'Firebase não configurado.' },
      { status: 503 },
    );

  const month = new URL(request.url).searchParams.get('mes') ?? '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    return NextResponse.json({ error: 'Mês inválido.' }, { status: 400 });

  const [year, monthNumber] = month.split('-').map(Number);
  const nextMonth = new Date(Date.UTC(year, monthNumber, 1))
    .toISOString()
    .slice(0, 7);
  const counts = new Map<
    string,
    { date: string; reservations: number; pending: number; people: number }
  >();

  try {
    // One indexed month range, without customer data or a live listener.
    const snapshot = await database
      .collection('reservations')
      .where('serviceDate', '>=', `${month}-01`)
      .where('serviceDate', '<', `${nextMonth}-01`)
      .select('serviceDate', 'status', 'partySize', 'deletedAt')
      .get();

    for (const document of snapshot.docs) {
      const data = document.data();
      const status = String(data.status ?? 'confirmed');
      if (data.deletedAt || !ACTIVE_STATUSES.has(status))
        continue;
      const date = String(data.serviceDate ?? '');
      if (!date.startsWith(`${month}-`)) continue;
      const day = counts.get(date) ?? {
        date,
        reservations: 0,
        pending: 0,
        people: 0,
      };
      day.reservations += 1;
      day.people += Number(data.partySize ?? 0);
      if (status === 'pending_approval') day.pending += 1;
      counts.set(date, day);
    }

    return NextResponse.json(
      { month, days: [...counts.values()] },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch {
    return NextResponse.json(
      { error: 'Não foi possível carregar o calendário. Tente novamente.' },
      { status: 503 },
    );
  }
}
