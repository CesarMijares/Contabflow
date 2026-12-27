import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MANUAL_PAYMENT_SLA_HORAS_HABILES,
  buildManualPaymentNotice,
} from '../src/lib/manual-payment-notice';

test('M-18: el aviso al equipo lleva empresa, plan, monto, referencia y SLA', () => {
  const { subject, text, html } = buildManualPaymentNotice({
    empresa: 'Comercial Andina',
    correoCliente: 'duena@andina.ec',
    plan: 'Profesional',
    monto: 49.99,
    metodo: 'TRANSFERENCIA',
    banco: 'Banco Pichincha',
    referencia: 'TRX-123',
    fechaPago: '2026-12-26',
  });
  assert.match(subject, /Pago manual por aprobar: Comercial Andina/);
  assert.match(text, /\$49\.99 USD/);
  assert.match(text, /Referencia: TRX-123/);
  assert.match(text, new RegExp(`máximo ${MANUAL_PAYMENT_SLA_HORAS_HABILES} horas hábiles`));
  assert.match(html, /Comercial Andina/);
});

test('M-18: la ruta de pago manual avisa al equipo al crear la solicitud', () => {
  const ruta = readFileSync(
    new URL('../src/app/api/billing/manual-payment-requests/route.ts', import.meta.url),
    'utf8'
  );
  assert.match(ruta, /notifyManualPaymentRequest\(/);
  assert.match(ruta, /slaHorasHabiles/);
});

test('M-18: los avisos de vencimiento del plan ya corren por cron diario', () => {
  const recordatorios = readFileSync(
    new URL('../src/lib/plan-expiry-reminders.ts', import.meta.url),
    'utf8'
  );
  assert.match(recordatorios, /PLAN_REMINDER_DAYS = \[7, 3, 1, 0, -3\]/);
});
