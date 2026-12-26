export function normalizeWhatsApp(value: string) {
  const digits = value.replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export function buildWhatsAppUrl(phone: string, message: string) {
  const normalized = normalizeWhatsApp(phone);
  if (normalized.length < 12) return '';
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export const messageTitles: Record<string, string> = {
  reservation_confirmed: 'Reserva confirmada',
  reservation_pending_approval: 'Solicitação recebida',
  reservation_approved: 'Reserva aprovada',
  reservation_updated: 'Reserva alterada',
  reservation_cancelled: 'Reserva cancelada',
  reservation_presence_confirmed: 'Presença confirmada',
  reservation_no_show: 'Reserva encerrada por ausência',
  reservation_seated: 'Boas-vindas ao Top Haus',
  reservation_completed: 'Obrigado pela visita',
  waitlist_created: 'Entrada na fila',
  waitlist_updated: 'Dados da fila atualizados',
  waitlist_called: 'Sua mesa está disponível',
  waitlist_seated: 'Boas-vindas ao Top Haus',
  waitlist_removed: 'Saída da fila',
  reservation_experience: 'Como está a experiência?',
  waitlist_experience: 'Como está a experiência?',
};

export type MessageData = {
  customerName?: string;
  serviceDate?: string;
  arrivalTime?: string;
  partySize?: number;
  service?: string;
  reservationCode?: string;
  status?: string;
  toStatus?: string;
  previous?: Record<string, unknown>;
  lateToleranceMinutes?: number;
  reviewUrl?: string;
  notes?: string;
  waitMinutes?: number | null;
};
export const customerMessageEvents = [
  'reservation_confirmed', 'reservation_pending_approval', 'reservation_approved',
  'reservation_updated', 'reservation_cancelled', 'reservation_no_show',
  'waitlist_called', 'reservation_experience', 'waitlist_experience',
] as const;
const customerEvents = new Set<string>(customerMessageEvents);

export function shouldSendCustomerWhatsApp(event: string, payload: Record<string, unknown>) {
  if (!customerEvents.has(event)) return false;
  if (event !== 'reservation_updated') return true;
  const previous = payload.previous as Record<string, unknown> | undefined;
  return !previous || ['serviceDate', 'service', 'arrivalTime', 'partySize', 'customerName']
    .some((key) => textValue(previous[key]) !== textValue(payload[key]));
}
function textValue(value: unknown) {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : '';
}

export function customerMessage(event: string, data: MessageData) {
  const name = data.customerName || 'tudo bem';
  const intro = [
    'reservation_confirmed',
    'reservation_pending_approval',
    'waitlist_called',
    'reservation_experience',
    'waitlist_experience',
  ].includes(event)
    ? ' Aqui é a equipe do Top Haus. 🤎'
    : ' 🤎';
  const hello = `Olá, ${name}!${intro}`;
  const date = data.serviceDate?.split('-').reverse().join('/') ?? '';
  const details = `📅 *${date}* · *${data.service === 'almoco' ? 'Almoço' : 'Rodízio'}*\n🕒 Chegada: *${data.arrivalTime ?? ''}*\n👥 *${data.partySize ?? 1} pessoa(s)*\n🔖 Código: *${data.reservationCode ?? ''}*`;
  const rules = `Tolerância de *${data.lateToleranceMinutes ?? 10} minutos* após o horário combinado. Você pode alterar ou cancelar sua reserva pelo site enquanto ela estiver ativa.`;
  const observation = data.notes?.trim()
    ? `📝 *Observação recebida:* ${data.notes.trim().slice(0, 1000)}\nNossa equipe já recebeu esse pedido.\n\n`
    : '';
  if (event === 'reservation_pending_approval')
    return `${hello}\n\nRecebemos sua *solicitação de reserva*! Como o grupo ultrapassa o limite de aprovação automática, nossa equipe vai conferir a disponibilidade. A reserva *ainda não está confirmada*. Avisaremos você assim que a análise terminar. 🤎`;
  if (event === 'reservation_confirmed' || event === 'reservation_approved')
    return `${hello}\n\n${event === 'reservation_approved' ? '*Sua reserva foi aprovada!*' : '*Sua reserva está confirmada!*'} Vai ser um prazer receber vocês.\n\n${details}\n\n${observation}${rules}\n\nAté breve!`;
  if (event === 'reservation_cancelled')
    return `${hello}\n\nSua reserva de *${date}* *foi cancelada*. Sentimos muito por não receber vocês desta vez. Se precisar de ajuda, responda esta mensagem. Esperamos vocês em outra oportunidade! 🤎`;
  if (event === 'reservation_updated') {
    const labels: Record<string, string> = {
      serviceDate: 'Data',
      service: 'Serviço',
      arrivalTime: 'Chegada',
      partySize: 'Pessoas',
      customerName: 'Responsável',
    };
    const format = (key: string, value: unknown) =>
      key === 'serviceDate'
        ? textValue(value).split('-').reverse().join('/')
        : key === 'service'
          ? value === 'almoco'
            ? 'Almoço'
            : 'Rodízio'
          : textValue(value);
    const changes = Object.entries(labels)
      .filter(
        ([key]) =>
          data.previous &&
          textValue(data.previous[key]) !==
            textValue(data[key as keyof MessageData]),
      )
      .map(
        ([key, label]) =>
          `• ${label}: ${format(key, data.previous![key])} → *${format(key, data[key as keyof MessageData])}*`,
      )
      .join('\n');
    const pending = (data.toStatus ?? data.status) === 'pending_approval';
    return `${hello}\n\n*Atualizamos sua reserva.*${changes ? `\n\n${changes}` : ''}\n\n${pending ? '*Aguarde a aprovação da equipe; a reserva ainda não está confirmada.*' : 'Confira se ficou tudo como combinado. Se precisar de ajuda, estamos por aqui!'} 🤎`;
  }
  if (event === 'reservation_presence_confirmed')
    return `${hello}\n\n*Presença confirmada!* Obrigado por avisar. Estamos esperando vocês!\n\n${details}\n\nLembre-se da tolerância de *${data.lateToleranceMinutes ?? 10} minutos*. Até breve!`;
  if (event === 'reservation_no_show')
    return `${hello}\n\nSua reserva de *${date}* foi *encerrada por ausência* após o horário de chegada. Sentimos falta de vocês! Se ainda estiverem a caminho, fale com a equipe para conferirmos a disponibilidade.`;
  if (event === 'waitlist_created')
    return `${hello}\n\nVocês já estão na *fila de espera para ${data.partySize ?? 1} pessoa(s)*. Obrigado pela paciência!\n\nFiquem por perto e de olho neste WhatsApp: chamaremos assim que houver uma mesa para o grupo. Se precisarem sair ou alterar os dados, avisem a recepção. Até breve!`;
  if (event === 'waitlist_called')
    return `${hello}\n\n*Chegou a vez de vocês!* 🎉 A mesa está disponível. Venham à *recepção* e informem o nome da lista. Vamos aguardá-los por *3 minutos a partir desta chamada*. Até já!`;
  if (event === 'reservation_experience' || event === 'waitlist_experience') {
    const fromWaitlist = event === 'waitlist_experience';
    const waitedLong = data.waitMinutes !== null && data.waitMinutes !== undefined && data.waitMinutes >= 30;
    const opening = fromWaitlist
      ? waitedLong
        ? `Oi, ${name}! Pedimos desculpas pela demora e agradecemos por terem esperado para estar com a gente. 🤎`
        : `Oi, ${name}! Que bom que vocês decidiram esperar para estar com a gente. 🤎`
      : `Oi, ${name}! Aqui é a equipe do Top Haus. Que bom ter vocês com a gente hoje. 🤎`;
    const question = fromWaitlist
      ? 'Passando para saber como está sendo a *experiência de vocês* agora que já se acomodaram: estão sendo bem atendidos? Bem servidos? Tem algo que possamos fazer para deixar esse momento ainda melhor?'
      : 'Passando para saber como está sendo a *experiência de vocês*: estão sendo bem atendidos? Bem servidos? Tem algo que possamos fazer para deixar esse momento ainda melhor?';
    const care = fromWaitlist
      ? 'Podem nos contar por aqui. Estamos por perto e queremos cuidar de vocês.'
      : 'Podem nos contar por aqui. Estamos por perto e queremos cuidar de vocês enquanto aproveitam a casa.';
    return `${opening}\n\n${question}\n\n${care}\n\nSe quiserem nos deixar uma *avaliação no Google*, vamos adorar ler: ${data.reviewUrl ?? ''}`;
  }
  if (event === 'waitlist_updated')
    return `${hello}\n\n*Atualizamos os dados da fila:* ${name}, grupo de *${data.partySize ?? 1} pessoa(s)*.\n\nFiquem por perto: chamaremos por aqui quando houver uma mesa para vocês. Obrigado por nos avisar!`;
  if (event === 'waitlist_removed')
    return `${hello}\n\nSeu nome *foi retirado da fila de espera*. Agradecemos pela paciência e sentimos muito por não receber vocês desta vez.\n\nSe não era o esperado, procurem a recepção. Esperamos vocês em outra oportunidade!`;
  if (event === 'reservation_completed')
    return `${hello}\n\n*Obrigado pela visita!* Foi um prazer receber vocês no Top Haus. Esperamos que tenham aproveitado!\n\nSe quiserem contar como foi a experiência, estamos por aqui. Até a próxima!`;
  return `${hello}\n\n*Sejam bem-vindos ao Top Haus!* A chegada de vocês foi registrada. Nossa equipe está à disposição. Aproveitem a visita!`;
}

export function reservationMessage(reservation: MessageData & { id: string }) {
  const event =
    reservation.status === 'cancelled'
      ? 'reservation_cancelled'
      : reservation.status === 'pending_approval'
        ? 'reservation_pending_approval'
        : reservation.status === 'no_show'
          ? 'reservation_no_show'
          : reservation.status === 'completed'
            ? 'reservation_completed'
            : reservation.status === 'seated'
              ? 'reservation_seated'
              : reservation.status === 'presence_confirmed'
                ? 'reservation_presence_confirmed'
                : 'reservation_confirmed';
  return customerMessage(event, {
    ...reservation,
    reservationCode: reservation.reservationCode || reservation.id,
  });
}
