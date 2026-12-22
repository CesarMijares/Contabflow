import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { enforceRateLimit } from '@/lib/rate-limit';
import { requireActiveSession } from '@/lib/session-guard';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { problemaFechaEmision } from '@/lib/fecha-ecuador';
import { buildDebitNoteXml, createAccessKey, sendToSri, signXml, razonSocialEmisor } from '@/lib/sri';
import { assertUsableCertificate, encryptSecret, readCertificatePassword, resolveCertificatePathname } from '@/lib/sri-certificate';
import { readCertificate } from '@/lib/sri-certificate-store';
import { ambienteDeClave, normalizeAmbiente } from '@/lib/sri-environment';
import { isRetryableSriState, syncSriRetryAfterEmission } from '@/lib/sri-retry-queue';
import { assertInvoiceCreditable } from '@/lib/credit-note';
import { onDebitNoteAuthorizedSafely } from '@/lib/debit-note-authorized';

type Params = { params: Promise<{ notaId: string }> };

const clean = (value: unknown) => String(value ?? '').trim();

/**
 * Firma y envía al SRI una nota de débito (código 05).
 * - Secuencial propio por ambiente: perfil_firma.secuencial_nd_por_ambiente.
 * - Si quedó pendiente, reenvía el MISMO XML con la misma clave (no consume otro número).
 * - Al autorizarse: asiento contable, saldo de la factura y correo al cliente.
 */
