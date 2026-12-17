import { createHash } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { after, NextResponse } from 'next/server';

import { getOperationalSettings } from '@/lib/domain/operational-settings';
import {
  ALLOWED_TIMES,
  canBook,
  CANCELLATION_HOURS,
  isMonday,
  isReservationInput,
  reservationInstant,
  type ReservationStatus,
} from '@/lib/domain/reservations';
import { getAdminDatabase } from '@/lib/firebase/admin';
import {
  createReservationCode,
  reservationCode,
} from '@/lib/domain/reservation-code';
import {
  enqueueReservationEvent,
  dispatchReservationPush,
} from '@/lib/firebase/reservation-notifications';
import { deleteReservation } from '@/lib/firebase/delete-reservation';

const capacityStatuses = new Set<ReservationStatus>([
  'pending_approval',
  'confirmed',
  'presence_confirmed',
  'seated',
]);

function digits(value: unknown) {
  const phone = typeof value === 'string' ? value.replace(/\D/g, '') : '';
  return (phone.length === 12 || phone.length === 13) && phone.startsWith('55')
    ? phone.slice(2)
    : phone;
}

function publicCodeDate(code: string, whatsapp: string) {
  if (!/^\d{10}$/.test(code) || !whatsapp.endsWith(code.slice(0, 4)))
    return null;
  const day = Number(code.slice(4, 6));
  const month = Number(code.slice(6, 8));
  const year = 2000 + Number(code.slice(8, 10));
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day
  )
    return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function text(value: unknown, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function serializeReservation(
  id: string,
  data: Record<string, unknown>,
  minAdvanceHours: number,
  lateToleranceMinutes: number,
  restaurantWhatsapp: string,
) {
  const instant = reservationInstant({
    serviceDate: text(data.serviceDate),
    arrivalTime: text(data.arrivalTime),
  });
  const deadline = new Date(
    instant.getTime() - minAdvanceHours * 60 * 60 * 1000,
  );
  const status = text(data.status, 'confirmed');
  const canModify =
    deadline.getTime() >= Date.now() &&
    !['cancelled', 'completed', 'no_show', 'seated'].includes(status);
  return {
    id: reservationCode(data, id),
    lookupId: id,
    customerName: text(data.customerName),
    whatsapp: text(data.whatsapp),
    partySize: Number(data.partySize ?? 0),
    service: text(data.service),
    serviceDate: text(data.serviceDate),
    arrivalTime: text(data.arrivalTime),
    notes: text(data.notes),
    status,
    canModify,
    canDelete:
      deadline.getTime() >= Date.now() &&
      !['completed', 'no_show', 'seated'].includes(status),
    modifyDeadline: deadline.toISOString(),
    lateToleranceMinutes,
    restaurantWhatsapp,
  };
}

async function findReservation(
  code: unknown,
  whatsapp: unknown,
  selectedId?: unknown,
) {
  const database = getAdminDatabase();
  if (!database) return { error: 'FIREBASE' as const };
  const normalizedCode = typeof code === 'string' ? code.trim() : '';
  const normalizedWhatsapp = digits(whatsapp);
  if (
    !/^[a-zA-Z0-9_-]{1,128}$/.test(normalizedCode) ||
    ![10, 11].includes(normalizedWhatsapp.length) ||
    (selectedId !== undefined &&
      (typeof selectedId !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(selectedId)))
  )
    return { error: 'INVALID' as const };
  const collection = database.collection('reservations');
  if (selectedId || !/^\d{10}$/.test(normalizedCode)) {
    const reference = collection.doc(String(selectedId || normalizedCode));
    const snapshot = await reference.get();
    const data = snapshot.data();
    if (
      snapshot.exists &&
      !data?.deletedAt &&
      digits(data?.whatsapp) === normalizedWhatsapp &&
      (selectedId
        ? reservationCode(data ?? {}, reference.id) === normalizedCode
        : true)
    )
      return { database, reference, snapshot, data: data ?? {} };
    return { error: 'NOT_FOUND' as const };
  }
  const serviceDate = publicCodeDate(normalizedCode, normalizedWhatsapp);
  if (!serviceDate) return { error: 'NOT_FOUND' as const };
  // Equality indexes can be merged by Firestore. This also covers old
  // reservations without a stored reservationCode field.
  const candidates = await collection
    .where('whatsapp', '==', normalizedWhatsapp)
    .where('serviceDate', '==', serviceDate)
    .limit(21)
    .get();
  if (candidates.docs.length > 20) return { error: 'TOO_MANY' as const };
  const matches = candidates.docs.filter((document) => {
    const data = document.data();
    return (
      !data.deletedAt && reservationCode(data, document.id) === normalizedCode
    );
  });
  if (!matches.length) return { error: 'NOT_FOUND' as const };
  if (matches.length > 1)
    return {
      error: 'AMBIGUOUS' as const,
      database,
      matches: matches.map((snapshot) => ({
        reference: collection.doc(snapshot.id),
        data: snapshot.data() ?? {},
      })),
    };
  const snapshot = matches[0];
  const reference = collection.doc(snapshot.id);
  return { database, reference, snapshot, data: snapshot.data() ?? {} };
}

function lookupError(
  error: 'FIREBASE' | 'INVALID' | 'NOT_FOUND' | 'AMBIGUOUS' | 'TOO_MANY',
) {
  if (error === 'FIREBASE')
    return NextResponse.json(
      { error: 'Sistema temporariamente indisponível.' },
      { status: 503 },
    );
  if (error === 'INVALID')
    return NextResponse.json(
      { error: 'Informe o código e o WhatsApp usados na reserva.' },
      { status: 400 },
    );
  if (error === 'AMBIGUOUS' || error === 'TOO_MANY')
    return NextResponse.json(
      {
        error:
          error === 'AMBIGUOUS'
            ? 'Há mais de uma reserva com este código. Consulte novamente e escolha o serviço desejado.'
            : 'Há muitas reservas com estes dados. Fale com a equipe para localizar a sua.',
      },
      { status: 409 },
    );
  return NextResponse.json(
    {
      error:
        'Reserva não encontrada. Confira o código e o WhatsApp informados.',
    },
    { status: 404 },
  );
}

export async function POST(request: Request) {
  const payload = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const result = await findReservation(payload?.code, payload?.whatsapp);
  if (result.error === 'AMBIGUOUS') {
    const settings = await getOperationalSettings(result.database);
    return NextResponse.json(
      {
        choices: result.matches.map(({ reference, data }) =>
          serializeReservation(
            reference.id,
            data,
            CANCELLATION_HOURS,
            settings.lateToleranceMinutes,
            settings.restaurantWhatsapp,
          ),
        ),
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  }
  if (result.error) return lookupError(result.error);
  const settings = await getOperationalSettings(result.database);
  return NextResponse.json(
    {
      reservation: serializeReservation(
        result.reference.id,
        result.data,
        CANCELLATION_HOURS,
        settings.lateToleranceMinutes,
        settings.restaurantWhatsapp,
      ),
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}

export async function PATCH(request: Request) {
  const payload = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const result = await findReservation(
    payload?.code,
    payload?.whatsapp,
    payload?.lookupId,
  );
  if (result.error) return lookupError(result.error);

  const action = payload?.action;
  if (!['confirm_presence', 'cancel', 'update'].includes(String(action))) {
    return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 });
  }
  const settings = await getOperationalSettings(result.database);
  const current = result.data;
  const currentStatus = String(
    current.status ?? 'confirmed',
  ) as ReservationStatus;
  const currentInstant = reservationInstant({
    serviceDate: String(current.serviceDate ?? ''),
    arrivalTime: String(current.arrivalTime ?? ''),
  });
  const outsideDeadline =
    currentInstant.getTime() - Date.now() >=
    CANCELLATION_HOURS * 60 * 60 * 1000;

  if ((action === 'cancel' || action === 'update') && !outsideDeadline) {
    return NextResponse.json(
      {
        error:
          'Alterações pelo site encerram 24 horas antes. Fale com a equipe pelo WhatsApp.',
        manualContactRequired: true,
        restaurantWhatsapp: settings.restaurantWhatsapp,
      },
      { status: 409 },
    );
  }
  if (['cancelled', 'completed', 'no_show', 'seated'].includes(currentStatus)) {
    return NextResponse.json(
      { error: 'Esta reserva não aceita mais alterações.' },
      { status: 409 },
    );
  }

  if (action === 'confirm_presence') {
    if (currentStatus === 'pending_approval')
      return NextResponse.json(
        { error: 'Aguarde a aprovação da equipe antes de confirmar presença.' },
        { status: 409 },
      );
    if (currentStatus !== 'confirmed' && currentStatus !== 'presence_confirmed')
      return NextResponse.json(
        { error: 'Esta reserva não pode ser confirmada agora.' },
        { status: 409 },
      );
    if (currentStatus !== 'presence_confirmed') {
      await result.database.runTransaction(async (batch) => {
        const snapshot = await batch.get(result.reference);
        const fresh = snapshot.data();
        if (
          !fresh ||
          fresh.deletedAt ||
          fresh.whatsapp !== digits(payload?.whatsapp) ||
          fresh.status !== 'confirmed'
        )
          return;
        batch.update(result.reference, {
          status: 'presence_confirmed',
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: 'customer',
        });
        batch.set(result.database.collection('auditLogs').doc(), {
          reservationId: result.reference.id,
          actorType: 'customer',
          actorId: null,
          action: 'reservation_presence_confirmed',
          fromStatus: 'confirmed',
          toStatus: 'presence_confirmed',
          createdAt: FieldValue.serverTimestamp(),
        });
        enqueueReservationEvent(result.database, batch, {
          eventType: 'reservation_presence_confirmed',
          entityType: 'reservation',
          entityId: result.reference.id,
          whatsapp: fresh.whatsapp,
          payload: {
            customerName: fresh.customerName,
            service: fresh.service,
            serviceDate: fresh.serviceDate,
            arrivalTime: fresh.arrivalTime,
            partySize: fresh.partySize,
            reservationCode: reservationCode(fresh, result.reference.id),
            lateToleranceMinutes: settings.lateToleranceMinutes,
          },
          staffNotification: { actorType: 'customer' },
        });
      });
    }
  }

  if (action === 'cancel') {
    try {
      await result.database.runTransaction(async (transaction) => {
        const freshReservation = await transaction.get(result.reference);
        if (!freshReservation.exists) throw new Error('NOT_FOUND');
        const freshData = freshReservation.data() ?? {};
        const freshStatus = String(
          freshData.status ?? 'confirmed',
        ) as ReservationStatus;
        if (
          freshData.deletedAt ||
          digits(freshData.whatsapp) !== digits(payload?.whatsapp) ||
          ['cancelled', 'completed', 'no_show', 'seated'].includes(
            freshStatus,
          ) ||
          reservationInstant(
            freshData as { serviceDate: string; arrivalTime: string },
          ).getTime() -
            Date.now() <
            CANCELLATION_HOURS * 3_600_000
        )
          throw new Error('LOCKED');
        const capacityRef = result.database
          .collection('serviceCapacity')
          .doc(`${freshData.serviceDate}_${freshData.service}`);
        const capacitySnapshot = await transaction.get(capacityRef);
        if (capacityStatuses.has(freshStatus)) {
          transaction.set(
            capacityRef,
            {
              heldSeats: Math.max(
                0,
                Number(capacitySnapshot.data()?.heldSeats ?? 0) -
                  Number(freshData.partySize ?? 0),
              ),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
        }
        transaction.update(result.reference, {
          status: 'cancelled',
          cancelledAt: FieldValue.serverTimestamp(),
          cancelledBy: 'customer',
          cancellationActorType: 'customer',
          cancellationReason: 'customer_request',
          cancellationReasonLabel: 'Solicitação do cliente',
          cancellationNote: '',
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: 'customer',
        });
        transaction.set(result.database.collection('auditLogs').doc(), {
          reservationId: result.reference.id,
          actorType: 'customer',
          actorId: null,
          action: 'reservation_cancelled',
          fromStatus: freshStatus,
          toStatus: 'cancelled',
          changes: {
            reason: 'customer_request',
            reasonLabel: 'Solicitação do cliente',
          },
          createdAt: FieldValue.serverTimestamp(),
        });
        enqueueReservationEvent(result.database, transaction, {
          eventType: 'reservation_cancelled',
          entityType: 'reservation',
          entityId: result.reference.id,
          whatsapp: String(freshData.whatsapp ?? ''),
          payload: {
            customerName: String(freshData.customerName ?? ''),
            reservationCode: reservationCode(freshData, result.reference.id),
            service: String(freshData.service ?? ''),
            serviceDate: String(freshData.serviceDate ?? ''),
            arrivalTime: String(freshData.arrivalTime ?? ''),
            partySize: Number(freshData.partySize ?? 0),
            fromStatus: freshStatus,
            toStatus: 'cancelled',
          },
          staffNotification: { actorType: 'customer' },
        });
      });
    } catch (error) {
      if (
        error instanceof Error &&
        ['LOCKED', 'NOT_FOUND'].includes(error.message)
      )
        return NextResponse.json(
          {
            error:
              'A reserva mudou ou o prazo encerrou. Consulte novamente ou fale com a equipe.',
          },
          { status: 409 },
        );
      throw error;
    }
  }

  if (action === 'update') {
    const reservation = payload?.reservation;
    if (!isReservationInput(reservation))
      return NextResponse.json(
        { error: 'Revise os dados da reserva.' },
        { status: 400 },
      );
    const nextInstant = reservationInstant(reservation);
    if (!canBook(reservation, settings.minAdvanceHours))
      return NextResponse.json(
        {
          error:
            reservation.service === 'rodizio'
              ? 'As reservas para o rodízio encerram às 18h do dia da visita.'
              : `O almoço exige ${settings.minAdvanceHours} horas de antecedência.`,
        },
        { status: 400 },
      );
    const latest = new Date();
    latest.setMonth(latest.getMonth() + settings.maxBookingMonths);
    if (nextInstant.getTime() > latest.getTime())
      return NextResponse.json(
        {
          error: `O calendário está aberto por ${settings.maxBookingMonths} meses.`,
        },
        { status: 400 },
      );
    const nextKey = `${reservation.serviceDate}_${reservation.service}`;
    const nextWhatsapp = digits(reservation.whatsapp);
    const duplicateKey = createHash('sha256')
      .update(
        `${nextWhatsapp}|${reservation.serviceDate}|${reservation.service}`,
      )
      .digest('hex');
    const duplicateCandidates = await result.database
      .collection('reservations')
      .where('whatsapp', '==', nextWhatsapp)
      .limit(50)
      .get();
    if (
      duplicateCandidates.docs.some((document) => {
        if (document.id === result.reference.id) return false;
        const data = document.data();
        return (
          !data.deletedAt &&
          data.serviceDate === reservation.serviceDate &&
          data.service === reservation.service &&
          !['cancelled', 'no_show', 'completed'].includes(String(data.status))
        );
      })
    )
      return NextResponse.json(
        {
          error:
            'Já existe outra reserva ativa para este WhatsApp, data e serviço.',
          duplicate: true,
        },
        { status: 409 },
      );
    const nextCapacityRef = result.database
      .collection('serviceCapacity')
      .doc(nextKey);
    const nextStatus: ReservationStatus =
      reservation.partySize <= settings.autoApprovalLimit
        ? 'confirmed'
        : 'pending_approval';
    try {
      await result.database.runTransaction(async (transaction) => {
        const reservationSnapshot = await transaction.get(result.reference);
        if (!reservationSnapshot.exists) throw new Error('NOT_FOUND');
        const fresh = reservationSnapshot.data() ?? {};
        const freshStatus = String(
          fresh.status ?? 'confirmed',
        ) as ReservationStatus;
        if (
          fresh.deletedAt ||
          digits(fresh.whatsapp) !== digits(payload?.whatsapp) ||
          ['cancelled', 'completed', 'no_show', 'seated'].includes(
            freshStatus,
          ) ||
          reservationInstant(
            fresh as { serviceDate: string; arrivalTime: string },
          ).getTime() -
            Date.now() <
            CANCELLATION_HOURS * 3_600_000
        )
          throw new Error('LOCKED');
        const previousKey = `${fresh.serviceDate}_${fresh.service}`;
        const previousCapacityRef = result.database
          .collection('serviceCapacity')
          .doc(previousKey);
        const previousCapacitySnapshot =
          await transaction.get(previousCapacityRef);
        const nextCapacitySnapshot =
          previousKey === nextKey
            ? previousCapacitySnapshot
            : await transaction.get(nextCapacityRef);
        const specialDateSnapshot = await transaction.get(
          result.database.collection('specialDates').doc(nextKey),
        );
        const duplicateRef = result.database
          .collection('reservationDedup')
          .doc(duplicateKey);
        const duplicateSnapshot = await transaction.get(duplicateRef);
        const specialDate = specialDateSnapshot.data();
        if (
          specialDate?.isOpen === false ||
          (isMonday(reservation.serviceDate) && specialDate?.isOpen !== true)
        )
          throw new Error('CLOSED_DATE');
        if (specialDate?.bookingPaused === true)
          throw new Error(
            `PAUSED_DATE:${String(specialDate.customerNotice ?? '')}`,
          );
        const allowedTimes =
          Array.isArray(specialDate?.arrivalTimes) &&
          specialDate.arrivalTimes.length
            ? specialDate.arrivalTimes
            : ALLOWED_TIMES[reservation.service];
        const arrivalLimit =
          reservation.service === 'almoco'
            ? settings.lunchArrivalLimit
            : settings.dinnerArrivalLimit;
        const preservesAuthorizedTime =
          Boolean(fresh.arrivalTimeException?.authorizedBy) &&
          reservation.serviceDate === fresh.serviceDate &&
          reservation.service === fresh.service &&
          reservation.arrivalTime === fresh.arrivalTime;
        if (!allowedTimes.includes(reservation.arrivalTime) && !preservesAuthorizedTime)
          throw new Error('INVALID_SPECIAL_TIME');
        if (
          !specialDate?.arrivalTimes?.length &&
          reservation.arrivalTime > arrivalLimit && !preservesAuthorizedTime
        )
          throw new Error(`ARRIVAL_LIMIT:${arrivalLimit}`);
        if (duplicateSnapshot.exists) {
          const duplicateReservationId = String(
            duplicateSnapshot.data()?.reservationId ?? '',
          );
          if (
            duplicateReservationId &&
            duplicateReservationId !== result.reference.id
          ) {
            const duplicateReservation = await transaction.get(
              result.database
                .collection('reservations')
                .doc(duplicateReservationId),
            );
            const duplicateData = duplicateReservation.data();
            if (
              duplicateReservation.exists &&
              !duplicateData?.deletedAt &&
              duplicateData?.whatsapp === nextWhatsapp &&
              duplicateData?.serviceDate === reservation.serviceDate &&
              duplicateData?.service === reservation.service &&
              !['cancelled', 'no_show', 'completed'].includes(
                String(duplicateData?.status),
              )
            )
              throw new Error('DUPLICATE_RESERVATION');
          }
        }
        const effectiveCapacity =
          Number.isInteger(Number(specialDate?.capacityLimit)) &&
          Number(specialDate?.capacityLimit) > 0
            ? Number(specialDate?.capacityLimit)
            : settings.capacityPerService;
        const previousSeats = capacityStatuses.has(freshStatus)
          ? Number(fresh.partySize ?? 0)
          : 0;
        if (previousKey === nextKey) {
          const adjusted = Math.max(
            0,
            Number(previousCapacitySnapshot.data()?.heldSeats ?? 0) -
              previousSeats +
              reservation.partySize,
          );
          if (
            adjusted > effectiveCapacity &&
            adjusted > Number(previousCapacitySnapshot.data()?.heldSeats ?? 0)
          )
            throw new Error('CAPACITY_EXCEEDED');
          transaction.set(
            previousCapacityRef,
            {
              serviceDate: reservation.serviceDate,
              service: reservation.service,
              limit: effectiveCapacity,
              heldSeats: adjusted,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
        } else {
          const nextHeld = Number(nextCapacitySnapshot.data()?.heldSeats ?? 0);
          if (nextHeld + reservation.partySize > effectiveCapacity)
            throw new Error('CAPACITY_EXCEEDED');
          transaction.set(
            previousCapacityRef,
            {
              heldSeats: Math.max(
                0,
                Number(previousCapacitySnapshot.data()?.heldSeats ?? 0) -
                  previousSeats,
              ),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
          transaction.set(
            nextCapacityRef,
            {
              serviceDate: reservation.serviceDate,
              service: reservation.service,
              limit: effectiveCapacity,
              heldSeats: nextHeld + reservation.partySize,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
        }
        const updated = {
          customerName: reservation.customerName.trim(),
          whatsapp: digits(reservation.whatsapp),
          partySize: reservation.partySize,
          service: reservation.service,
          serviceDate: reservation.serviceDate,
          arrivalTime: reservation.arrivalTime,
          notes: reservation.notes?.trim().slice(0, 1000) ?? '',
          reservationCode: createReservationCode(
            digits(reservation.whatsapp),
            reservation.serviceDate,
          ),
          status: nextStatus,
        };
        transaction.update(result.reference, {
          ...updated,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: 'customer',
        });
        transaction.set(duplicateRef, {
          reservationId: result.reference.id,
          whatsapp: nextWhatsapp,
          serviceDate: reservation.serviceDate,
          service: reservation.service,
          updatedAt: FieldValue.serverTimestamp(),
        });
        transaction.set(result.database.collection('auditLogs').doc(), {
          reservationId: result.reference.id,
          actorType: 'customer',
          actorId: null,
          action: 'reservation_updated_by_customer',
          fromStatus: freshStatus,
          toStatus: nextStatus,
          changes: { before: fresh, after: updated },
          createdAt: FieldValue.serverTimestamp(),
        });
        const reservationDetailsChanged =
          String(fresh.customerName ?? '') !== updated.customerName ||
          digits(fresh.whatsapp) !== updated.whatsapp ||
          Number(fresh.partySize ?? 0) !== updated.partySize ||
          String(fresh.service ?? '') !== updated.service ||
          String(fresh.serviceDate ?? '') !== updated.serviceDate ||
          String(fresh.arrivalTime ?? '') !== updated.arrivalTime ||
          String(fresh.notes ?? '') !== updated.notes;
        if (reservationDetailsChanged) {
          enqueueReservationEvent(result.database, transaction, {
            eventType: 'reservation_updated',
            entityType: 'reservation',
            entityId: result.reference.id,
            whatsapp: updated.whatsapp,
            payload: {
              customerName: updated.customerName,
              whatsapp: updated.whatsapp,
              reservationCode: updated.reservationCode,
              lateToleranceMinutes: settings.lateToleranceMinutes,
              service: updated.service,
              serviceDate: updated.serviceDate,
              arrivalTime: updated.arrivalTime,
              partySize: updated.partySize,
              notes: updated.notes,
              fromStatus: freshStatus,
              toStatus: nextStatus,
              previous: {
                customerName: String(fresh.customerName ?? ''),
                whatsapp: String(fresh.whatsapp ?? ''),
                service: String(fresh.service ?? ''),
                serviceDate: String(fresh.serviceDate ?? ''),
                arrivalTime: String(fresh.arrivalTime ?? ''),
                partySize: Number(fresh.partySize ?? 0),
                notes: String(fresh.notes ?? ''),
              },
            },
            staffNotification: { actorType: 'customer' },
          });
        }
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'CAPACITY_EXCEEDED')
        return NextResponse.json(
          { error: 'A cota de reservas deste serviço está completa.' },
          { status: 409 },
        );
      if (error instanceof Error && error.message === 'CLOSED_DATE')
        return NextResponse.json(
          { error: 'O restaurante não recebe reservas nessa data.' },
          { status: 409 },
        );
      if (error instanceof Error && error.message === 'DUPLICATE_RESERVATION')
        return NextResponse.json(
          {
            error:
              'Já existe outra reserva ativa para este WhatsApp, data e serviço.',
            duplicate: true,
          },
          { status: 409 },
        );
      if (error instanceof Error && error.message === 'INVALID_SPECIAL_TIME')
        return NextResponse.json(
          { error: 'O horário escolhido não está disponível nesta data.' },
          { status: 409 },
        );
      if (error instanceof Error && error.message.startsWith('ARRIVAL_LIMIT:'))
        return NextResponse.json(
          {
            error: `O horário máximo de chegada é ${error.message.slice('ARRIVAL_LIMIT:'.length)}.`,
          },
          { status: 400 },
        );
      if (error instanceof Error && error.message.startsWith('PAUSED_DATE:'))
        return NextResponse.json(
          {
            error:
              error.message.slice('PAUSED_DATE:'.length) ||
              'As reservas estão temporariamente suspensas nesta data.',
          },
          { status: 409 },
        );
      if (
        error instanceof Error &&
        ['NOT_FOUND', 'LOCKED'].includes(error.message)
      )
        return NextResponse.json(
          { error: 'Esta reserva não aceita mais alterações.' },
          { status: 409 },
        );
      throw error;
    }
  }

  const updatedSnapshot = await result.reference.get();
  after(() => dispatchReservationPush(result.database, result.reference.id));
  return NextResponse.json({
    reservation: serializeReservation(
      result.reference.id,
      updatedSnapshot.data() ?? {},
      CANCELLATION_HOURS,
      settings.lateToleranceMinutes,
      settings.restaurantWhatsapp,
    ),
  });
}

export async function DELETE(request: Request) {
  const payload = await request.json().catch(() => null);
  const result = await findReservation(
    payload?.code,
    payload?.whatsapp,
    payload?.lookupId,
  );
  if (result.error) return lookupError(result.error);
  try {
    await deleteReservation(result.database, result.reference.id, {
      type: 'customer',
      id: null,
      whatsapp: digits(payload.whatsapp),
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'DEADLINE')
      return NextResponse.json(
        {
          error:
            'A exclusão pelo site encerra 24 horas antes. Fale com a equipe pelo WhatsApp.',
        },
        { status: 409 },
      );
    if (error instanceof Error && error.message === 'NOT_FOUND')
      return lookupError('NOT_FOUND');
    throw error;
  }
  after(() => dispatchReservationPush(result.database, result.reference.id));
  return NextResponse.json({ ok: true });
}
