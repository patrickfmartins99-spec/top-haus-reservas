import assert from 'node:assert/strict';
import test from 'node:test';
import { customerMessage, shouldSendCustomerWhatsApp } from '../lib/whatsapp.ts';

const reservation = {
  customerName: 'Patrick', serviceDate: '2026-12-12', arrivalTime: '19:00',
  service: 'rodizio', partySize: 4, reservationCode: '7465121226',
};

test('only meaningful customer actions create immediate WhatsApp messages', () => {
  for (const event of ['waitlist_created', 'waitlist_updated', 'waitlist_seated',
    'waitlist_removed', 'reservation_seated', 'reservation_presence_confirmed',
    'reservation_completed'])
    assert.equal(shouldSendCustomerWhatsApp(event, reservation), false, event);
  for (const event of ['reservation_confirmed', 'reservation_pending_approval',
    'reservation_approved', 'reservation_cancelled', 'waitlist_called'])
    assert.equal(shouldSendCustomerWhatsApp(event, reservation), true, event);
  assert.equal(shouldSendCustomerWhatsApp('reservation_updated', {
    ...reservation, previous: { ...reservation, notes: '' }, notes: 'Aniversário',
  }), false);
  assert.equal(shouldSendCustomerWhatsApp('reservation_updated', {
    ...reservation, previous: { ...reservation, partySize: 3 },
  }), true);
});

test('approval request is short; approval has full details; update only shows changes', () => {
  const pending = customerMessage('reservation_pending_approval', reservation);
  assert.match(pending, /ainda não está confirmada/);
  assert.doesNotMatch(pending, /7465121226|19:00|12\/12\/2026/);
  const approved = customerMessage('reservation_approved', reservation);
  assert.match(approved, /7465121226/);
  assert.match(approved, /12\/12\/2026/);
  const updated = customerMessage('reservation_updated', {
    ...reservation, previous: { ...reservation, partySize: 2 },
  });
  assert.match(updated, /Pessoas: 2 → \*4\*/);
  assert.doesNotMatch(updated, /Código|Chegada:/);
});

test('confirmation and approval acknowledge observations without exposing the internal authorizer', () => {
  const data = { ...reservation, notes: 'Aniversário, mesa perto da janela', arrivalTimeAuthorizedBy: 'Gerente' };
  for (const event of ['reservation_confirmed', 'reservation_approved']) {
    const message = customerMessage(event, data);
    assert.match(message, /Observação recebida/);
    assert.match(message, /Aniversário, mesa perto da janela/);
    assert.doesNotMatch(message, /Gerente/);
  }
  assert.doesNotMatch(customerMessage('reservation_pending_approval', data), /Aniversário/);
});

test('experience check-in varies by reservation and length of wait', () => {
  const data = { customerName: 'Patrick', reviewUrl: 'https://reservas-tophaus.netlify.app/avaliar' };
  const booked = customerMessage('reservation_experience', data);
  const shortWait = customerMessage('waitlist_experience', { ...data, waitMinutes: 12 });
  const longWait = customerMessage('waitlist_experience', { ...data, waitMinutes: 45 });
  assert.match(booked, /Passando para saber como está sendo a \*experiência de vocês\*/);
  assert.doesNotMatch(booked, /decidiram esperar/);
  assert.match(shortWait, /decidiram esperar/);
  assert.match(longWait, /desculpas pela demora/);
  assert.match(longWait, /reservas-tophaus.netlify.app\/avaliar/);
  for (const message of [booked, shortWait, longWait]) {
    assert.equal((message.match(/experiência/gi) ?? []).length, 1);
    assert.doesNotMatch(message, /bombom|sincera|QR code/);
  }
});
