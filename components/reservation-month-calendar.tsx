'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { ChevronLeft, ChevronRight, LoaderCircle, RotateCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { fetchWithTimeout } from '@/lib/client/fetch-with-timeout';
import { subscribeStaffEvents } from '@/lib/client/staff-events';
import { brazilDate } from '@/lib/offline/staff-cache';

type DaySummary = {
  date: string;
  reservations: number;
  pending: number;
  people: number;
};

const weekdays = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

function shiftMonth(month: string, offset: number) {
  const [year, monthNumber] = month.split('-').map(Number);
  const shifted = new Date(year, monthNumber - 1 + offset, 1);
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, '0')}`;
}

export function ReservationMonthCalendar({
  user,
  month,
  onMonthChange,
  selectedDate,
  onSelectDate,
  revision,
}: {
  user: User | null;
  month: string;
  onMonthChange: (month: string) => void;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  revision: number;
}) {
  const [days, setDays] = useState<DaySummary[]>([]);
  const [hasData, setHasData] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const cache = useRef(new Map<string, DaySummary[]>());

  useEffect(() => {
    cache.current.clear();
  }, [revision, user?.uid]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const cached = cache.current.get(month);
    if (cached) {
      setDays(cached);
      setHasData(true);
      setError('');
      setLoading(false);
      setStale(false);
      return;
    }
    const load = async () => {
      setDays([]);
      setHasData(false);
      setLoading(true);
      setError('');
      try {
        const response = await fetchWithTimeout(
          `/api/reservas/resumo-mensal?mes=${month}`,
          { headers: { Authorization: `Bearer ${await user.getIdToken()}` } },
        );
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.error ?? 'Não foi possível abrir o calendário.');
        if (!active) return;
        cache.current.set(month, data.days);
        setDays(data.days);
        setHasData(true);
        setStale(false);
      } catch (caught) {
        if (!active) return;
        setDays(cached ?? []);
        setHasData(Boolean(cached));
        setError(
          caught instanceof Error
            ? caught.message
            : 'Não foi possível abrir o calendário.',
        );
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [user, month, revision, refresh]);

  useEffect(() => {
    return subscribeStaffEvents((event) => {
      if (event.entityType === 'reservation' && event.serviceDate?.startsWith(month)) {
        cache.current.delete(month);
        setStale(true);
      }
    });
  }, [month]);

  const byDate = useMemo(
    () => new Map(days.map((day) => [day.date, day])),
    [days],
  );
  const [year, monthNumber] = month.split('-').map(Number);
  const dayCount = new Date(year, monthNumber, 0).getDate();
  const firstWeekday = (new Date(year, monthNumber - 1, 1).getDay() + 6) % 7;
  const cells = Array.from({ length: firstWeekday + dayCount }, (_, index) => {
    const day = index - firstWeekday + 1;
    return day > 0 ? `${month}-${String(day).padStart(2, '0')}` : '';
  });
  const label = new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    year: 'numeric',
  }).format(new Date(year, monthNumber - 1, 1));
  const totalReservations = days.reduce((sum, day) => sum + day.reservations, 0);
  const totalSeats = days.reduce((sum, day) => sum + day.people, 0);
  const pending = days.reduce((sum, day) => sum + day.pending, 0);
  const today = brazilDate();

  return (
    <Card className="border border-black/10 bg-white shadow-[0_12px_36px_rgba(0,0,0,0.08)]">
      <CardHeader className="gap-3 border-b border-black/10 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="text-xl font-bold">Calendário de reservas</CardTitle>
          <p className="mt-1 text-sm text-black/70">
            Veja os lugares reservados em cada dia e abra a lista de reservas e aprovações.
          </p>
        </div>
        <div className="flex items-center justify-between gap-2 sm:justify-end">
          <Button variant="outline" size="sm" aria-label="Mês anterior" onClick={() => onMonthChange(shiftMonth(month, -1))}>
            <ChevronLeft />
          </Button>
          <span className="min-w-36 text-center text-sm font-bold capitalize" aria-live="polite">{label}</span>
          <Button variant="outline" size="sm" aria-label="Próximo mês" onClick={() => onMonthChange(shiftMonth(month, 1))}>
            <ChevronRight />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-semibold">
          <span>{hasData ? `${totalSeats} ${totalSeats === 1 ? 'lugar reservado' : 'lugares reservados'} no mês` : 'Totais do mês indisponíveis'}</span>
          {hasData && <span className="text-black/65">{totalReservations} {totalReservations === 1 ? 'reserva' : 'reservas'}</span>}
          {hasData && pending > 0 && <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-950">{pending} aguardando aprovação</span>}
          <Button variant="ghost" size="sm" className="ml-auto" disabled={loading || !user} onClick={() => { cache.current.delete(month); setRefresh((current) => current + 1); }}>
            {loading ? <LoaderCircle className="animate-spin" /> : <RotateCw />}
            Atualizar calendário
          </Button>
        </div>
        {stale && <p className="text-sm font-medium text-amber-900">Há alterações recentes. Atualize o calendário para conferir os totais.</p>}
        {loading && <p className="text-sm text-black/70">Carregando os totais deste mês...</p>}
        {error && <p role="alert" className="text-sm font-medium text-red-800">{error}</p>}
        <div className="grid grid-cols-7 gap-1 sm:gap-2" aria-label={`Lugares reservados em ${label}`}>
          {weekdays.map((weekday) => <div key={weekday} className="pb-1 text-center text-xs font-bold text-black/65">{weekday}</div>)}
          {cells.map((date, index) => {
            if (!date) return <div key={`empty-${index}`} aria-hidden="true" />;
            const summary = byDate.get(date);
            const count = summary?.reservations ?? 0;
            const seats = summary?.people ?? 0;
            const approvals = summary?.pending ?? 0;
            return (
              <button
                key={date}
                type="button"
                disabled={!user}
                onClick={() => onSelectDate(date)}
                aria-current={date === today ? 'date' : undefined}
                aria-pressed={date === selectedDate}
                aria-label={`${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}: ${hasData ? `${seats} ${seats === 1 ? 'lugar reservado' : 'lugares reservados'}, ${count} ${count === 1 ? 'reserva' : 'reservas'}${approvals ? `, ${approvals} aguardando aprovação` : ''}` : 'totais indisponíveis'}`}
                className={`flex min-h-23 flex-col rounded-xl border p-1.5 text-left transition-colors sm:min-h-28 sm:p-2.5 ${date === selectedDate ? 'border-black bg-black text-white' : 'border-black/10 bg-stone-50 hover:border-black/50 hover:bg-stone-100'} ${date === today && date !== selectedDate ? 'ring-2 ring-inset ring-haus-terracotta' : ''}`}
              >
                <span className="text-sm font-bold sm:text-base">{Number(date.slice(8))}</span>
                <span className={`mt-auto text-base font-extrabold leading-none sm:text-xl ${date === selectedDate ? 'text-white' : 'text-black'}`}>
                  {hasData ? seats : '—'}
                </span>
                <span className={`text-[10px] font-semibold leading-tight sm:text-xs ${date === selectedDate ? 'text-white' : 'text-black/75'}`}>
                  {hasData ? seats === 1 ? 'lugar' : 'lugares' : 'lugares'}
                </span>
                {hasData && <span className={`mt-1 text-[10px] leading-tight sm:text-xs ${date === selectedDate ? 'text-white/80' : 'text-black/65'}`}>{count} <span className="sm:hidden">res.</span><span className="hidden sm:inline">{count === 1 ? 'reserva' : 'reservas'}</span></span>}
                {hasData && approvals > 0 && <span className={`mt-1 rounded-md px-1 py-0.5 text-[10px] font-bold leading-tight sm:text-xs ${date === selectedDate ? 'bg-white text-black' : 'bg-amber-100 text-amber-950'}`}><span className="sm:hidden">{approvals} pend.</span><span className="hidden sm:inline">{approvals} pendente{approvals === 1 ? '' : 's'}</span></span>}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-black/65">Lugares de reservas ativas, inclusive as que aguardam aprovação. Cancelamentos e não comparecimentos ficam fora da contagem.</p>
      </CardContent>
    </Card>
  );
}
