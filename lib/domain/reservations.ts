export type ServiceType = 'almoco' | 'rodizio';

const isNavegantes = process.env.NEXT_PUBLIC_TOP_HAUS_UNIT === 'navegantes';

export type ReservationStatus =
  | 'pending_approval'
  | 'confirmed'
  | 'presence_confirmed'
  | 'cancelled'
  | 'seated'
  | 'no_show'
  | 'completed';

export interface CreateReservationInput {
  service: ServiceType;
  serviceDate: string;
  arrivalTime: string;
  partySize: number;
  customerName: string;
  whatsapp: string;
  notes?: string;
  arrivalTimeAuthorizedBy?: string;
}

export const CAPACITY_PER_SERVICE = 70;
export const AUTO_APPROVAL_LIMIT = 20;
export const CANCELLATION_HOURS = 24;
export const LATE_TOLERANCE_MINUTES = 10;
export const MAX_BOOKING_MONTHS = 12;
export const DINNER_BOOKING_CUTOFF = '18:00';

export function bookingDeadline(
  input: Pick<
    CreateReservationInput,
    'service' | 'serviceDate' | 'arrivalTime'
  >,
  lunchAdvanceHours = 24,
) {
  return input.service === 'rodizio'
    ? new Date(`${input.serviceDate}T${DINNER_BOOKING_CUTOFF}:00-03:00`)
    : new Date(
        reservationInstant(input).getTime() - lunchAdvanceHours * 3_600_000,
      );
}

export function canBook(
  input: Pick<
    CreateReservationInput,
    'service' | 'serviceDate' | 'arrivalTime'
  >,
  lunchAdvanceHours = 24,
  now = Date.now(),
) {
  return now <= bookingDeadline(input, lunchAdvanceHours).getTime();
}

export function brazilDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
  }).format(now);
}

export function minimumBookingDate(
  service: ServiceType,
  lunchAdvanceHours = 24,
  now = Date.now(),
) {
  if (service === 'almoco')
    return brazilDate(new Date(now + lunchAdvanceHours * 3_600_000));
  const today = brazilDate(new Date(now));
  return now <= new Date(`${today}T18:00:00-03:00`).getTime()
    ? today
    : brazilDate(new Date(now + 86_400_000));
}

export const ALLOWED_TIMES: Record<ServiceType, string[]> = {
  almoco: ['11:00', '11:15', '11:30'],
  rodizio: isNavegantes
    ? ['18:30', '18:45', '19:00', '19:15', '19:30']
    : ['18:30', '18:45', '19:00'],
};

export function allowedTimesForUnit(unit: 'Piçarras' | 'Navegantes'): Record<ServiceType, string[]> {
  return {
    almoco: ALLOWED_TIMES.almoco,
    rodizio: unit === 'Navegantes'
      ? ['18:30', '18:45', '19:00', '19:15', '19:30']
      : ['18:30', '18:45', '19:00'],
  };
}

export function arrivalTimeNeedsAuthorization({
  arrivalTime,
  allowedTimes,
  arrivalLimit,
  specialTimesConfigured,
}: {
  arrivalTime: string;
  allowedTimes: string[];
  arrivalLimit: string;
  specialTimesConfigured: boolean;
}) {
  return (
    !allowedTimes.includes(arrivalTime) ||
    (!specialTimesConfigured && arrivalTime > arrivalLimit)
  );
}

export function validArrivalTimeAuthorizer(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length >= 2 &&
    value.trim().length <= 120
  );
}

export function isReservationInput(
  value: unknown,
): value is CreateReservationInput {
  if (!value || typeof value !== 'object') return false;
  const input = value as Record<string, unknown>;
  const service = input.service;
  return (
    (service === 'almoco' || service === 'rodizio') &&
    typeof input.serviceDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(input.serviceDate) &&
    Number.isFinite(new Date(`${input.serviceDate}T12:00:00Z`).getTime()) &&
    new Date(`${input.serviceDate}T12:00:00Z`).toISOString().slice(0, 10) ===
      input.serviceDate &&
    typeof input.arrivalTime === 'string' &&
    /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.arrivalTime) &&
    Number.isInteger(input.partySize) &&
    Number(input.partySize) >= 1 &&
    typeof input.customerName === 'string' &&
    input.customerName.trim().length >= 2 &&
    typeof input.whatsapp === 'string' &&
    input.whatsapp.replace(/\D/g, '').length >= 10 &&
    (input.notes === undefined || typeof input.notes === 'string') &&
    (input.arrivalTimeAuthorizedBy === undefined ||
      typeof input.arrivalTimeAuthorizedBy === 'string')
  );
}

export function reservationInstant(
  input: Pick<CreateReservationInput, 'serviceDate' | 'arrivalTime'>,
) {
  return new Date(`${input.serviceDate}T${input.arrivalTime}:00-03:00`);
}

export function isAtLeastTwentyFourHoursAhead(
  input: Pick<CreateReservationInput, 'serviceDate' | 'arrivalTime'>,
) {
  return (
    reservationInstant(input).getTime() - Date.now() >=
    CANCELLATION_HOURS * 60 * 60 * 1000
  );
}

export function isWithinBookingWindow(
  input: Pick<CreateReservationInput, 'serviceDate' | 'arrivalTime'>,
) {
  const latest = new Date();
  latest.setMonth(latest.getMonth() + MAX_BOOKING_MONTHS);
  return reservationInstant(input).getTime() <= latest.getTime();
}

export function isMonday(serviceDate: string) {
  return new Date(`${serviceDate}T12:00:00-03:00`).getDay() === 1;
}

export function isServiceClosedOnDate(service: ServiceType, serviceDate: string) {
  return isServiceClosedOnDateForUnit(service, serviceDate, isNavegantes ? 'Navegantes' : 'Piçarras');
}

export function isServiceClosedOnDateForUnit(
  service: ServiceType,
  serviceDate: string,
  unit: 'Piçarras' | 'Navegantes',
) {
  return isMonday(serviceDate) && !(unit === 'Navegantes' && service === 'almoco');
}
