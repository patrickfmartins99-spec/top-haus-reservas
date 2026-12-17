'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  CalendarDays,
  LoaderCircle,
  MessageCircle,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
} from 'lucide-react';

import { ReasonDialog } from '@/components/reason-dialog';
import { OfflineModeBanner } from '@/components/offline-mode-banner';
import { ReservationCards } from '@/components/reservation-cards';
import { ReservationMonthCalendar } from '@/components/reservation-month-calendar';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  NativeSelect,
  NativeSelectOption,
} from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import {
  RESERVATION_CANCELLATION_REASONS,
  RESERVATION_NO_SHOW_REASONS,
} from '@/lib/domain/service-outcomes';
import { getFirebaseClient } from '@/lib/firebase/client';
import type { SpecialDateException } from '@/lib/domain/special-dates';
import { fetchWithTimeout } from '@/lib/client/fetch-with-timeout';
import { useStaffEntitySync } from '@/components/use-staff-entity-sync';
import { mergeStaffEntity } from '@/lib/client/staff-events';
import {
  brazilDate,
  cacheBelongsToToday,
  readStaffCache,
  writeStaffCache,
} from '@/lib/offline/staff-cache';

type Reservation = {
  id: string;
  reservationCode?: string;
  customerName: string;
  whatsapp: string;
  partySize: number;
  service: string;
  serviceDate: string;
  arrivalTime: string;
  arrivalTimeAuthorizedBy?: string;
  status: string;
  source: string;
  notes: string;
  tableLabel: string;
  updatedAt?: string | null;
  cancellationReason: string;
  cancellationReasonLabel: string;
  cancellationNote: string;
  outcomeReason: string;
  outcomeReasonLabel: string;
  outcomeNote: string;
};

const times: Record<string, string[]> = {
  almoco: ['11:00', '11:15', '11:30'],
  rodizio: ['18:30', '18:45', '19:00'],
};

