'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  MessageCircle,
  Minus,
  Plus,
  ShieldCheck,
  LoaderCircle,
  Users,
} from 'lucide-react';

import {
  minimumBookingDate,
  brazilDate,
  canBook,
  allowedTimesForUnit,
  isServiceClosedOnDateForUnit,
} from '@/lib/domain/reservations';
import { currentUnit } from '@/lib/domain/unit';
import { BrandLogo } from '@/components/brand-logo';
import { UnitSwitcher } from '@/components/unit-switcher';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { buildWhatsAppUrl } from '@/lib/whatsapp';
import {
  DEFAULT_OPERATIONAL_SETTINGS,
  type OperationalSettings,
} from '@/lib/domain/operational-settings';
import type { SpecialDateException } from '@/lib/domain/special-dates';
import {
  clearCreationRequestKey,
  creationRequestKey,
  pendingCreationRequestKey,
} from '@/lib/client/creation-attempt';

type Service = 'almoco' | 'rodizio';

export default function CustomerReservationPage({
  unit = currentUnit,
  apiPrefix = '',
}: {
  unit?: 'Piçarras' | 'Navegantes';
  apiPrefix?: string;
}) {
  const unitTimes = allowedTimesForUnit(unit);
  const services: Record<Service, { label: string; subtitle: string; times: string[]; cutoff: string }> = {
    almoco: {
      label: 'Almoço',
      subtitle: unit === 'Navegantes' ? 'Todos os dias' : 'Terça a domingo',
      times: unitTimes.almoco,
      cutoff: '11h30',
    },
    rodizio: {
      label: 'Rodízio',
      subtitle: 'Terça a domingo',
      times: unitTimes.rodizio,
      cutoff: unit === 'Navegantes' ? '19h30' : '19h',
    },
  };
  const requestScope = apiPrefix ? 'public-reservation-navegantes' : 'public-reservation';
  const lookupPath = apiPrefix ? '/navegantes/minha-reserva' : '/minha-reserva';
  const [service, setService] = useState<Service>('rodizio');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('18:30');
  const [partySize, setPartySize] = useState(2);
  const [checked, setChecked] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checkingCapacity, setCheckingCapacity] = useState(false);
  const [result, setResult] = useState<{
    reservationCode: string;
    status: string;
  } | null>(null);
  const [error, setError] = useState('');
  const [capacityExhausted, setCapacityExhausted] = useState(false);
  const [settings, setSettings] = useState<OperationalSettings>(
    unit === 'Navegantes'
      ? { ...DEFAULT_OPERATIONAL_SETTINGS, dinnerArrivalLimit: '19:30' }
      : DEFAULT_OPERATIONAL_SETTINGS,
  );
  const [exceptions, setExceptions] = useState<SpecialDateException[]>([]);
  const currentSelection = `${service}|${date}|${time}|${partySize}`;
  const selectionRef = useRef(currentSelection);
  selectionRef.current = currentSelection;

  useEffect(() => {
    fetch(`${apiPrefix}/api/configuracoes/publicas`)
      .then(async (response) => {
        if (response.ok) {
          const data = await response.json();
          setSettings(data.settings);
          setExceptions(data.exceptions ?? []);
        }
      })
      .catch(() => undefined);
  }, [apiPrefix]);

  const { minDate, maxDate } = useMemo(() => {
    const minimum = minimumBookingDate(service, settings.minAdvanceHours);
    const maximum = new Date();
    maximum.setMonth(maximum.getMonth() + settings.maxBookingMonths);
    return { minDate: minimum, maxDate: brazilDate(maximum) };
  }, [service, settings.maxBookingMonths, settings.minAdvanceHours]);

  const serviceClosed = useMemo(() => {
    if (!date) return false;
    return isServiceClosedOnDateForUnit(service, date, unit);
  }, [date, service, unit]);

  const selectedException = useMemo(
    () =>
      exceptions.find(
        (item) => item.serviceDate === date && item.service === service,
      ),
    [date, exceptions, service],
  );
  const availableTimes = selectedException?.arrivalTimes.length
    ? selectedException.arrivalTimes
    : services[service].times;
  const unavailableReason =
    selectedException?.isOpen === false
      ? selectedException.customerNotice ||
        'O Top Haus não receberá reservas para este serviço nesta data.'
      : selectedException?.bookingPaused
        ? selectedException.customerNotice ||
          'As reservas online estão temporariamente suspensas nesta data.'
        : serviceClosed && selectedException?.isOpen !== true
          ? 'O Top Haus não receberá reservas para este serviço nesta segunda-feira.'
          : '';
  const supportWhatsapp = settings.restaurantWhatsapp ||
    (unit === 'Navegantes' ? '4733425114' : '4733470054');
  const selectedDateLabel = date === brazilDate(new Date())
    ? 'hoje'
    : `o dia ${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
  const soldOutWhatsappUrl = capacityExhausted && date
    ? buildWhatsAppUrl(
        supportWhatsapp,
        `Olá! Vi que as reservas pelo site para ${selectedDateLabel} estão esgotadas no ${service === 'almoco' ? 'almoço' : 'rodízio'} da unidade Top Haus ${unit}. Poderiam verificar se ainda há possibilidade de reservar para ${partySize} ${partySize === 1 ? 'pessoa' : 'pessoas'}?`,
      )
    : '';

  function chooseService(nextService: Service) {
    setService(nextService);
    const specialTimes = exceptions.find(
      (item) => item.serviceDate === date && item.service === nextService,
    )?.arrivalTimes;
    setTime(
      specialTimes?.length ? specialTimes[0] : services[nextService].times[0],
    );
    setChecked(false);
    setCapacityExhausted(false);
    setError('');
  }

  function chooseDate(nextDate: string) {
    setDate(nextDate);
    const specialTimes = exceptions.find(
      (item) => item.serviceDate === nextDate && item.service === service,
    )?.arrivalTimes;
    const nextTimes = specialTimes?.length
      ? specialTimes
      : services[service].times;
    if (!nextTimes.includes(time)) setTime(nextTimes[0] ?? '');
    setChecked(false);
    setCapacityExhausted(false);
    setError('');
  }

  async function checkAvailability(
    event: React.SyntheticEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if (!date) return;
    const input = {
      service,
      serviceDate: date,
      arrivalTime: time,
      partySize,
      customerName,
      whatsapp,
      notes,
    };
    const attempt = {
      ...input,
      customerName: customerName.trim(),
      whatsapp: whatsapp.replace(/\D/g, ''),
      notes: notes.trim().slice(0, 1000),
    };
    if (!checked) {
      setCapacityExhausted(false);
      const checkedSelection = currentSelection;
      const deadlineValid = canBook(
        { service, serviceDate: date, arrivalTime: time },
        settings.minAdvanceHours,
      );
      if (
        (unavailableReason || !deadlineValid) &&
        !(await pendingCreationRequestKey(requestScope, attempt))
      ) {
        setError(
          unavailableReason ||
            (service === 'rodizio'
              ? 'As reservas para hoje encerram às 18h (horário de Brasília).'
              : `O almoço exige ${settings.minAdvanceHours} horas de antecedência.`),
        );
        return;
      }
      setCheckingCapacity(true);
      setError('');
      try {
        const params = new URLSearchParams({ data: date, servico: service, pessoas: String(partySize) });
        const response = await fetch(`${apiPrefix}/api/disponibilidade?${params}`, { cache: 'no-store' });
        const availability = await response.json();
        if (!response.ok) throw new Error(availability.error ?? 'Não foi possível consultar as vagas.');
        if (!availability.available) {
          setError('Reservas esgotadas. Verifique a possibilidade de reservar diretamente com a equipe.');
          setCapacityExhausted(true);
          return;
        }
        if (selectionRef.current !== checkedSelection) return;
      } catch (caughtError) {
        setError(caughtError instanceof Error ? caughtError.message : 'Não foi possível consultar as vagas.');
        return;
      } finally {
        setCheckingCapacity(false);
      }
      setChecked(true);
      return;
    }

    setSubmitting(true);
    setError('');
    setCapacityExhausted(false);
    try {
      const requestKey = await creationRequestKey(
        requestScope,
        attempt,
      );
      const response = await fetch(`${apiPrefix}/api/reservas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...input, requestKey }),
      });
      const data = await response.json();
      if (!response.ok) {
        setCapacityExhausted(
          response.status === 409 &&
          typeof data.error === 'string' &&
          data.error.startsWith('Reservas esgotadas.'),
        );
        throw new Error(data.error ?? 'Não foi possível concluir a reserva.');
      }
      clearCreationRequestKey(requestScope);
      setResult(data);
    } catch (caughtError) {
      setError(
        caughtError instanceof TypeError
          ? 'A conexão falhou. Sua reserva pode ter sido salva. Tente novamente com os mesmos dados para conferir.'
          : caughtError instanceof Error
            ? caughtError.message
            : 'Não foi possível concluir a reserva.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen overflow-hidden bg-background text-foreground">
      <header className="border-b border-white/10 bg-haus-ink text-white">
        <div className="mx-auto flex h-20 max-w-7xl items-center justify-between px-5 sm:px-8">
          <a
            href="#inicio"
            className="flex items-center gap-3"
            aria-label="Top Haus — início"
          >
            <BrandLogo compact priority className="rounded-md" />
            <span className="hidden border-l border-white/15 pl-3 sm:block">
              <span className="block text-sm font-semibold">Reservas</span>
              <span className="block text-[10px] uppercase tracking-[0.18em] text-white/75">
                Cliente
              </span>
            </span>
          </a>
          <div className="flex items-center gap-2">
            <Link
              href={lookupPath}
              className="flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-sm font-medium text-white/85 transition hover:border-haus-gold/60 hover:text-white"
            >
              Consultar reserva
              <ChevronRight className="size-4" />
            </Link>
          </div>
        </div>
      </header>

      <UnitSwitcher unit={unit} />

      <section id="inicio" className="relative bg-haus-ink text-white">
        <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
          <div className="absolute -right-28 -top-28 size-[32rem] rounded-full border border-haus-gold/10" />
          <div className="absolute -right-10 top-8 size-[23rem] rounded-full border border-haus-gold/10" />
          <div className="absolute bottom-0 left-[8%] h-px w-[84%] bg-gradient-to-r from-transparent via-haus-gold/30 to-transparent" />
        </div>
        <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-5 pb-16 pt-14 sm:px-8 lg:grid-cols-[0.82fr_1.18fr] lg:pb-24 lg:pt-20">
          <div className="max-w-xl">
            <p className="mb-5 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.26em] text-haus-gold">
              <span className="h-px w-7 bg-haus-gold" />
              Sua mesa está esperando
            </p>
            <h1 className="font-heading text-4xl font-extrabold leading-[1.04] tracking-[-0.035em] sm:text-5xl lg:text-6xl">
              Bons momentos começam à mesa.
            </h1>
            <p className="mt-6 max-w-lg text-base leading-7 text-white/85 sm:text-lg">
              Escolha o melhor horário e venha desfrutar de bons momentos aqui
              na Top Haus!
            </p>
            <div className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-sm text-white/90">
              <span className="flex items-center gap-2">
                <Check className="size-4 text-haus-gold" /> Consulta e
                alterações pelo site
              </span>
              <span className="flex items-center gap-2">
                <Check className="size-4 text-haus-gold" /> Sem necessidade de
                cadastro
              </span>
            </div>
          </div>

          <Card
            id="reserva"
            className="border-0 bg-[#fdfcf9] py-0 text-haus-ink shadow-[0_28px_80px_rgba(0,0,0,0.28)] ring-0"
          >
            <CardHeader className="border-b border-black/7 px-5 py-5 sm:px-7 sm:py-6">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <CardTitle className="font-heading text-2xl font-bold">
                    Fazer uma reserva
                  </CardTitle>
                  <CardDescription className="mt-1 text-haus-ink/55">
                    Leva menos de dois minutos.
                  </CardDescription>
                </div>
                <div
                  className="hidden items-center gap-2 sm:flex"
                  aria-label={checked ? 'Etapa 2 de 2' : 'Etapa 1 de 2'}
                >
                  <span className="grid size-6 place-items-center rounded-full bg-haus-ink text-[11px] font-bold text-white">
                    1
                  </span>
                  <span className="h-px w-5 bg-black/15" />
                  <span
                    className={`grid size-6 place-items-center rounded-full text-[11px] font-bold ${checked ? 'bg-haus-terracotta text-white' : 'bg-black/7 text-black/35'}`}
                  >
                    2
                  </span>
                </div>
              </div>
            </CardHeader>
            <CardContent className="px-5 py-5 sm:px-7 sm:py-6">
              {result ? (
                <output className="block py-5 text-center">
                  <span className="mx-auto grid size-16 place-items-center rounded-full bg-haus-sage/10 text-haus-sage">
                    <CheckCircle2 className="size-8" />
                  </span>
                  <h2 className="mt-5 font-heading text-2xl font-bold">
                    {result.status === 'confirmed'
                      ? 'Reserva confirmada!'
                      : 'Solicitação enviada!'}
                  </h2>
                  <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-haus-ink/60">
                    {result.status === 'confirmed'
                      ? 'Guarde o código abaixo. Com ele e seu WhatsApp, você pode consultar ou alterar a reserva.'
                      : 'A equipe do Top Haus analisará o grupo. Guarde o código para acompanhar a solicitação.'}
                  </p>
                  <p className="mt-5 break-all rounded-xl bg-black px-4 py-3 font-mono text-sm font-bold text-white">
                    Código {result.reservationCode}
                  </p>
                  <div className="mt-6 flex flex-wrap justify-center gap-3">
                    <Link
                      href={`${lookupPath}?codigo=${encodeURIComponent(result.reservationCode)}`}
                      className="inline-flex h-8 items-center justify-center rounded-lg border border-black/15 px-3 text-sm font-semibold hover:bg-black/5"
                    >
                      Consultar esta reserva
                    </Link>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setResult(null);
                        setChecked(false);
                      }}
                    >
                      Fazer outra reserva
                    </Button>
                  </div>
                </output>
              ) : (
                <form
                  onSubmit={checkAvailability}
                  className="space-y-6"
                  data-reservation-form="true"
                  onChange={(event) => {
                    event.currentTarget.dataset.dirty = 'true';
                  }}
                >
                  <fieldset>
                    <legend className="mb-3 text-xs font-bold uppercase tracking-[0.16em] text-haus-ink/50">
                      Escolha o serviço
                    </legend>
                    <div className="grid grid-cols-2 gap-3">
                      {(Object.keys(services) as Service[]).map((item) => (
                        <button
                          type="button"
                          key={item}
                          onClick={() => chooseService(item)}
                          className={cn(
                            'rounded-xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-haus-gold/30',
                            service === item
                              ? 'border-haus-terracotta bg-haus-terracotta/[0.07] shadow-[inset_0_0_0_1px_var(--color-haus-terracotta)]'
                              : 'border-black/10 bg-white hover:border-black/25',
                          )}
                        >
                          <span className="block font-heading text-base font-bold">
                            {services[item].label}
                          </span>
                          <span className="mt-1 block text-xs text-haus-ink/50">
                            {services[item].subtitle}
                          </span>
                        </button>
                      ))}
                    </div>
                  </fieldset>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="date">
                        <CalendarDays className="size-4 text-haus-terracotta" />{' '}
                        Data
                      </Label>
                      <Input
                        id="date"
                        type="date"
                        min={minDate}
                        max={maxDate}
                        value={date}
                        onChange={(event) => chooseDate(event.target.value)}
                        className="h-11 border-black/12 bg-white px-3"
                        required
                      />
                      {serviceClosed && !selectedException && (
                        <p className="text-xs font-medium text-[#7b571d]">
                          Segundas-feiras abrem somente em datas especiais.
                        </p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label>
                        <Users className="size-4 text-haus-terracotta" />{' '}
                        Pessoas
                      </Label>
                      <div className="flex h-11 items-center justify-between rounded-lg border border-black/12 bg-white px-2">
                        <button
                          type="button"
                          onClick={() => {
                            setPartySize((value) => Math.max(1, value - 1));
                            setChecked(false);
                            setCapacityExhausted(false);
                            setError('');
                          }}
                          className="grid size-8 place-items-center rounded-md hover:bg-black/5"
                          aria-label="Remover uma pessoa"
                        >
                          <Minus className="size-4" />
                        </button>
                        <strong className="min-w-24 text-center text-sm">
                          {partySize} {partySize === 1 ? 'pessoa' : 'pessoas'}
                        </strong>
                        <button
                          type="button"
                          onClick={() => {
                            setPartySize((value) => value + 1);
                            setChecked(false);
                            setCapacityExhausted(false);
                            setError('');
                          }}
                          className="grid size-8 place-items-center rounded-md hover:bg-black/5"
                          aria-label="Adicionar uma pessoa"
                        >
                          <Plus className="size-4" />
                        </button>
                      </div>
                    </div>
                  </div>

                  <fieldset>
                    <legend className="mb-3 flex items-center gap-2 text-sm font-medium">
                      <Clock3 className="size-4 text-haus-terracotta" /> Horário
                      de chegada
                    </legend>
                    <div className="grid grid-cols-3 gap-2">
                      {availableTimes.map((item) => (
                        <button
                          type="button"
                          key={item}
                          onClick={() => {
                            setTime(item);
                            setChecked(false);
                            setCapacityExhausted(false);
                            setError('');
                          }}
                          className={cn(
                            'h-10 rounded-lg border text-sm font-semibold transition',
                            time === item
                              ? 'border-haus-ink bg-haus-ink text-white'
                              : 'border-black/10 bg-white hover:border-black/25',
                          )}
                        >
                          {item}
                        </button>
                      ))}
                    </div>
                    <p className="mt-2 text-xs text-haus-ink/60">
                      {selectedException?.arrivalTimes.length
                        ? 'Horários definidos especialmente para esta data.'
                        : `Chegada para ${services[service].label.toLowerCase()} até ${service === 'almoco' ? settings.lunchArrivalLimit : settings.dinnerArrivalLimit}.`}{' '}
                      Há {settings.lateToleranceMinutes} minutos de tolerância.
                    </p>
                  </fieldset>

                  {selectedException?.customerNotice ? (
                    <p
                      className={`rounded-xl border px-4 py-3 text-sm font-semibold ${unavailableReason ? 'border-red-200 bg-red-50 text-red-800' : 'border-haus-gold/35 bg-[#f4e7d7] text-[#67431f]'}`}
                      role={unavailableReason ? 'alert' : undefined}
                    >
                      {selectedException.customerNotice}
                    </p>
                  ) : unavailableReason ? (
                    <p
                      className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800"
                      role="alert"
                    >
                      {unavailableReason}
                    </p>
                  ) : null}

                  {checked && (
                    <div className="space-y-5">
                      <output className="block rounded-xl border border-haus-sage/25 bg-haus-sage/[0.07] p-4">
                        <p className="flex items-center gap-2 font-semibold text-haus-sage">
                          <ShieldCheck className="size-5" /> Confira seus dados
                        </p>
                        <p className="mt-1 text-sm text-haus-ink/60">
                          {partySize <= settings.autoApprovalLimit
                            ? 'Preencha seus dados para confirmar a reserva automaticamente.'
                            : 'Preencha seus dados para enviar o grupo à aprovação da equipe.'}
                        </p>
                      </output>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor="customer-name">Nome</Label>
                          <Input
                            id="customer-name"
                            value={customerName}
                            onChange={(event) =>
                              setCustomerName(event.target.value)
                            }
                            className="h-11 border-black/12 bg-white"
                            placeholder="Seu nome"
                            minLength={2}
                            required
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="whatsapp">WhatsApp</Label>
                          <Input
                            id="whatsapp"
                            value={whatsapp}
                            onChange={(event) =>
                              setWhatsapp(event.target.value)
                            }
                            className="h-11 border-black/12 bg-white"
                            placeholder="(00) 00000-0000"
                            inputMode="tel"
                            required
                          />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="notes">Observações</Label>
                        <Textarea
                          id="notes"
                          value={notes}
                          onChange={(event) => setNotes(event.target.value)}
                          placeholder="Aniversário, acessibilidade ou outro pedido especial"
                          maxLength={1000}
                          className="border-black/12 bg-white"
                        />
                      </div>
                    </div>
                  )}

                  {error && (
                    <div
                      className="rounded-lg bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
                      role="alert"
                    >
                      <p>{error}</p>
                      {soldOutWhatsappUrl && (
                        <a
                          href={soldOutWhatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-black px-4 py-2 text-center font-bold text-white transition hover:bg-black/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
                        >
                          <MessageCircle className="size-5" />
                          Consultar disponibilidade no WhatsApp
                        </a>
                      )}
                    </div>
                  )}

                  <Button
                    type="submit"
                    size="lg"
                    disabled={!date || submitting || checkingCapacity || Boolean(unavailableReason)}
                    className="h-12 w-full rounded-xl bg-haus-terracotta text-base font-bold text-white hover:bg-haus-terracotta/90"
                  >
                    {(submitting || checkingCapacity) && (
                      <LoaderCircle className="size-5 animate-spin" />
                    )}
                    {checkingCapacity
                      ? 'Consultando vagas'
                      : checked
                      ? partySize <= settings.autoApprovalLimit
                        ? 'Confirmar reserva'
                        : 'Enviar para aprovação'
                      : 'Continuar'}
                    {!submitting && <ChevronRight className="size-5" />}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      <section className="bg-[#efede8] px-5 py-12 sm:px-8">
        <div className="mx-auto grid max-w-7xl gap-5 sm:grid-cols-3">
          {[
            {
              icon: Clock3,
              title: 'Chegue no horário',
              text: 'Sua mesa fica reservada por 10 minutos após o horário escolhido.',
            },
            {
              icon: MessageCircle,
              title: 'Atendimento pelo WhatsApp',
              text: 'Quando necessário, fale com a equipe usando a conversa preparada pelo sistema.',
            },
            {
              icon: CalendarDays,
              title: 'Planeje com antecedência',
              text: `Rodízio: reserve até as 18h do dia da visita. Almoço: mínimo de ${settings.minAdvanceHours} horas de antecedência. Calendário aberto por ${settings.maxBookingMonths} meses.`,
            },
          ].map(({ icon: Icon, title, text }) => (
            <article
              key={title}
              className="flex gap-4 rounded-2xl border border-black/7 bg-white/60 p-5"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-haus-terracotta/10 text-haus-terracotta">
                <Icon className="size-5" />
              </span>
              <div>
                <h2 className="font-heading font-bold text-haus-ink">
                  {title}
                </h2>
                <p className="mt-1 text-sm leading-6 text-haus-ink/55">
                  {text}
                </p>
              </div>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}

