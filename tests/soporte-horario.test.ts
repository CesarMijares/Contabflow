/** Canal de soporte (ítem 55): plazos en horas hábiles, feriados, prioridad propuesta y WhatsApp. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addBusinessMinutes,
  businessMinutesBetween,
  formatBusinessMinutes,
  formatSupportTime,
  isWithinSupportHours,
  nextSupportOpening,
} from '../src/lib/support-hours';
import { proposePriority, supportContact, whatsappLink, whatsappMessage, SUPPORT_PRIORITIES, parseImpactAnswers, formatTicketNumber } from '../src/lib/support';

/** Hora de Ecuador → Date (UTC-5). */
const ec = (s: string) => new Date(`${s}:00-05:00`);
const iso = (d: Date) => new Date(d.getTime() - 5 * 3600_000).toISOString().slice(0, 16);

test('el ejemplo publicado: «Alta» el viernes a las 17:00 vence el lunes a las 12:00', () => {
  assert.equal(iso(addBusinessMinutes(ec('2026-12-11T17:00'), SUPPORT_PRIORITIES.high.responseMinutes)), '2026-12-14T12:00');
});

test('dentro del día y justo al cierre', () => {
  assert.equal(iso(addBusinessMinutes(ec('2026-12-14T09:00'), 60)), '2026-12-14T10:00');
  assert.equal(iso(addBusinessMinutes(ec('2026-12-14T16:30'), 60)), '2026-12-14T17:30');
  assert.equal(iso(addBusinessMinutes(ec('2026-12-14T16:31'), 60)), '2026-12-15T08:31');
});

test('fuera de horario empieza a contar en la siguiente apertura', () => {
  assert.equal(iso(addBusinessMinutes(ec('2026-12-11T22:00'), 60)), '2026-12-14T09:30', 'viernes de noche → lunes');
  assert.equal(iso(addBusinessMinutes(ec('2026-12-14T07:00'), 60)), '2026-12-14T09:30', 'antes de abrir');
  assert.equal(iso(nextSupportOpening(ec('2026-12-12T10:00'))), '2026-12-14T08:30', 'sábado');
  assert.equal(isWithinSupportHours(ec('2026-12-14T08:30')), true);
  assert.equal(isWithinSupportHours(ec('2026-12-14T17:30')), false);
  assert.equal(isWithinSupportHours(ec('2026-12-13T11:00')), false, 'domingo');
});

test('los feriados no cuentan: Navidad 2026 y el Carnaval de 2027', () => {
  // Jueves 24 a las 17:00, crítica (1 h): media hora el jueves; el viernes 25 es feriado; lunes 28 a las 9:00.
  assert.equal(iso(addBusinessMinutes(ec('2026-12-24T17:00'), 60)), '2026-12-28T09:00');
  // Viernes 5 de febrero de 2027, normal (1 día): lunes 8 y martes 9 son Carnaval → miércoles 10.
  assert.equal(iso(addBusinessMinutes(ec('2027-02-05T10:00'), 540)), '2027-02-10T10:00');
});

test('minutos hábiles entre dos fechas', () => {
  assert.equal(businessMinutesBetween(ec('2026-12-11T17:00'), ec('2026-12-14T09:00')), 60);
  assert.equal(businessMinutesBetween(ec('2026-12-14T10:00'), ec('2026-12-14T09:00')), 0);
  assert.equal(businessMinutesBetween(ec('2026-12-14T08:30'), ec('2026-12-15T08:30')), 540);
});

test('textos: plazos y fechas', () => {
  assert.equal(formatBusinessMinutes(60), '1 hora hábil');
  assert.equal(formatBusinessMinutes(240), '4 horas hábiles');
  assert.equal(formatBusinessMinutes(540), '1 día hábil');
  assert.equal(formatBusinessMinutes(1080), '2 días hábiles');
  assert.equal(formatBusinessMinutes(190), '3 h 10 min');
  assert.equal(formatSupportTime(ec('2026-12-14T11:40'), ec('2026-12-11T16:40')), 'lunes 14 dic, 11:40');
  assert.equal(formatSupportTime(ec('2026-12-11T17:25'), ec('2026-12-11T16:40')), 'hoy 17:25');
});

test('prioridad propuesta por las tres preguntas', () => {
  assert.equal(proposePriority({ bloqueo: 'bloqueado', plazo: true, todos: false }), 'critical');
  assert.equal(proposePriority({ bloqueo: 'bloqueado', plazo: false, todos: true }), 'critical');
  assert.equal(proposePriority({ bloqueo: 'bloqueado', plazo: false, todos: false }), 'high');
  assert.equal(proposePriority({ bloqueo: 'alternativa', plazo: true, todos: false }), 'high');
  assert.equal(proposePriority({ bloqueo: 'alternativa', plazo: false, todos: true }), 'normal');
  assert.equal(proposePriority({ bloqueo: 'normal', plazo: false, todos: false }), 'low');
  assert.equal(proposePriority({ bloqueo: 'normal', plazo: true, todos: false }), 'normal');
  assert.equal(parseImpactAnswers({ bloqueo: 'otro' }), null);
  assert.deepEqual(parseImpactAnswers({ bloqueo: 'normal', plazo: 'sí' }), { bloqueo: 'normal', plazo: false, todos: false });
});

test('correo y WhatsApp de soporte', () => {
  assert.deepEqual(supportContact({}), { email: 'soporte@iatalenthub.com', whatsapp: '' });
  assert.deepEqual(supportContact({ NEXT_PUBLIC_SUPPORT_EMAIL: 'soporte@contabflow.com', NEXT_PUBLIC_SUPPORT_WHATSAPP: '+593 99 123 4567' }), { email: 'soporte@contabflow.com', whatsapp: '593991234567' });
  assert.equal(whatsappLink('', 'hola'), '', 'sin número no hay botón');
  const link = whatsappLink('593991234567', whatsappMessage({ empresa: 'Comercial A', ruc: '1790012345001', modulo: 'Facturación' }));
  assert.ok(link.startsWith('https://wa.me/593991234567?text='));
  assert.match(decodeURIComponent(link.split('text=')[1]), /Empresa: Comercial A \(RUC 1790012345001\)\. Módulo: Facturación\./);
  assert.equal(formatTicketNumber(42), 'SOP-0042');
});