async function loadReservations(
  user: User,
  serviceDate = '',
  cursor = '',
  id = '',
) {
  const token = await user.getIdToken();
  const parameters = new URLSearchParams();
  if (serviceDate) parameters.set('data', serviceDate);
  if (cursor) parameters.set('cursor', cursor);
  if (id) parameters.set('id', id);
  const response = await fetchWithTimeout(
    `/api/reservas${parameters.size ? `?${parameters}` : ''}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error ?? 'Não foi possível carregar as reservas.');
  return data as { reservations: Reservation[]; nextCursor: string | null };
}

export default function ReservationsPage() {
  const searchParams = useSearchParams();
  const createdId = searchParams.get('criada');
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [exceptions, setExceptions] = useState<SpecialDateException[]>([]);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [offlineSavedAt, setOfflineSavedAt] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [search, setSearch] = useState(searchParams.get('busca') ?? '');
  const [targetId, setTargetId] = useState(searchParams.get('busca') ?? '');
  const [dateFilter, setDateFilter] = useState(
    searchParams.get('data') ?? brazilDate(),
  );
  const [calendarMonth, setCalendarMonth] = useState(
    (searchParams.get('data') ?? brazilDate()).slice(0, 7),
  );
  const [statusFilter, setStatusFilter] = useState('todos');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [calendarRevision, setCalendarRevision] = useState(0);
  const loadVersion = useRef(0);
  const invalidateLoads = useCallback(() => {
    loadVersion.current += 1;
  }, []);
  const [serviceFilter, setServiceFilter] = useState('todos');
  const [deleting, setDeleting] = useState<Reservation | null>(null);
  async function removeReservation(reason: string, note: string) {
    if (!currentUser || !deleting) return;
    setSaving(true);
    setError('');
    try {
      const response = await fetch(`/api/reservas/${deleting.id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await currentUser.getIdToken()}`,
        },
        body: JSON.stringify({ reason, note }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setDeleting(null);
      await refresh(currentUser);
      setCalendarRevision((current) => current + 1);
      setSuccess(
        'Reserva cancelada. Lugares liberados e motivo registrado no relatório.',
      );
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Não foi possível cancelar.',
      );
    } finally {
      setSaving(false);
    }
  }
  const [editingReservation, setEditingReservation] =
    useState<Reservation | null>(null);
  const [editingCustomTime, setEditingCustomTime] = useState(false);

  useStaffEntitySync({
    scope: `${currentUser?.uid ?? ''}:${dateFilter}:${targetId}`,
    ready:
      Boolean(currentUser) &&
      !loading &&
      !saving &&
      !loadingMore &&
      !offlineSavedAt,
    accepts: (event) =>
      event.entityType === 'reservation' &&
      (targetId
        ? targetId === event.entityId
        : !dateFilter ||
          !event.serviceDate ||
          event.serviceDate === dateFilter ||
          reservations.some((item) => item.id === event.entityId)),
    load: async (event) => {
      const data = await loadReservations(currentUser!, '', '', event.entityId);
      return () =>
        setReservations((current) => {
          const next = mergeStaffEntity(
            current,
            event.entityId,
            data.reservations[0],
            (item) =>
              Boolean(targetId) ||
              !dateFilter ||
              item.serviceDate === dateFilter,
          );
          if (!targetId && dateFilter === brazilDate())
            writeStaffCache('reservations', next);
          return next;
        });
    },
    onError: () =>
      setError(
        'Não foi possível sincronizar uma alteração. Atualize a página para conferir a reserva antes de editar.',
      ),
  });

  const refresh = useCallback(
    async (user: User) => {
      const version = ++loadVersion.current;
      const data = await loadReservations(user, dateFilter, '', targetId);
      if (version !== loadVersion.current) return;
      const items = data.reservations;
      setReservations(items);
      setNextCursor(data.nextCursor);
      setOfflineSavedAt(null);
      const today = brazilDate();
      if (!targetId && dateFilter === today) {
        writeStaffCache(
          'reservations',
          items.filter((reservation) => reservation.serviceDate === today),
        );
      }
    },
    [dateFilter, targetId],
  );

  useEffect(() => {
    let active = true;
    const firebase = getFirebaseClient();
    if (!firebase) {
      const timeout = window.setTimeout(() => {
        setError('Firebase não configurado.');
        setLoading(false);
      }, 0);
      return () => window.clearTimeout(timeout);
    }
    const unsubscribe = onAuthStateChanged(firebase.auth, async (user) => {
      if (!user) return;
      setLoading(true);
      setCurrentUser(user);
      try {
        await refresh(user);
      } catch (caughtError) {
        if (!active) return;
        const cached = readStaffCache<Reservation[]>('reservations');
        if (cached && cacheBelongsToToday(cached.savedAt)) {
          setReservations(cached.value);
          setOfflineSavedAt(cached.savedAt);
          setDateFilter(brazilDate());
          setError('');
        } else {
          setError(
            caughtError instanceof Error
              ? caughtError.message
              : 'Não foi possível carregar as reservas.',
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
      invalidateLoads();
      unsubscribe();
    };
  }, [refresh, invalidateLoads]);

  useEffect(() => {
    let active = true;
    fetch('/api/configuracoes/publicas')
      .then((response) => response.json())
      .then((data) => {
        if (active) setExceptions(data.exceptions ?? []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  function selectDate(date: string) {
    setTargetId('');
    setSearch('');
    setDateFilter(date);
    if (date) setCalendarMonth(date.slice(0, 7));
  }

  function selectCalendarDate(date: string) {
    selectDate(date);
    window.requestAnimationFrame(() =>
      document.getElementById('reservas-do-dia')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      }),
    );
  }

  function applyStatus(id: string, status: string) {
    setCalendarRevision((current) => current + 1);
    setReservations((current) => {
      const next = current.map((item) =>
        item.id === id ? { ...item, status } : item,
      );
      if (!targetId && dateFilter === brazilDate())
        writeStaffCache('reservations', next);
      return next;
    });
    setSuccess(
      status === 'confirmed'
        ? 'Reserva aprovada. Comunicação gerada para o cliente.'
        : 'Solicitação recusada. Motivo registrado e lugares liberados.',
    );
  }

  async function loadMore() {
    if (!currentUser || !nextCursor || loadingMore) return;
    const version = loadVersion.current;
    setLoadingMore(true);
    try {
      const data = await loadReservations(currentUser, dateFilter, nextCursor);
      if (version !== loadVersion.current) return;
      setReservations((current) => [
        ...current,
        ...data.reservations.filter(
          (item) => !current.some((existing) => existing.id === item.id),
        ),
      ]);
      setNextCursor(data.nextCursor);
    } catch (caught) {
      if (version === loadVersion.current)
        setError(
          caught instanceof Error
            ? caught.message
            : 'Não foi possível carregar mais reservas.',
        );
    } finally {
      setLoadingMore(false);
    }
  }

  async function retryLiveData() {
    if (!currentUser) return;
    setLoading(true);
    setError('');
    try {
      await refresh(currentUser);
    } catch {
      setError('A conexão ainda não voltou. A última cópia foi mantida.');
    } finally {
      setLoading(false);
    }
  }

  const filteredReservations = useMemo(() => {
    const term = search.trim().toLowerCase();
    return reservations
      .filter((reservation) => {
        const matchesSearch =
          !term ||
          reservation.customerName.toLowerCase().includes(term) ||
          reservation.whatsapp.includes(term) ||
          (reservation.reservationCode ?? '').toLowerCase().includes(term) ||
          reservation.id.toLowerCase().includes(term);
        const matchesDate =
          targetId || !dateFilter || reservation.serviceDate === dateFilter;
        const matchesService =
          serviceFilter === 'todos' || reservation.service === serviceFilter;
        const matchesStatus =
          statusFilter === 'todos' ||
          (statusFilter === 'sem_mesa'
            ? !reservation.tableLabel &&
              ['pending_approval', 'confirmed', 'presence_confirmed'].includes(
                reservation.status,
              )
            : reservation.status === statusFilter);
        return matchesSearch && matchesDate && matchesService && matchesStatus;
      })
      .sort(
        (a, b) =>
          a.serviceDate.localeCompare(b.serviceDate) ||
          a.arrivalTime.localeCompare(b.arrivalTime),
      );
  }, [dateFilter, reservations, search, serviceFilter, statusFilter, targetId]);

  async function startEditing(reservation: Reservation) {
    if (!currentUser || saving) return;
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const data = await loadReservations(currentUser, '', '', reservation.id);
      if (!data.reservations[0])
        throw new Error('Esta reserva já foi removida. Atualize a lista.');
      setEditingReservation(data.reservations[0]);
      setEditingCustomTime(
        Boolean(data.reservations[0].arrivalTimeAuthorizedBy),
      );
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Não foi possível abrir a reserva.',
      );
    } finally {
      setSaving(false);
    }
  }

  function updateDraft<Key extends keyof Reservation>(
    key: Key,
    value: Reservation[Key],
  ) {
    setEditingReservation((current) =>
      current ? { ...current, [key]: value } : current,
    );
  }

  function changeDraftService(service: string) {
    setEditingCustomTime(false);
    setEditingReservation((current) =>
      current
        ? {
            ...current,
            service,
            arrivalTimeAuthorizedBy: '',
            arrivalTime:
              exceptions.find(
                (item) =>
                  item.serviceDate === current.serviceDate &&
                  item.service === service,
              )?.arrivalTimes[0] ?? times[service][0],
          }
        : current,
    );
  }

  function changeDraftDate(serviceDate: string) {
    setEditingCustomTime(false);
    setEditingReservation((current) => {
      if (!current) return current;
      const available = exceptions.find(
        (item) =>
          item.serviceDate === serviceDate && item.service === current.service,
      )?.arrivalTimes;
      const nextTimes = available?.length ? available : times[current.service];
      return {
        ...current,
        serviceDate,
        arrivalTimeAuthorizedBy: '',
        arrivalTime: nextTimes.includes(current.arrivalTime)
          ? current.arrivalTime
          : nextTimes[0],
      };
    });
  }

  async function saveReservation(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!currentUser || !editingReservation) return;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const token = await currentUser.getIdToken();
      const response = await fetch(`/api/reservas/${editingReservation.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(editingReservation),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error ?? 'Não foi possível alterar a reserva.');
      const editedName = editingReservation.customerName;
      setEditingReservation(null);
      await refresh(currentUser);
      setCalendarRevision((current) => current + 1);
      setSuccess(`Reserva de ${editedName} atualizada com sucesso.`);
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : 'Não foi possível alterar a reserva.',
      );
    } finally {
      setSaving(false);
    }
  }

  const reservedPeople = filteredReservations
    .filter((item) =>
      [
        'pending_approval',
        'confirmed',
        'presence_confirmed',
        'seated',
      ].includes(item.status),
    )
    .reduce((sum, item) => sum + item.partySize, 0);
  const pendingCount = filteredReservations.filter(
    (item) => item.status === 'pending_approval',
  ).length;

  return (
    <div className="mx-auto max-w-[1500px] space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-haus-terracotta">
            Atendimento
          </p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-[-0.03em]">
            Reservas
          </h1>
          <p className="mt-1 text-xs text-black/75">
            Consulte e acompanhe todas as reservas registradas no Firebase.
          </p>
        </div>
        {offlineSavedAt ? (
          <span
            className={buttonVariants({
              className:
                'h-11 w-full cursor-not-allowed bg-black/45 text-white sm:w-auto',
            })}
          >
            <Plus /> Nova reserva
          </span>
        ) : (
          <Link
            href="/painel/reservas/nova"
            className={buttonVariants({
              className:
                'h-11 w-full bg-black text-white hover:bg-black/85 sm:w-auto',
            })}
          >
            <Plus /> Nova reserva
          </Link>
        )}
      </div>

      {offlineSavedAt ? (
        <OfflineModeBanner
          savedAt={offlineSavedAt}
          retrying={loading}
          onRetry={() => void retryLiveData()}
        />
      ) : null}

      {createdId ? (
        <output className="block rounded-xl bg-black px-4 py-3 text-sm font-semibold text-white">
          Reserva salva e incluída na listagem. Código: {createdId}
        </output>
      ) : null}
      {success ? (
        <output className="block rounded-xl bg-black px-4 py-3 text-sm font-semibold text-white">
          {success}
        </output>
      ) : null}
      {error ? (
        <p
          className="rounded-xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
          role="alert"
        >
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-black/10 bg-white px-3 py-2 text-xs font-semibold text-black/75 shadow-sm sm:hidden">
        <span>{filteredReservations.length} reservas</span>
        <span aria-hidden="true">·</span>
        <span>{reservedPeople} pessoas</span>
        {pendingCount > 0 ? (
          <span className="text-haus-terracotta">
            · {pendingCount} aguardando aprovação
          </span>
        ) : null}
      </div>

      <div className="hidden gap-3 sm:grid sm:grid-cols-3">
        <Card className="border border-black/10 bg-white shadow-[0_8px_24px_rgba(0,0,0,0.07)]">
          <CardContent className="p-3 sm:p-6">
            <p className="text-sm text-black/65">Reservas encontradas</p>
            <p className="mt-2 text-3xl font-extrabold">
              {filteredReservations.length}
            </p>
          </CardContent>
        </Card>
        <Card className="border border-black/10 bg-white shadow-[0_8px_24px_rgba(0,0,0,0.07)]">
          <CardContent className="p-3 sm:p-6">
            <p className="text-sm text-black/65">Pessoas reservadas</p>
            <p className="mt-2 text-3xl font-extrabold">{reservedPeople}</p>
          </CardContent>
        </Card>
        <Card className="col-span-2 border border-black/10 bg-white shadow-[0_8px_24px_rgba(0,0,0,0.07)] sm:col-span-1">
          <CardContent className="p-3 sm:p-6">
            <p className="text-sm text-black/65">Aguardando aprovação</p>
            <p className="mt-2 text-3xl font-extrabold">{pendingCount}</p>
          </CardContent>
        </Card>
      </div>

      <ReservationMonthCalendar
        user={loading || offlineSavedAt ? null : currentUser}
        month={calendarMonth}
        onMonthChange={setCalendarMonth}
        selectedDate={dateFilter}
        onSelectDate={selectCalendarDate}
        revision={calendarRevision}
      />

      <Card id="reservas-do-dia" className="scroll-mt-4 border border-black/10 bg-white shadow-[0_12px_36px_rgba(0,0,0,0.08)]">
        <CardHeader className="gap-4 border-b border-black/7 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <CardTitle className="text-xl font-bold">
              {targetId
                ? 'Reserva selecionada'
                : dateFilter
                  ? 'Reservas do dia'
                  : 'Histórico de reservas'}
            </CardTitle>
            <p className="mt-1 text-sm text-black/65">
              Use os filtros ou escolha outra data para localizar um
              atendimento.
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-black/55" />
              <Input
                aria-label="Buscar reserva"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cliente ou WhatsApp"
                className="pl-9"
              />
            </div>
            <div className="relative">
              <CalendarDays className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-black/55" />
              <Input
                aria-label="Filtrar por data"
                type="date"
                value={dateFilter}
                disabled={Boolean(offlineSavedAt)}
                onChange={(event) =>
                  selectDate(event.target.value || brazilDate())
                }
                className="pl-9"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 justify-between sm:hidden"
              aria-expanded={showAdvancedFilters}
              onClick={() => setShowAdvancedFilters((current) => !current)}
            >
              Mais filtros
              {serviceFilter !== 'todos' || statusFilter !== 'todos'
                ? ' · ativos'
                : ''}
            </Button>
            <div
              className={`${showAdvancedFilters ? 'grid' : 'hidden'} gap-2 sm:contents`}
            >
              <NativeSelect
                aria-label="Filtrar por serviço"
                value={serviceFilter}
                onChange={(event) => setServiceFilter(event.target.value)}
                className="w-full"
              >
                <NativeSelectOption value="todos">
                  Todos os serviços
                </NativeSelectOption>
                <NativeSelectOption value="almoco">Almoço</NativeSelectOption>
                <NativeSelectOption value="rodizio">Rodízio</NativeSelectOption>
              </NativeSelect>
              <NativeSelect
                aria-label="Filtrar por situação"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                className="w-full"
              >
                <NativeSelectOption value="todos">
                  Todas as situações
                </NativeSelectOption>
                <NativeSelectOption value="pending_approval">
                  Aguardando aprovação
                </NativeSelectOption>
                <NativeSelectOption value="sem_mesa">
                  Ainda sem mesa
                </NativeSelectOption>
                <NativeSelectOption value="confirmed">
                  Confirmadas
                </NativeSelectOption>
                <NativeSelectOption value="presence_confirmed">
                  Presença confirmada
                </NativeSelectOption>
                <NativeSelectOption value="seated">
                  Clientes que chegaram
                </NativeSelectOption>
                <NativeSelectOption value="cancelled">
                  Canceladas
                </NativeSelectOption>
                <NativeSelectOption value="no_show">
                  Não compareceram
                </NativeSelectOption>
                <NativeSelectOption value="completed">
                  Concluídas
                </NativeSelectOption>
              </NativeSelect>
            </div>
          </div>
        </CardHeader>
        <CardContent className="min-w-0">
          <div className="mb-4 flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                selectDate(
                  new Intl.DateTimeFormat('en-CA', {
                    timeZone: 'America/Sao_Paulo',
                  }).format(new Date()),
                )
              }
            >
              Hoje
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={Boolean(offlineSavedAt)}
              onClick={() => selectDate('')}
            >
              Consultar histórico
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={() => void retryLiveData()}
            >
              Atualizar lista
            </Button>
          </div>
          {!dateFilter && (
            <p className="mb-4 text-sm text-stone-700">
              Histórico carregado em grupos de 50. A busca e os totais
              consideram os registros carregados; escolha uma data para
              consultar um dia específico.
            </p>
          )}
          {loading ? (
            <p className="flex items-center justify-center gap-2 py-12 text-sm text-black/65">
              <LoaderCircle className="size-4 animate-spin" /> Carregando
              reservas...
            </p>
          ) : null}
          {!loading && filteredReservations.length === 0 ? (
            <p className="py-12 text-center text-sm text-black/65">
              Nenhuma reserva encontrada.
            </p>
          ) : null}
          {!loading && filteredReservations.length > 0 ? (
            <ReservationCards
              items={filteredReservations}
              readOnly={Boolean(offlineSavedAt)}
              onTableChange={(id, tableLabel) => {
                setReservations((current) => {
                  const next = current.map((item) =>
                    item.id === id ? { ...item, tableLabel } : item,
                  );
                  if (!targetId && dateFilter === brazilDate())
                    writeStaffCache('reservations', next);
                  return next;
                });
              }}
              onStatusChange={offlineSavedAt ? undefined : applyStatus}
              actions={(item) => {
                const reservation = filteredReservations.find(
                  (r) => r.id === item.id,
                )!;
                return (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={saving || Boolean(offlineSavedAt)}
                      onClick={() => void startEditing(reservation)}
                    >
                      <Pencil /> Editar
                    </Button>
                    {!['cancelled', 'no_show', 'seated', 'completed'].includes(
                      reservation.status,
                    ) ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={Boolean(offlineSavedAt)}
                        className="text-red-700"
                        onClick={() => {
                          setError('');
                          setDeleting(reservation);
                        }}
                      >
                        <Trash2 /> Cancelar
                      </Button>
                    ) : null}
                    <Link
                      href="/painel/mensagens"
                      className={buttonVariants({
                        variant: 'outline',
                        size: 'sm',
                      })}
                    >
                      <MessageCircle /> Mensagens
                    </Link>
                  </>
                );
              }}
            />
          ) : null}
          {nextCursor && !loading && (
            <Button
              variant="outline"
              className="mt-5 min-h-11 w-full"
              disabled={loadingMore || Boolean(offlineSavedAt)}
              onClick={() => void loadMore()}
            >
              {loadingMore ? 'Carregando…' : 'Carregar mais reservas'}
            </Button>
          )}
        </CardContent>
      </Card>

      <ReasonDialog
        key={deleting?.id ?? 'no-reservation'}
        open={deleting !== null}
        title={`Cancelar reserva de ${deleting?.customerName ?? ''}?`}
        description="A reserva sairá das listas ativas e os lugares serão liberados. O motivo e o responsável ficarão registrados nos relatórios e na auditoria."
        options={RESERVATION_CANCELLATION_REASONS}
        confirmLabel="Confirmar cancelamento"
        busy={saving}
        onOpenChange={(open) => !open && setDeleting(null)}
        onConfirm={removeReservation}
      />
      <Dialog
        open={editingReservation !== null}
        onOpenChange={(open) => {
          if (!open) setEditingReservation(null);
        }}
      >
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          {editingReservation ? (
            <form onSubmit={saveReservation}>
              <DialogHeader>
                <DialogTitle className="text-xl font-bold">
                  Editar reserva
                </DialogTitle>
                <DialogDescription className="text-black/65">
                  Código{' '}
                  {editingReservation.reservationCode || editingReservation.id}.
                  As alterações ficarão registradas na auditoria.
                </DialogDescription>
              </DialogHeader>
              {error ? (
                <p
                  className="mt-4 rounded-xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
                  role="alert"
                >
                  {error}
                </p>
              ) : null}
              <div className="grid gap-4 py-5 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="edit-reservation-name">Nome do cliente</Label>
                  <Input
                    id="edit-reservation-name"
                    value={editingReservation.customerName}
                    onChange={(event) =>
                      updateDraft('customerName', event.target.value)
                    }
                    minLength={2}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-reservation-phone">WhatsApp</Label>
                  <Input
                    id="edit-reservation-phone"
                    value={editingReservation.whatsapp}
                    onChange={(event) =>
                      updateDraft('whatsapp', event.target.value)
                    }
                    inputMode="tel"
                    minLength={10}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-reservation-date">Data</Label>
                  <Input
                    id="edit-reservation-date"
                    type="date"
                    value={editingReservation.serviceDate}
                    onChange={(event) => changeDraftDate(event.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-reservation-service">Serviço</Label>
                  <NativeSelect
                    id="edit-reservation-service"
                    value={editingReservation.service}
                    onChange={(event) => changeDraftService(event.target.value)}
                    className="w-full"
                  >
                    <NativeSelectOption value="almoco">
                      Almoço
                    </NativeSelectOption>
                    <NativeSelectOption value="rodizio">
                      Rodízio
                    </NativeSelectOption>
                  </NativeSelect>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-reservation-time">Horário</Label>
                  {editingCustomTime ? (
                    <Input
                      id="edit-reservation-time"
                      type="time"
                      value={editingReservation.arrivalTime}
                      onChange={(event) =>
                        updateDraft('arrivalTime', event.target.value)
                      }
                      required
                    />
                  ) : (
                    <NativeSelect
                      id="edit-reservation-time"
                      value={editingReservation.arrivalTime}
                      onChange={(event) =>
                        updateDraft('arrivalTime', event.target.value)
                      }
                      className="w-full"
                    >
                      {(exceptions.find(
                        (item) =>
                          item.serviceDate === editingReservation.serviceDate &&
                          item.service === editingReservation.service,
                      )?.arrivalTimes.length
                        ? exceptions.find(
                            (item) =>
                              item.serviceDate ===
                                editingReservation.serviceDate &&
                              item.service === editingReservation.service,
                          )!.arrivalTimes
                        : times[editingReservation.service]
                      ).map((time) => (
                        <NativeSelectOption key={time} value={time}>
                          {time}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  )}
                </div>
                <div className="space-y-2 rounded-xl border border-[#b99678] bg-[#f7ede3] p-3 sm:col-span-2">
                  <label className="flex items-center gap-3 text-sm font-bold">
                    <input
                      type="checkbox"
                      checked={editingCustomTime}
                      onChange={(event) => {
                        const enabled = event.target.checked;
                        setEditingCustomTime(enabled);
                        if (!enabled) {
                          const special = exceptions.find(
                            (item) =>
                              item.serviceDate ===
                                editingReservation.serviceDate &&
                              item.service === editingReservation.service,
                          )?.arrivalTimes;
                          updateDraft(
                            'arrivalTime',
                            special?.[0] ?? times[editingReservation.service][0],
                          );
                          updateDraft('arrivalTimeAuthorizedBy', '');
                        }
                      }}
                      className="size-5 accent-[#70442a]"
                    />
                    Horário de exceção para esta reserva
                  </label>
                  {editingCustomTime ? (
                    <div className="space-y-2">
                      <Label htmlFor="edit-time-authorizer">Autorizado por</Label>
                      <Input
                        id="edit-time-authorizer"
                        value={editingReservation.arrivalTimeAuthorizedBy ?? ''}
                        onChange={(event) =>
                          updateDraft(
                            'arrivalTimeAuthorizedBy',
                            event.target.value,
                          )
                        }
                        minLength={2}
                        maxLength={120}
                        required
                      />
                      <p className="text-xs text-[#5a493b]">
                        Nome visível apenas à equipe e registrado na auditoria.
                      </p>
                    </div>
                  ) : null}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-reservation-party">Pessoas</Label>
                  <Input
                    id="edit-reservation-party"
                    type="number"
                    value={editingReservation.partySize}
                    onChange={(event) =>
                      updateDraft('partySize', Number(event.target.value))
                    }
                    min={1}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-reservation-status">Situação</Label>
                  <NativeSelect
                    id="edit-reservation-status"
                    value={editingReservation.status}
                    onChange={(event) =>
                      updateDraft('status', event.target.value)
                    }
                    className="w-full"
                  >
                    <NativeSelectOption value="pending_approval">
                      Aguardando aprovação
                    </NativeSelectOption>
                    <NativeSelectOption value="confirmed">
                      Confirmada
                    </NativeSelectOption>
                    <NativeSelectOption value="presence_confirmed">
                      Presença confirmada
                    </NativeSelectOption>
                    <NativeSelectOption value="seated">
                      Cliente chegou
                    </NativeSelectOption>
                    <NativeSelectOption value="completed">
                      Concluída
                    </NativeSelectOption>
                    <NativeSelectOption value="cancelled">
                      Cancelada
                    </NativeSelectOption>
                    <NativeSelectOption value="no_show">
                      Não compareceu
                    </NativeSelectOption>
                  </NativeSelect>
                </div>
                {editingReservation.status === 'cancelled' ? (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="edit-cancellation-reason">
                        Motivo do cancelamento
                      </Label>
                      <NativeSelect
                        id="edit-cancellation-reason"
                        value={editingReservation.cancellationReason}
                        onChange={(event) =>
                          updateDraft('cancellationReason', event.target.value)
                        }
                        className="w-full"
                        required
                      >
                        <NativeSelectOption value="">
                          Selecione um motivo
                        </NativeSelectOption>
                        {RESERVATION_CANCELLATION_REASONS.map((reason) => (
                          <NativeSelectOption
                            key={reason.value}
                            value={reason.value}
                          >
                            {reason.label}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="edit-cancellation-note">
                        Detalhes{' '}
                        {editingReservation.cancellationReason === 'other'
                          ? '(obrigatório)'
                          : '(opcional)'}
                      </Label>
                      <Input
                        id="edit-cancellation-note"
                        value={editingReservation.cancellationNote}
                        onChange={(event) =>
                          updateDraft('cancellationNote', event.target.value)
                        }
                        maxLength={500}
                        required={
                          editingReservation.cancellationReason === 'other'
                        }
                      />
                    </div>
                  </>
                ) : null}
                {editingReservation.status === 'no_show' ? (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="edit-no-show-reason">
                        Motivo do no show
                      </Label>
                      <NativeSelect
                        id="edit-no-show-reason"
                        value={editingReservation.outcomeReason}
                        onChange={(event) =>
                          updateDraft('outcomeReason', event.target.value)
                        }
                        className="w-full"
                        required
                      >
                        <NativeSelectOption value="">
                          Selecione um motivo
                        </NativeSelectOption>
                        {RESERVATION_NO_SHOW_REASONS.map((reason) => (
                          <NativeSelectOption
                            key={reason.value}
                            value={reason.value}
                          >
                            {reason.label}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="edit-no-show-note">
                        Detalhes{' '}
                        {editingReservation.outcomeReason === 'other'
                          ? '(obrigatório)'
                          : '(opcional)'}
                      </Label>
                      <Input
                        id="edit-no-show-note"
                        value={editingReservation.outcomeNote}
                        onChange={(event) =>
                          updateDraft('outcomeNote', event.target.value)
                        }
                        maxLength={500}
                        required={editingReservation.outcomeReason === 'other'}
                      />
                    </div>
                  </>
                ) : null}
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="edit-reservation-notes">Observações</Label>
                  <Textarea
                    id="edit-reservation-notes"
                    value={editingReservation.notes}
                    onChange={(event) =>
                      updateDraft('notes', event.target.value)
                    }
                    maxLength={1000}
                  />
                  <p className="text-xs text-black/65">
                    Esta observação será incluída na confirmação ou aprovação
                    enviada ao cliente.
                  </p>
                </div>
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditingReservation(null)}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  className="bg-black text-white hover:bg-black/85"
                >
                  {saving ? (
                    <LoaderCircle className="animate-spin" />
                  ) : (
                    <Save />
                  )}{' '}
                  Salvar alterações
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
