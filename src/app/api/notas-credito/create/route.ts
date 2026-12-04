import { hoyEcuador } from '@/lib/fecha-ecuador';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { CREDIT_NOTE_COUNTER, formatCreditNoteNumber, reserveCounter } from '@/lib/document-counter';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const clean = (value: unknown) => String(value ?? '').trim();
const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const body = await request.json();
    const companyId = clean(body.companyId);
    const clienteId = clean(body.clienteId);
    const motivo = clean(body.motivo);
    const concepto = clean(body.concepto);
    const estado = clean(body.estado) || 'borrador';
    const items = Array.isArray(body.items) ? body.items : [];

    if (!companyId || !clienteId || !motivo || !concepto || items.length === 0) {
      return NextResponse.json({ error: 'Completa los campos requeridos.' }, { status: 400 });
    }
    if (!['borrador', 'emitida'].includes(estado)) {
      return NextResponse.json({ error: 'Estado de nota de credito no valido.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite crear notas de credito.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Notas de credito', 'crear notas de credito');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const clienteSnap = await companyRef.collection('clientes').doc(clienteId).get();
    if (!clienteSnap.exists) {
      return NextResponse.json({ error: 'Cliente no encontrado.' }, { status: 404 });
    }

    const year = hoyEcuador().slice(0, 4);
    const cliente = clienteSnap.data() || {};
    const fecha = clean(body.fecha) ? new Date(clean(body.fecha)) : new Date();
    const normalizedItems = items.map((item: any) => ({
      descripcion: clean(item.descripcion),
      cantidad: numberValue(item.cantidad),
      precioUnitario: numberValue(item.precioUnitario),
      descuento: numberValue(item.descuento),
      iva: numberValue(item.iva),
      total: numberValue(item.total),
    }));

    const notaRef = companyRef.collection('notasCredito').doc();
    const numero = await adminDb.runTransaction(async (tx) => {
      const counter = await reserveCounter(tx, companyRef, CREDIT_NOTE_COUNTER);
      const numero = formatCreditNoteNumber(counter.value, year);
      counter.commit();
      tx.set(notaRef, {
        numero,
        fecha,
        clienteId,
        clienteNombre: clean(cliente.nombre),
        clienteIdentificacion: clean(cliente.identificacion || cliente.ruc),
        facturaRelacionada: clean(body.facturaRelacionada) || null,
        concepto,
        motivo,
        items: normalizedItems,
        subtotal: numberValue(body.subtotal),
        descuentoTotal: numberValue(body.descuentoTotal),
        baseImponible: numberValue(body.baseImponible),
        ivaTotal: numberValue(body.ivaTotal),
        total: numberValue(body.total),
        estado,
        notas: clean(body.notas),
        companyId,
        createdBy: decoded.uid,
        createdAt: FieldValue.serverTimestamp(),
      });
      return numero;
    });

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'CREAR',
      module: 'Notas de credito',
      description: `Creo la nota de credito ${numero} por ${numberValue(body.total).toFixed(2)}.`,
    });

    return NextResponse.json({ success: true, notaId: notaRef.id, numero });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo crear la nota de credito.') },
      { status: 500 }
    );
  }
}