export async function POST(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }
    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    await enforceRateLimit('sriEmit', decoded.uid);
    await requireActiveSession(request, decoded.uid);

    const { notaId } = await params;
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    if (!companyId || !notaId) {
      return NextResponse.json({ error: 'Empresa y nota de débito son obligatorias.' }, { status: 400 });
    }
    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite emitir notas de débito.');
    await requireCompanyPlan(companyId, 'basic', 'Notas de Débito', 'emitir notas de débito');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const notaRef = companyRef.collection('notasDebito').doc(notaId);
    const firmaRef = companyRef.collection('config').doc('perfil_firma');
    const [companySnap, notaSnap, firmaSnap, obligacionesSnap] = await Promise.all([
      companyRef.get(),
      notaRef.get(),
      firmaRef.get(),
      companyRef.collection('config').doc('obligaciones').get(),
    ]);
    const company = companySnap.data() as { name?: string; ruc?: string } | undefined;
    const nota = notaSnap.data() as Record<string, any> | undefined;
    const firma = (firmaSnap.data() ?? {}) as Record<string, any>;
    const obligaciones = obligacionesSnap.data() ?? {};

    if (!nota) return NextResponse.json({ error: 'Nota de débito no encontrada.' }, { status: 404 });
    if (!company?.name || !company?.ruc) {
      return NextResponse.json({ error: 'La empresa debe tener nombre y RUC antes de emitir.' }, { status: 400 });
    }
    if (String(nota.estadoSRI || '').toUpperCase() === 'AUTORIZADO') {
      return NextResponse.json({ error: 'Esta nota de débito ya está autorizada por el SRI.' }, { status: 409 });
    }
    if (!nota.facturaId || !nota.docModificado?.numero) {
      return NextResponse.json(
        { error: 'Esta nota de débito no está ligada a una factura autorizada. Créala de nuevo eligiendo la factura.' },
        { status: 400 }
      );
    }

    const ambiente = normalizeAmbiente(firma.ambiente);

    // Reintento: mismo XML firmado y misma clave de acceso.
    const estadoPrevio = String(nota.estadoSRI || '').toUpperCase();
    if (nota.claveAcceso && typeof nota.xmlFirmado === 'string' && isRetryableSriState(estadoPrevio)) {
      const reintento = await sendToSri({
        signedXml: nota.xmlFirmado,
        accessKey: String(nota.claveAcceso),
        environment: ambienteDeClave(nota.claveAcceso) ?? ambiente,
      });
      return finish({ companyId, notaId, notaRef, numero: String(nota.numero), claveAcceso: String(nota.claveAcceso), uid: decoded.uid, result: reintento });
    }

    // La factura debe seguir autorizada y en el mismo ambiente en que se emite la nota.
    const facturaSnap = await companyRef.collection('facturas').doc(String(nota.facturaId)).get();
    assertInvoiceCreditable(facturaSnap.data());
    const factura = facturaSnap.data()!;
    const ambienteFactura = ambienteDeClave(factura.claveAcceso);
    if (ambienteFactura && ambienteFactura !== ambiente) {
      return NextResponse.json(
        {
          error: `La factura ${factura.numero} se emitió en el ambiente de ${ambienteFactura === 'produccion' ? 'producción' : 'pruebas'} y ahora estás en ${ambiente === 'produccion' ? 'producción' : 'pruebas'}. La nota de débito debe emitirse en el mismo ambiente.`,
        },
        { status: 400 }
      );
    }

    const fechaEmision = clean(nota.fechaEmision) || clean(nota.fecha).slice(0, 10);
    const problemaFecha = problemaFechaEmision(fechaEmision);
    if (problemaFecha) return NextResponse.json({ error: problemaFecha }, { status: 400 });

    const certificatePathname = resolveCertificatePathname(companyId, firma);
    const faltantes = [
      !certificatePathname && 'certificado .p12',
      !firma.certificado_password && 'contraseña del certificado',
      !clean(firma.direccion_matriz) && 'dirección matriz',
      !clean(firma.direccion_establecimiento) && 'dirección del establecimiento',
      !/^\d{3}$/.test(clean(firma.codigo_establecimiento)) && 'código de establecimiento',
      !/^\d{3}$/.test(clean(firma.punto_emision)) && 'punto de emisión',
    ].filter(Boolean);
    if (faltantes.length || !certificatePathname) {
      return NextResponse.json(
        { error: `Completa en Configuración fiscal → Firma electrónica: ${faltantes.join(', ')}.`, faltantes },
        { status: 400 }
      );
    }

    // Certificado válido ANTES de reservar el secuencial.
    const { password, needsMigration } = readCertificatePassword(firma.certificado_password);
    const p12 = await readCertificate(companyId, certificatePathname);
    await assertUsableCertificate(p12, password);
    if (needsMigration) await firmaRef.update({ certificado_password: encryptSecret(password) });

    const actualNc = Number(firma.secuencial_nd_por_ambiente?.[ambiente] ?? 0) || 0;
    const siguiente = actualNc + 1;
    const secuencial = String(siguiente).padStart(9, '0');
    const numeroSri = `${firma.codigo_establecimiento}-${firma.punto_emision}-${secuencial}`;
    const claveAcceso = createAccessKey({
      fechaEmision,
      ruc: company.ruc,
      ambiente,
      establecimiento: firma.codigo_establecimiento,
      puntoEmision: firma.punto_emision,
      secuencial,
      codDoc: '05',
    });
    const xml = buildDebitNoteXml({
      company: { name: razonSocialEmisor(company, firma), ruc: company.ruc },
      firma: {
        ambiente,
        codigo_establecimiento: firma.codigo_establecimiento,
        punto_emision: firma.punto_emision,
        direccion_matriz: firma.direccion_matriz,
        direccion_establecimiento: firma.direccion_establecimiento,
        nombre_comercial: firma.nombre_comercial,
      },
      obligaciones,
      nota: {
        numero: numeroSri,
        fechaEmision,
        clienteNombre: clean(nota.clienteNombre),
        clienteIdentificacion: clean(nota.clienteIdentificacion),
        docModificado: { numero: clean(nota.docModificado.numero), fechaEmision: clean(nota.docModificado.fechaEmision) },
        motivos: (nota.motivos as any[]).map((m) => ({ razon: clean(m.razon), valor: Number(m.valor) || 0 })),
        tarifaIva: Number(nota.tarifaIva) || 0,
        pago: nota.pago ?? undefined,
      },
      accessKey: claveAcceso,
    });
    const xmlFirmado = signXml({ xml, p12, password, tipo: 'notaDebito' });

    // Reserva del secuencial y del saldo de la factura en una sola transacción.
    await adminDb.runTransaction(async (tx) => {
      const firmaActual = await tx.get(firmaRef);
      const enCurso = Number(firmaActual.data()?.secuencial_nd_por_ambiente?.[ambiente] ?? 0) || 0;
      if (enCurso !== actualNc) {
        throw Object.assign(new Error('Se emitió otra nota de débito al mismo tiempo. Vuelve a intentarlo.'), { status: 409 });
      }
      tx.set(firmaRef, { secuencial_nd_por_ambiente: { [ambiente]: siguiente } }, { merge: true });
      tx.update(notaRef, {
        numeroInterno: nota.numeroInterno || nota.numero,
        numero: numeroSri,
        claveAcceso,
        estadoSRI: 'Pendiente',
        xmlGenerado: xml,
        xmlFirmado,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    const result = await sendToSri({ signedXml: xmlFirmado, accessKey: claveAcceso, environment: ambiente });
    return finish({ companyId, notaId, notaRef, numero: numeroSri, claveAcceso, uid: decoded.uid, result });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if ([400, 404, 409].includes(error?.status)) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error('Error emitiendo nota de débito al SRI:', error);
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo emitir la nota de débito al SRI.') }, { status: 500 });
  }
}

async function finish({
  companyId,
  notaId,
  notaRef,
  numero,
  claveAcceso,
  uid,
  result,
}: {
  companyId: string;
  notaId: string;
  notaRef: FirebaseFirestore.DocumentReference;
  numero: string;
  claveAcceso: string;
  uid: string;
  result: Awaited<ReturnType<typeof sendToSri>>;
}) {
  console.info('SRI nota de débito', numero, result.estado, result.mensajes);
  await notaRef.update({
    estado: result.ok ? 'Emitida' : 'Borrador',
    estadoSRI: result.estado,
    sriMensajes: result.mensajes,
    numeroAutorizacion: 'numeroAutorizacion' in result ? result.numeroAutorizacion ?? null : null,
    fechaAutorizacion: 'fechaAutorizacion' in result ? result.fechaAutorizacion ?? null : null,
    xmlAutorizado: 'xmlAutorizado' in result ? result.xmlAutorizado ?? null : null,
    updatedAt: FieldValue.serverTimestamp(),
  });
  await syncSriRetryAfterEmission(companyId, notaId, result.estado, 'notasDebito');
  const autorizada = result.ok ? await onDebitNoteAuthorizedSafely(companyId, notaId) : null;

  await createAuditRecordAdmin({
    companyId,
    uid,
    action: 'EMITIR',
    module: 'Notas de Débito',
    description: result.ok
      ? `Emitió la nota de débito ${numero} al SRI con estado ${result.estado}.`
      : `Intentó emitir la nota de débito ${numero} al SRI y obtuvo estado ${result.estado}.`,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: `El SRI respondió ${result.estado}.${isRetryableSriState(result.estado) ? ' Se volverá a intentar automáticamente.' : ''}`,
        estadoSRI: result.estado,
        mensajes: result.mensajes,
        reintentoAutomatico: isRetryableSriState(result.estado),
      },
      { status: 422 }
    );
  }
  return NextResponse.json({
    success: true,
    numero,
    claveAcceso,
    estadoSRI: result.estado,
    contabilizada: autorizada?.contabilidad.contabilizada ?? false,
    correo: autorizada?.correo ?? null,
  });
}
