import { NextRequest, NextResponse } from 'next/server';
import { pageByDate, parsePageParams } from '@/lib/paged-list';
import { FieldValue } from 'firebase-admin/firestore';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { DEBIT_NOTE_COUNTER, formatDebitNoteNumber, reserveCounter } from '@/lib/document-counter';
import { assertInvoiceCreditable } from '@/lib/credit-note';
import { normalizeDebitNoteMotivos, normalizeDebitNoteTarifa } from '@/lib/debit-note';
import { debitNoteTotals } from '@/lib/sri';
import { sriPayment } from '@/lib/invoice-payment';

const clean = (value: unknown) => String(value ?? '').trim();

async function authorize(request: NextRequest, companyId: string) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw new Error('No autorizado.');
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite gestionar notas de débito.');
  await requireCompanyPlan(companyId, 'basic', 'Notas de Débito', 'gestionar notas de débito');
  return decoded;
}

/** Lista las notas de débito con su estado en el SRI. */
export async function GET(request: NextRequest) {
  try {
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    if (!companyId) return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    await authorize(request, companyId);
    // Ítem 48: notas por período (fechaEmision) en páginas de 50.
    const page = await pageByDate(
      adminDb.collection('companies').doc(companyId).collection('notasDebito'),
      'fechaEmision',
      parsePageParams(request.nextUrl.searchParams)
    );
    const snapshot = { docs: page.docs };
    return NextResponse.json({
      nextCursor: page.nextCursor,
      notas: snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          numero: clean(d.numero),
          fechaEmision: clean(d.fechaEmision || d.issueDate),
          facturaId: clean(d.facturaId) || null,
          facturaNumero: clean(d.docModificado?.numero || d.relatedDocument) || null,
          clienteNombre: clean(d.clienteNombre || d.thirdPartyName),
          clienteIdentificacion: clean(d.clienteIdentificacion || d.thirdPartyRuc),
          clienteEmail: clean(d.clienteEmail) || null,
          motivos: Array.isArray(d.motivos) ? d.motivos : [{ razon: clean(d.description), valor: Number(d.base) || 0 }],
          tarifaIva: Number(d.tarifaIva ?? d.ivaRate ?? 0),
          subtotal: Number(d.subtotal ?? d.base ?? 0),
          ivaTotal: Number(d.ivaTotal ?? d.iva ?? 0),
          total: Number(d.total ?? 0),
          estado: clean(d.estado) || 'Borrador',
          estadoSRI: clean(d.estadoSRI) || 'No enviado',
          sriMensajes: Array.isArray(d.sriMensajes) ? d.sriMensajes.slice(0, 5).map(String) : [],
          sriProximoReintento:
            typeof d.sriReintento?.proximo?.toDate === 'function' ? d.sriReintento.proximo.toDate().toISOString() : null,
          correo: d.correo ? { estado: clean(d.correo.estado), destinatario: clean(d.correo.destinatario), detalle: clean(d.correo.detalle) || null } : null,
          accountingStatus: clean(d.accountingStatus) || null,
        };
      }),
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudieron cargar las notas de débito.') }, { status: 500 });
  }
}

/** Crea una nota de débito en borrador sobre una factura AUTORIZADA. */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const companyId = clean(body.companyId);
    const facturaId = clean(body.facturaId);
    if (!companyId) return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    const decoded = await authorize(request, companyId);
    if (!facturaId) {
      return NextResponse.json({ error: 'Elige la factura autorizada a la que se aplica la nota de débito.' }, { status: 400 });
    }

    const motivos = normalizeDebitNoteMotivos(body);
    const tarifaIva = normalizeDebitNoteTarifa(body.tarifaIva ?? body.ivaRate);
    const totales = debitNoteTotals(motivos, tarifaIva);
    const fechaEmision = /^\d{4}-\d{2}-\d{2}$/.test(clean(body.fecha || body.issueDate)) ? clean(body.fecha || body.issueDate) : hoyEcuador();

    const companyRef = adminDb.collection('companies').doc(companyId);
    const facturaRef = companyRef.collection('facturas').doc(facturaId);
    const notaRef = companyRef.collection('notasDebito').doc();

    const numero = await adminDb.runTransaction(async (tx) => {
      const factura = (await tx.get(facturaRef)).data();
      assertInvoiceCreditable(factura);
      const clienteSnap = factura!.clienteId ? await tx.get(companyRef.collection('clientes').doc(String(factura!.clienteId))) : null;
      const counter = await reserveCounter(tx, companyRef, DEBIT_NOTE_COUNTER);
      if (fechaEmision < clean(factura!.fechaEmision).slice(0, 10)) {
        throw Object.assign(new Error('La nota de débito no puede tener fecha anterior a la factura.'), { status: 400 });
      }
      const numero = formatDebitNoteNumber(counter.value, fechaEmision.slice(0, 4));
      counter.commit();
      const descripcion = motivos.map((m) => m.razon).join(' · ');
      tx.set(notaRef, {
        companyId,
        numero,
        fechaEmision,
        facturaId,
        docModificado: {
          numero: clean(factura!.numero),
          fechaEmision: clean(factura!.fechaEmision).slice(0, 10),
          claveAcceso: clean(factura!.claveAcceso),
        },
        clienteId: clean(factura!.clienteId) || null,
        clienteNombre: clean(factura!.clienteNombre),
        clienteIdentificacion: clean(factura!.clienteIdentificacion),
        clienteEmail: clean(clienteSnap?.data()?.email) || clean(factura!.clienteEmail),
        motivos,
        tarifaIva,
        subtotal: totales.subtotal,
        ivaTotal: totales.ivaTotal,
        total: totales.total,
        // Misma forma de pago que la factura (código SRI y plazo si fue a crédito).
        pago: sriPayment(factura!.pago, clean(factura!.formaPago)),
        estado: 'Borrador',
        estadoSRI: 'No enviado',
        notas: clean(body.notas),
        // Campos del formato anterior (los usan el 104 y reportes).
        issueDate: fechaEmision,
        relatedDocument: clean(factura!.numero),
        thirdPartyName: clean(factura!.clienteNombre),
        thirdPartyRuc: clean(factura!.clienteIdentificacion),
        reasonCode: clean(Array.isArray(body.motivos) ? body.motivos[0]?.reasonCode : body.reasonCode) || null,
        description: descripcion,
        base: totales.subtotal,
        ivaRate: tarifaIva,
        iva: totales.ivaTotal,
        createdAt: FieldValue.serverTimestamp(),
        createdBy: decoded.uid,
        updatedAt: FieldValue.serverTimestamp(),
      });
      return numero;
    });

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'CREAR',
      module: 'Notas de Débito',
      description: `Creó la nota de débito ${numero} por ${totales.total.toFixed(2)} sobre la factura ${facturaId}.`,
    });
    return NextResponse.json({ success: true, notaId: notaRef.id, numero, total: totales.total });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if (error?.status === 400 || error?.status === 404) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo crear la nota de débito.') },
      { status: error.message === 'No autorizado.' ? 401 : 500 }
    );
  }
}
