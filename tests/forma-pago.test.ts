import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PaymentError, dueDate, normalizeInvoicePayment, paymentLabel, sriPayment } from '../src/lib/invoice-payment';

describe('forma de pago de la factura', () => {
  it('contado por defecto; códigos SRI por medio', () => {
    assert.deepEqual(normalizeInvoicePayment({ condicionPago: 'contado', medioPago: 'efectivo' }), { condicion: 'contado', medio: 'efectivo', plazoDias: null });
    assert.equal(sriPayment({ condicion: 'contado', medio: 'efectivo', plazoDias: null }).formaPago, '01');
    assert.equal(sriPayment({ condicion: 'contado', medio: 'tarjeta_debito', plazoDias: null }).formaPago, '16');
    assert.equal(sriPayment({ condicion: 'contado', medio: 'tarjeta_credito', plazoDias: null }).formaPago, '19');
    assert.equal(sriPayment({ condicion: 'contado', medio: 'transferencia', plazoDias: null }).formaPago, '20');
    assert.equal(sriPayment({ condicion: 'contado', medio: 'cheque', plazoDias: null }).formaPago, '20');
  });

  it('crédito: plazo obligatorio entre 1 y 365 días, vencimiento y XML', () => {
    const pago = normalizeInvoicePayment({ condicionPago: 'credito', medioPago: 'transferencia', plazoDias: 45 });
    assert.equal(paymentLabel(pago), 'Crédito 45 días · Transferencia');
    assert.deepEqual(sriPayment(pago), { formaPago: '20', plazo: 45, unidadTiempo: 'dias' });
    assert.equal(dueDate('2026-12-04', pago), '2027-01-18');
    assert.throws(() => normalizeInvoicePayment({ condicionPago: 'credito', plazoDias: 0 }), PaymentError);
    assert.throws(() => normalizeInvoicePayment({ condicionPago: 'credito', plazoDias: 500 }), PaymentError);
    assert.throws(() => normalizeInvoicePayment({ condicionPago: 'credito', plazoDias: 2.5 }), PaymentError);
  });

  it('acepta los valores antiguos sin romper datos previos', () => {
    assert.equal(normalizeInvoicePayment({ formaPago: 'credito' }).condicion, 'credito');
    assert.equal(normalizeInvoicePayment({ formaPago: 'SIN UTILIZACION DEL SISTEMA FINANCIERO' }).medio, 'efectivo');
    assert.equal(sriPayment(undefined, 'SIN UTILIZACION DEL SISTEMA FINANCIERO').formaPago, '01');
    assert.equal(sriPayment(undefined, 'CON UTILIZACION DEL SISTEMA FINANCIERO').formaPago, '20');
  });
});
