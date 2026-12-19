import {
  AggregateField,
  FieldValue,
  Timestamp,
  type DocumentSnapshot,
} from 'firebase-admin/firestore';
import { after, NextResponse } from 'next/server';

import { requireStaff } from '@/lib/auth/staff-request';
import {
  creationDocumentId,
  creationPayloadHash,
  validCreationRequestKey,
} from '@/lib/domain/creation-request';
import { getAdminDatabase } from '@/lib/firebase/admin';
import {
  enqueueStaffNotification,
  dispatchStaffNotifications,
} from '@/lib/firebase/staff-push';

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

function serializeEntry(document: DocumentSnapshot) {
  const data = document.data() ?? {};
  return {
    id: document.id,
    customerName: String(data.customerName ?? ''),
    whatsapp: String(data.whatsapp ?? ''),
    partySize: Number(data.partySize ?? 0),
    status: String(data.status ?? 'waiting'),
    revision: Number(data.revision ?? 0),
    enteredAt: serializeTimestamp(data.enteredAt),
    calledAt: serializeTimestamp(data.calledAt),
    seatedAt: serializeTimestamp(data.seatedAt),
    removedAt: serializeTimestamp(data.removedAt),
    noShowAt: serializeTimestamp(data.noShowAt),
    endedAt: serializeTimestamp(data.endedAt),
    exitReason: String(data.exitReason ?? ''),
    exitReasonLabel: String(data.exitReasonLabel ?? ''),
    exitNote: String(data.exitNote ?? ''),
  };
}

const HISTORY_PAGE_SIZE = 100;

function validHistoryDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value;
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

  const search = new URL(request.url).searchParams;
  const activeOnly = search.get('ativas') === '1';
  const id = search.get('id');
  const historyDate = search.get('data');
  const cursorId = search.get('cursor');
  if (historyDate !== null) {
    if (!validHistoryDate(historyDate) ||
      (cursorId !== null && !/^[A-Za-z0-9_-]{1,160}$/.test(cursorId)))
      return NextResponse.json(
        { error: 'Data ou continuação do histórico inválida.' },
        { status: 400 },
      );

    const start = Timestamp.fromDate(new Date(`${historyDate}T00:00:00-03:00`));
    const nextDay = new Date(`${historyDate}T12:00:00Z`);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    const endDate = nextDay.toISOString().slice(0, 10);
    const end = Timestamp.fromDate(new Date(`${endDate}T00:00:00-03:00`));
    const collection = database.collection('waitlist');
    const dayQuery = collection
      .where('enteredAt', '>=', start)
      .where('enteredAt', '<', end);

    try {
      let pageQuery = dayQuery.orderBy('enteredAt', 'desc');
      if (cursorId) {
        const cursor = await collection.doc(cursorId).get();
        const enteredAt = cursor.data()?.enteredAt;
        if (!cursor.exists || !enteredAt ||
          enteredAt.toMillis() < start.toMillis() ||
          enteredAt.toMillis() >= end.toMillis())
          return NextResponse.json(
            { error: 'Continuação do histórico inválida.' },
            { status: 400 },
          );
        pageQuery = pageQuery.startAfter(cursor);
      }

      const [pageResult, totalsResult, calledResult, seatedResult] = await Promise.allSettled([
        pageQuery.limit(HISTORY_PAGE_SIZE + 1).get(),
        cursorId ? Promise.resolve(null) : dayQuery.aggregate({
          groups: AggregateField.count(),
          people: AggregateField.sum('partySize'),
        }).get(),
        cursorId ? Promise.resolve(null) : collection
          .where('calledAt', '>=', start)
          .where('calledAt', '<', end)
          .count().get(),
        cursorId ? Promise.resolve(null) : collection
          .where('seatedAt', '>=', start)
          .where('seatedAt', '<', end)
          .count().get(),
      ]);
      if (pageResult.status === 'rejected') throw pageResult.reason;
      const page = pageResult.value;
      const hasMore = page.docs.length > HISTORY_PAGE_SIZE;
      const documents = page.docs.slice(0, HISTORY_PAGE_SIZE);
      const summary = totalsResult.status === 'fulfilled' && totalsResult.value &&
        calledResult.status === 'fulfilled' && calledResult.value &&
        seatedResult.status === 'fulfilled' && seatedResult.value
        ? {
            groups: Number(totalsResult.value.data().groups ?? 0),
            people: Number(totalsResult.value.data().people ?? 0),
            called: Number(calledResult.value.data().count ?? 0),
            seated: Number(seatedResult.value.data().count ?? 0),
          }
        : null;
      return NextResponse.json({
        entries: documents.map(serializeEntry),
        nextCursor: hasMore ? documents.at(-1)?.id : null,
        summary,
      }, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
      console.error('Falha ao consultar histórico da fila:', error);
      return NextResponse.json(
        { error: 'Não foi possível carregar o histórico da fila.' },
        { status: 503 },
      );
    }
  }
  if (id !== null && !/^[A-Za-z0-9_-]{1,160}$/.test(id))
    return NextResponse.json(
      { error: 'Cliente da fila inválido.' },
      { status: 400 },
    );
  const single = id
    ? await database.collection('waitlist').doc(id).get()
    : null;
  const snapshot = single
    ? { docs: single.exists ? [single] : [] }
    : activeOnly
      ? await database
          .collection('waitlist')
          .where('status', 'in', ['waiting', 'called'])
          .limit(100)
          .get()
      : await database
          .collection('waitlist')
          .orderBy('enteredAt', 'asc')
          .limit(200)
          .get();
  const entries = snapshot.docs.map(serializeEntry);
  entries.sort((first, second) =>
    String(first.enteredAt ?? '').localeCompare(String(second.enteredAt ?? '')),
  );

  return NextResponse.json({ entries });
}

