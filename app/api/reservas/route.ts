import { createHash } from 'node:crypto';

import { FieldValue, type DocumentData } from 'firebase-admin/firestore';
import { after, NextResponse } from 'next/server';

import {
  ALLOWED_TIMES,
  arrivalTimeNeedsAuthorization,
  isServiceClosedOnDate,
  isReservationInput,
  reservationInstant,
  canBook,
  brazilDate,
  validArrivalTimeAuthorizer,
} from '@/lib/domain/reservations';
import { bookingExceptions } from '@/lib/domain/booking-policy';
import {
  creationDocumentId,
  creationPayloadHash,
  validCreationRequestKey,
} from '@/lib/domain/creation-request';
import { requireStaff } from '@/lib/auth/staff-request';
import { getOperationalSettings } from '@/lib/domain/operational-settings';
import {
  createReservationCode,
  reservationCode,
} from '@/lib/domain/reservation-code';
import { getAdminDatabase } from '@/lib/firebase/admin';
import {
  enqueueReservationEvent,
  dispatchReservationPush,
} from '@/lib/firebase/reservation-notifications';

function serializeTimestamp(value: unknown) {
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof value.toDate === 'function'
  ) {
    return value.toDate().toISOString();
  }
  return null;
}

function serializeReservation(document: {
  id: string;
  data(): DocumentData | undefined;
}) {
  const data = document.data() ?? {};
  return {
    id: document.id,
    reservationCode: reservationCode(data, document.id),
    customerName: String(data.customerName ?? ''),
    whatsapp: String(data.whatsapp ?? ''),
    partySize: Number(data.partySize ?? 0),
    service: String(data.service ?? ''),
    serviceDate: String(data.serviceDate ?? ''),
    arrivalTime: String(data.arrivalTime ?? ''),
    arrivalTimeAuthorizedBy: String(
      data.arrivalTimeException?.authorizedBy ?? '',
    ),
    notes: String(data.notes ?? ''),
    tableLabel: String(data.tableLabel ?? ''),
    status: String(data.status ?? 'confirmed'),
    source: String(data.source ?? 'customer_web'),
    cancellationReason: String(data.cancellationReason ?? ''),
    cancellationReasonLabel: String(data.cancellationReasonLabel ?? ''),
    cancellationNote: String(data.cancellationNote ?? ''),
    outcomeReason: String(data.outcomeReason ?? ''),
    outcomeReasonLabel: String(data.outcomeReasonLabel ?? ''),
    outcomeNote: String(data.outcomeNote ?? ''),
    createdAt: serializeTimestamp(data.createdAt),
    updatedAt: serializeTimestamp(data.updatedAt),
  };
}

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

  const url = new URL(request.url);
  const serviceDate = url.searchParams.get('data') ?? '';
  const reservationId = url.searchParams.get('id') ?? '';
  let reservations;
  let nextCursor: string | null = null;

  if (/^[A-Za-z0-9_-]{1,160}$/.test(reservationId)) {
    const document = await database
      .collection('reservations')
      .doc(reservationId)
      .get();
    reservations =
      document.exists && !document.data()?.deletedAt
        ? [serializeReservation(document)]
        : [];
  } else {
    const dated = /^\d{4}-\d{2}-\d{2}$/.test(serviceDate);
    const pageSize = dated ? 200 : 50;
    let query = dated
      ? database
          .collection('reservations')
          .where('serviceDate', '==', serviceDate)
      : database.collection('reservations').orderBy('createdAt', 'desc');
    const cursor = url.searchParams.get('cursor');
    if (cursor) {
      if (!/^[A-Za-z0-9_-]{1,160}$/.test(cursor))
        return NextResponse.json(
          { error: 'Página inválida.' },
          { status: 400 },
        );
      const last = await database.collection('reservations').doc(cursor).get();
      if (!last.exists || (dated && last.data()?.serviceDate !== serviceDate))
        return NextResponse.json(
          { error: 'Atualize a lista para continuar.' },
          { status: 409 },
        );
      query = query.startAfter(last);
    }
    const snapshot = await query.limit(pageSize + 1).get();
    const documents = snapshot.docs.slice(0, pageSize);
    if (snapshot.docs.length > pageSize)
      nextCursor = documents.at(-1)?.id ?? null;
    reservations = documents
      .filter((document) => !document.data().deletedAt)
      .map(serializeReservation);
  }

  return NextResponse.json({ reservations, nextCursor });
}

