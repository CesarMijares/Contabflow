import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { CREDIT_NOTE_COUNTER, formatCreditNoteNumber, reserveCounter } from '@/lib/document-counter';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  NC_MOTIVOS_CON_DEVOLUCION,
  assertReturnQuantities,
  assertInvoiceCreditable,
  assertWithinInvoiceTotal,
  creditNoteMotivoSri,
  creditNoteTotals,
  creditedCents,
  normalizeCreditNoteLines,
} from '@/lib/credit-note';
import { matchInvoicePresentation } from '@/lib/presentations';
import { HttpError } from '@/lib/http-error';

const clean = (value: unknown) => String(value ?? '').trim();

/**
 * Crea una nota de crédito en borrador sobre una factura AUTORIZADA.
 * El envío al SRI se hace después con /api/notas-credito/[notaId]/emitir.
 */
export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const body = await request.json();
    const companyId = clean(body.companyId);
    const facturaId = clean(body.facturaId);
    const motivo = clean(body.motivo);
    const concepto = clean(body.concepto);

    if (!companyId || !facturaId) {
      return NextResponse.json({ error: 'Elige la factura que modifica la nota de crédito.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite crear notas de credito.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Notas de credito', 'crear notas de credito');

    const motivoSri = creditNoteMotivoSri(motivo, concepto);
    const pedidas = normalizeCreditNoteLines(body.items);
    const totales = creditNoteTotals(pedidas);
    if (totales.total <= 0) {
      return NextResponse.json({ error: 'El valor de la nota de crédito debe ser mayor que 0.' }, { status: 400 });
    }

    const fechaEmision = /^\d{4}-\d{2}-\d{2}$/.test(clean(body.fecha)) ? clean(body.fecha) : hoyEcuador();
    const companyRef = adminDb.collection('companies').doc(companyId);
    const facturaRef = companyRef.collection('facturas').doc(facturaId);
    const notaRef = companyRef.collection('notasCredito').doc();
    const year = fechaEmision.slice(0, 4);

    const numero = await adminDb.runTransaction(async (tx) => {
      // Lecturas primero (regla de Firestore).
      const facturaSnap = await tx.get(facturaRef);
      const factura = facturaSnap.data();
      assertInvoiceCreditable(factura);
      const forma = matchInvoicePresentation(pedidas, factura!.items);
      if ('error' in forma) throw new HttpError(forma.error, 400, 'NC_PRESENTACION');
      const items = forma.lines;
      const acreditado = await creditedCents(tx, companyRef, facturaId);
      const devuelveInventario = NC_MOTIVOS_CON_DEVOLUCION.includes(motivo);
      if (devuelveInventario) {
        await assertReturnQuantities(tx, companyRef, factura!, facturaId, items);
      }
      const clienteSnap = factura!.clienteId
        ? await tx.get(companyRef.collection('clientes').doc(String(factura!.clienteId)))
        : null;
      const counter = await reserveCounter(tx, companyRef, CREDIT_NOTE_COUNTER);

      assertWithinInvoiceTotal(factura!.total, acreditado, totales.total);
      if (fechaEmision < clean(factura!.fechaEmision).slice(0, 10)) {
        throw Object.assign(new Error('La nota de crédito no puede tener fecha anterior a la factura.'), {
          status: 400,
        });
      }

      const cliente = clienteSnap?.data() ?? {};
      const numero = formatCreditNoteNumber(counter.value, year);
      counter.commit();
      tx.set(notaRef, {
        numero,
        fecha: new Date(`${fechaEmision}T12:00:00-05:00`),
        fechaEmision,
        facturaId,
        facturaRelacionada: clean(factura!.numero),
        docModificado: {
          numero: clean(factura!.numero),
          fechaEmision: clean(factura!.fechaEmision).slice(0, 10),
          claveAcceso: clean(factura!.claveAcceso),
        },
        clienteId: clean(factura!.clienteId) || null,
        clienteNombre: clean(factura!.clienteNombre),
        clienteIdentificacion: clean(factura!.clienteIdentificacion),
        clienteEmail: clean(cliente.email) || clean(factura!.clienteEmail),
        motivo,
        concepto,
        motivoSri,
        items,
        // En devolución/anulación, al autorizarse regresa al inventario lo devuelto.
        devuelveInventario,
        inventarioDevuelto: false,
        subtotal: totales.subtotal,
        descuentoTotal: totales.descuentoTotal,
        baseImponible: totales.subtotal,
        ivaTotal: totales.ivaTotal,
        total: totales.total,
        estado: 'borrador',
        estadoSRI: 'No enviado',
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
      description: `Creo la nota de credito ${numero} por ${totales.total.toFixed(2)} sobre la factura ${facturaId}.`,
    });

    return NextResponse.json({ success: true, notaId: notaRef.id, numero, total: totales.total });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if (error?.status === 400 || error?.status === 404) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo crear la nota de credito.') },
      { status: 500 }
    );
  }
}