export async function POST(request: Request) {
  const context = await requireStaff(request);
  if (!context)
    return NextResponse.json(
      { error: 'Acesso restrito à equipe.' },
      { status: 403 },
    );

  const payload = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const customerName =
    typeof payload?.customerName === 'string'
      ? payload.customerName.trim()
      : '';
  const whatsapp =
    typeof payload?.whatsapp === 'string'
      ? payload.whatsapp.replace(/\D/g, '')
      : '';
  const partySize = Number(payload?.partySize);
  const requestKey = payload?.requestKey;

  if (
    customerName.length < 2 ||
    whatsapp.length < 10 ||
    !Number.isInteger(partySize) ||
    partySize < 1
  ) {
    return NextResponse.json(
      { error: 'Preencha nome, WhatsApp e quantidade de pessoas.' },
      { status: 400 },
    );
  }
  if (requestKey !== undefined && !validCreationRequestKey(requestKey))
    return NextResponse.json(
      { error: 'Identificação da tentativa inválida.' },
      { status: 400 },
    );

  const database = getAdminDatabase();
  if (!database)
    return NextResponse.json(
      { error: 'Firebase não configurado.' },
      { status: 503 },
    );

  const actorId = context.decodedToken.uid;
  const requestHash = requestKey
    ? creationPayloadHash({ actorId, customerName, whatsapp, partySize })
    : null;
  const entryRef = requestKey
    ? database
        .collection('waitlist')
        .doc(creationDocumentId('waitlist', requestKey, actorId))
    : database.collection('waitlist').doc();
  const notificationId = database.collection('staffNotifications').doc().id;
  try {
    const result = await database.runTransaction(async (transaction) => {
      if (requestHash) {
        const existing = await transaction.get(entryRef);
        if (existing.exists) {
          if (existing.data()?.creationRequestHash !== requestHash)
            return { conflict: true };
          return { replayed: true };
        }
      }
      transaction.set(entryRef, {
        customerName,
        whatsapp,
        partySize,
        ...(requestHash ? { creationRequestHash: requestHash } : {}),
        status: 'waiting',
        revision: 0,
        enteredAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        createdBy: actorId,
      });
      transaction.set(database.collection('auditLogs').doc(), {
        waitlistId: entryRef.id,
        actorType: 'staff',
        actorId,
        action: 'waitlist_created',
        changes: { customerName, partySize },
        createdAt: FieldValue.serverTimestamp(),
      });
      enqueueStaffNotification(database, transaction, {
        id: notificationId,
        eventType: 'waitlist_created',
        entityId: entryRef.id,
        entityType: 'waitlist',
        payload: { customerName, partySize },
        actor: {
          type: 'staff',
          name: context.user?.displayName ?? context.decodedToken.name,
        },
      });
      return { replayed: false };
    });
    if ('conflict' in result)
      return NextResponse.json(
        { error: 'Esta tentativa já foi usada com outros dados.' },
        { status: 409 },
      );
    if (!result.replayed) after(() => dispatchStaffNotifications(database));
    return NextResponse.json(
      { id: entryRef.id, replayed: result.replayed },
      { status: result.replayed ? 200 : 201 },
    );
  } catch {
    return NextResponse.json(
      {
        error:
          'Não foi possível confirmar a inclusão. Repita a tentativa sem mudar os dados para conferir se ela foi salva.',
      },
      { status: 503 },
    );
  }
}