export async function POST(request: Request) {
  const payload: unknown = await request.json().catch(() => null);

  if (!isReservationInput(payload)) {
    return NextResponse.json(
      { error: 'Dados da reserva inválidos.' },
      { status: 400 },
    );
  }
  const requestKey = (payload as { requestKey?: unknown }).requestKey;
  if (requestKey !== undefined && !validCreationRequestKey(requestKey))
    return NextResponse.json(
      { error: 'Identificação da tentativa inválida.' },
      { status: 400 },
    );
  const database = getAdminDatabase();
  const staffContext = request.headers.get('authorization')
    ? await requireStaff(request)
    : null;
  if (request.headers.get('authorization') && !staffContext) {
    return NextResponse.json(
      { error: 'Sua sessão expirou. Entre novamente.' },
      { status: 403 },
    );
  }
  if (!staffContext && payload.arrivalTimeAuthorizedBy?.trim()) {
    return NextResponse.json(
      { error: 'Horários de exceção precisam ser registrados pela equipe.' },
      { status: 403 },
    );
  }
  if (!database) {
    return NextResponse.json(
      { error: 'Firebase não configurado. A reserva não foi salva.' },
      { status: 503 },
    );
  }

  const normalizedWhatsapp = payload.whatsapp.replace(/\D/g, '');
  const actor = staffContext?.decodedToken.uid ?? 'customer_web';
  const requestHash = requestKey
    ? creationPayloadHash({
        actor,
        service: payload.service,
        serviceDate: payload.serviceDate,
        arrivalTime: payload.arrivalTime,
        arrivalTimeAuthorizedBy: payload.arrivalTimeAuthorizedBy?.trim() ?? '',
        partySize: payload.partySize,
        customerName: payload.customerName.trim(),
        whatsapp: normalizedWhatsapp,
        notes: payload.notes?.trim().slice(0, 1000) ?? '',
      })
    : null;
  const reservationRef = requestKey
    ? database
        .collection('reservations')
        .doc(creationDocumentId('reservation', requestKey, actor))
    : database.collection('reservations').doc();
  const replayResponse = (data: DocumentData, id: string) => {
    if (data.creationRequestHash !== requestHash)
      return NextResponse.json(
        { error: 'Esta tentativa já foi usada com outros dados.' },
        { status: 409 },
      );
    return NextResponse.json({
      id,
      reservationCode: String(data.reservationCode ?? ''),
      status: String(data.status ?? ''),
      replayed: true,
    });
  };
  const duplicateKey = createHash('sha256')
    .update(`${normalizedWhatsapp}|${payload.serviceDate}|${payload.service}`)
    .digest('hex');
  const initialReads = await Promise.all([
    getOperationalSettings(database),
    database
      .collection('reservations')
      .where('whatsapp', '==', normalizedWhatsapp)
      .limit(50)
      .get(),
  ]).catch(() => null);
  if (!initialReads)
    return NextResponse.json(
      {
        error:
          'Não foi possível confirmar a reserva agora. Repita a tentativa sem mudar os dados para conferir se ela foi salva.',
      },
      { status: 503 },
    );
  const [settings, possibleDuplicates] = initialReads;
  const duplicate = possibleDuplicates.docs.find((document) => {
    const data = document.data();
    return (
      !data.deletedAt &&
      data.serviceDate === payload.serviceDate &&
      data.service === payload.service &&
      !['cancelled', 'no_show', 'completed'].includes(String(data.status))
    );
  });
  if (duplicate) {
    if (requestHash && duplicate.data().creationRequestHash === requestHash)
      return replayResponse(duplicate.data(), duplicate.id);
    return NextResponse.json(
      {
        error:
          'Já existe uma reserva ativa para este WhatsApp, data e serviço. Consulte a reserva existente ou fale com a equipe.',
        duplicate: true,
      },
      { status: 409 },
    );
  }
  const instant = reservationInstant(payload);
  const deadlinePassed = !canBook(payload, settings.minAdvanceHours);
  if (
    requestHash &&
    (deadlinePassed || (staffContext && payload.serviceDate < brazilDate()))
  ) {
    const existing = await reservationRef.get().catch(() => null);
    if (!existing)
      return NextResponse.json(
        { error: 'Não foi possível conferir esta tentativa. Tente novamente.' },
        { status: 503 },
      );
    if (existing.exists)
      return replayResponse(existing.data() ?? {}, existing.id);
  }
  if (staffContext && payload.serviceDate < brazilDate()) {
    return NextResponse.json(
      { error: 'Escolha hoje ou uma data futura para a nova reserva.' },
      { status: 400 },
    );
  }
  if (!staffContext && deadlinePassed) {
    return NextResponse.json(
      {
        error:
          payload.service === 'rodizio'
            ? 'As reservas para o rodízio encerram às 18h do dia da visita (horário de Brasília).'
            : `A reserva do almoço precisa ser feita com ${settings.minAdvanceHours} horas de antecedência.`,
      },
      { status: 400 },
    );
  }
  const latest = new Date();
  latest.setMonth(latest.getMonth() + settings.maxBookingMonths);
  if (instant.getTime() > latest.getTime()) {
    if (requestHash) {
      const existing = await reservationRef.get().catch(() => null);
      if (!existing)
        return NextResponse.json(
          {
            error: 'Não foi possível conferir esta tentativa. Tente novamente.',
          },
          { status: 503 },
        );
      if (existing.exists)
        return replayResponse(existing.data() ?? {}, existing.id);
    }
    return NextResponse.json(
      {
        error: `A reserva pode ser feita com até ${settings.maxBookingMonths} meses de antecedência.`,
      },
      { status: 400 },
    );
  }
  const publicReservationCode = createReservationCode(
    normalizedWhatsapp,
    payload.serviceDate,
  );
  const status =
    payload.partySize <= settings.autoApprovalLimit
      ? 'confirmed'
      : 'pending_approval';

  const serviceKey = `${payload.serviceDate}_${payload.service}`;
  const capacityRef = database.collection('serviceCapacity').doc(serviceKey);
  const specialDateRef = database.collection('specialDates').doc(serviceKey);
  const duplicateRef = database
    .collection('reservationDedup')
    .doc(duplicateKey);
  const auditRef = database.collection('auditLogs').doc();

  try {
    const result = await database.runTransaction(async (transaction) => {
      const [
        capacitySnapshot,
        specialDateSnapshot,
        duplicateSnapshot,
        requestSnapshot,
      ] = await Promise.all([
        transaction.get(capacityRef),
        transaction.get(specialDateRef),
        transaction.get(duplicateRef),
        requestHash ? transaction.get(reservationRef) : Promise.resolve(null),
      ]);

      if (requestSnapshot?.exists) {
        const existing = requestSnapshot.data() ?? {};
        if (existing.creationRequestHash !== requestHash)
          throw new Error('REQUEST_KEY_REUSED');
        return { replayed: true, data: existing };
      }

      const specialDate = specialDateSnapshot.data();
      if (
        specialDate?.isOpen === false ||
        (isServiceClosedOnDate(payload.service, payload.serviceDate) && specialDate?.isOpen !== true)
      ) {
        throw new Error('CLOSED_DATE');
      }
      if (specialDate?.bookingPaused === true) {
        throw new Error(
          `PAUSED_DATE:${String(specialDate.customerNotice ?? '')}`,
        );
      }
      const allowedTimes =
        Array.isArray(specialDate?.arrivalTimes) &&
        specialDate.arrivalTimes.length
          ? specialDate.arrivalTimes
          : ALLOWED_TIMES[payload.service];
      const arrivalLimit =
        payload.service === 'almoco'
          ? settings.lunchArrivalLimit
          : settings.dinnerArrivalLimit;
      const exceptionalArrival = arrivalTimeNeedsAuthorization({
        arrivalTime: payload.arrivalTime,
        allowedTimes,
        arrivalLimit,
        specialTimesConfigured: Boolean(specialDate?.arrivalTimes?.length),
      }) || Boolean(payload.arrivalTimeAuthorizedBy?.trim());
      if (exceptionalArrival && !staffContext)
        throw new Error('INVALID_SPECIAL_TIME');
      if (
        exceptionalArrival &&
        !validArrivalTimeAuthorizer(payload.arrivalTimeAuthorizedBy)
      )
        throw new Error('TIME_AUTHORIZER_REQUIRED');
      const timeException = exceptionalArrival
        ? {
            authorizedBy: payload.arrivalTimeAuthorizedBy!.trim(),
            recordedBy: staffContext!.decodedToken.uid,
            recordedAt: FieldValue.serverTimestamp(),
          }
        : null;

      if (duplicateSnapshot.exists) {
        const existingId = String(
          duplicateSnapshot.data()?.reservationId ?? '',
        );
        if (existingId) {
          const existingReservation = await transaction.get(
            database.collection('reservations').doc(existingId),
          );
          const existing = existingReservation.data();
          if (
            existingReservation.exists &&
            !existing?.deletedAt &&
            existing?.whatsapp === normalizedWhatsapp &&
            existing?.serviceDate === payload.serviceDate &&
            existing?.service === payload.service &&
            !['cancelled', 'no_show', 'completed'].includes(
              String(existing?.status),
            )
          )
            throw new Error('DUPLICATE_RESERVATION');
        }
      }

      const heldSeats = Number(capacitySnapshot.data()?.heldSeats ?? 0);
      const effectiveCapacity =
        Number.isInteger(Number(specialDate?.capacityLimit)) &&
        Number(specialDate?.capacityLimit) > 0
          ? Number(specialDate?.capacityLimit)
          : settings.capacityPerService;
      const exceptions = bookingExceptions({
        staff: Boolean(staffContext),
        deadlinePassed,
        heldSeats,
        partySize: payload.partySize,
        capacity: effectiveCapacity,
      });
      if (!exceptions.allowed) {
        throw new Error('CAPACITY_EXCEEDED');
      }

      transaction.set(
        capacityRef,
        {
          serviceDate: payload.serviceDate,
          service: payload.service,
          limit: effectiveCapacity,
          heldSeats: heldSeats + payload.partySize,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      transaction.set(reservationRef, {
        service: payload.service,
        serviceDate: payload.serviceDate,
        arrivalTime: payload.arrivalTime,
        arrivalTimeException: timeException,
        partySize: payload.partySize,
        customerName: payload.customerName.trim(),
        whatsapp: normalizedWhatsapp,
        reservationCode: publicReservationCode,
        ...(requestHash ? { creationRequestHash: requestHash } : {}),
        notes: payload.notes?.trim().slice(0, 1000) ?? '',
        status,
        source: staffContext ? 'staff_phone' : 'customer_web',
        createdBy: staffContext?.decodedToken.uid ?? null,
        bookingExceptions: exceptions,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      transaction.set(auditRef, {
        reservationId: reservationRef.id,
        actorType: staffContext ? 'staff' : 'customer',
        actorId: staffContext?.decodedToken.uid ?? null,
        action: 'reservation_created',
        bookingExceptions: exceptions,
        arrivalTimeException: exceptionalArrival
          ? {
              arrivalTime: payload.arrivalTime,
              authorizedBy: payload.arrivalTimeAuthorizedBy!.trim(),
            }
          : null,
        fromStatus: null,
        toStatus: status,
        createdAt: FieldValue.serverTimestamp(),
      });
      transaction.set(duplicateRef, {
        reservationId: reservationRef.id,
        whatsapp: normalizedWhatsapp,
        serviceDate: payload.serviceDate,
        service: payload.service,
        updatedAt: FieldValue.serverTimestamp(),
      });
      enqueueReservationEvent(database, transaction, {
        eventType:
          status === 'confirmed'
            ? 'reservation_confirmed'
            : 'reservation_pending_approval',
        entityType: 'reservation',
        entityId: reservationRef.id,
        whatsapp: payload.whatsapp,
        payload: {
          customerName: payload.customerName.trim(),
          service: payload.service,
          serviceDate: payload.serviceDate,
          arrivalTime: payload.arrivalTime,
          notes: payload.notes?.trim().slice(0, 1000) ?? '',
          partySize: payload.partySize,
          reservationCode: publicReservationCode,
          status,
          lateToleranceMinutes: settings.lateToleranceMinutes,
        },
        staffNotification: {
          actorType: staffContext ? 'staff' : 'customer',
          actorName:
            staffContext?.user?.displayName ?? staffContext?.decodedToken.name,
        },
      });
      return { replayed: false };
    });
    if (result.replayed)
      return replayResponse(result.data ?? {}, reservationRef.id);
  } catch (error) {
    if (error instanceof Error && error.message === 'REQUEST_KEY_REUSED')
      return NextResponse.json(
        { error: 'Esta tentativa já foi usada com outros dados.' },
        { status: 409 },
      );
    if (error instanceof Error && error.message === 'CLOSED_DATE') {
      return NextResponse.json(
        { error: 'O restaurante não recebe reservas nessa data.' },
        { status: 409 },
      );
    }
    if (error instanceof Error && error.message === 'CAPACITY_EXCEEDED') {
      return NextResponse.json(
        {
          error: 'Reservas esgotadas. Verifique a possibilidade de reservar diretamente com a equipe.',
          waitlistAvailable: true,
        },
        { status: 409 },
      );
    }
    if (error instanceof Error && error.message === 'DUPLICATE_RESERVATION') {
      return NextResponse.json(
        {
          error:
            'Já existe uma reserva ativa para este WhatsApp, data e serviço. Consulte a reserva existente ou fale com a equipe.',
          duplicate: true,
        },
        { status: 409 },
      );
    }
    if (error instanceof Error && error.message === 'INVALID_SPECIAL_TIME') {
      return NextResponse.json(
        { error: 'O horário escolhido não está disponível nesta data.' },
        { status: 409 },
      );
    }
    if (error instanceof Error && error.message === 'TIME_AUTHORIZER_REQUIRED') {
      return NextResponse.json(
        { error: 'Informe o nome de quem autorizou o horário de exceção.' },
        { status: 400 },
      );
    }
    if (error instanceof Error && error.message.startsWith('ARRIVAL_LIMIT:')) {
      return NextResponse.json(
        {
          error: `O horário máximo de chegada é ${error.message.slice('ARRIVAL_LIMIT:'.length)}.`,
        },
        { status: 400 },
      );
    }
    if (error instanceof Error && error.message.startsWith('PAUSED_DATE:')) {
      return NextResponse.json(
        {
          error:
            error.message.slice('PAUSED_DATE:'.length) ||
            'As reservas online estão temporariamente suspensas nesta data.',
        },
        { status: 409 },
      );
    }
    return NextResponse.json(
      {
        error:
          'Não foi possível confirmar a reserva agora. Repita a tentativa sem mudar os dados para conferir se ela foi salva.',
      },
      { status: 503 },
    );
  }

  after(() => dispatchReservationPush(database, reservationRef.id));
  return NextResponse.json(
    {
      id: reservationRef.id,
      reservationCode: publicReservationCode,
      status,
    },
    { status: 201 },
  );
}
