import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { enforceRateLimit } from '@/lib/rate-limit';
import { requireActiveSession } from '@/lib/session-guard';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { problemaFechaEmision } from '@/lib/fecha-ecuador';
import { buildDeliveryGuideXml, createAccessKey, sendToSri, signXml, razonSocialEmisor } from '@/lib/sri';
import { assertUsableCertificate, encryptSecret, readCertificatePassword, resolveCertificatePathname } from '@/lib/sri-certificate';
import { readCertificate } from '@/lib/sri-certificate-store';
import { ambienteDeClave, normalizeAmbiente } from '@/lib/sri-environment';
import { isRetryableSriState, syncSriRetryAfterEmission } from '@/lib/sri-retry-queue';
import { assertInvoiceCreditable } from '@/lib/credit-note';
import { sendGuideEmailSafely } from '@/lib/invoice-email';

type Params = { params: Promise<{ guiaId: string }> };

const clean = (value: unknown) => String(value ?? '').trim();
const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });

/**
 * Firma y envía al SRI una guía de remisión (código 06, esquema 1.1.0).
 * - Secuencial propio por ambiente: perfil_firma.secuencial_gr_por_ambiente.
 * - La fecha de la clave de acceso es la de inicio del transporte: se emite ese día o después.
 * - Si quedó pendiente, reenvía el MISMO XML con la misma clave (no consume otro número).
 * - Al autorizarse: correo al destinatario con RIDE y XML. No mueve contabilidad ni inventario.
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

    const { guiaId } = await params;
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    if (!companyId || !guiaId) {
      return NextResponse.json({ error: 'Empresa y guía de remisión son obligatorias.' }, { status: 400 });
    }
    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite emitir guías de remisión.');
    await requireCompanyPlan(companyId, 'basic', 'Guías de remisión', 'emitir guías de remisión');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const guiaRef = companyRef.collection('guiasRemision').doc(guiaId);
    const firmaRef = companyRef.collection('config').doc('perfil_firma');
    const [companySnap, guiaSnap, firmaSnap, obligacionesSnap] = await Promise.all([
      companyRef.get(),
      guiaRef.get(),
      firmaRef.get(),
      companyRef.collection('config').doc('obligaciones').get(),
    ]);
    const company = companySnap.data() as { name?: string; ruc?: string } | undefined;
    const guia = guiaSnap.data() as Record<string, any> | undefined;
    const firma = (firmaSnap.data() ?? {}) as Record<string, any>;
    const obligaciones = obligacionesSnap.data() ?? {};

    if (!guia) return NextResponse.json({ error: 'Guía de remisión no encontrada.' }, { status: 404 });
    if (!company?.name || !company?.ruc) {
      return NextResponse.json({ error: 'La empresa debe tener nombre y RUC antes de emitir.' }, { status: 400 });
    }
    if (String(guia.estadoSRI || '').toUpperCase() === 'AUTORIZADO') {
      return NextResponse.json({ error: 'Esta guía de remisión ya está autorizada por el SRI.' }, { status: 409 });
    }
    const ambiente = normalizeAmbiente(firma.ambiente);

    // Reintento: mismo XML firmado y misma clave de acceso.
    const estadoPrevio = String(guia.estadoSRI || '').toUpperCase();
    if (guia.claveAcceso && typeof guia.xmlFirmado === 'string' && isRetryableSriState(estadoPrevio)) {
      const reintento = await sendToSri({
        signedXml: guia.xmlFirmado,
        accessKey: String(guia.claveAcceso),
        environment: ambienteDeClave(guia.claveAcceso) ?? ambiente,
      });
      return finish({ companyId, guiaId, guiaRef, numero: String(guia.numero), claveAcceso: String(guia.claveAcceso), uid: decoded.uid, result: reintento });
    }

    // La clave de acceso lleva la fecha de inicio del transporte.
    const fechaEmision = clean(guia.fechaIniTransporte);
    const problemaFecha = problemaFechaEmision(fechaEmision);
    if (problemaFecha) {
      return NextResponse.json(
        { error: problemaFecha.replace('La fecha de emisión', 'La fecha de inicio del transporte') },
        { status: 400 }
      );
    }

    // Si se sustenta en una factura, debe seguir autorizada y en el mismo ambiente.
    if (guia.facturaId) {
      const factura = (await companyRef.collection('facturas').doc(String(guia.facturaId)).get()).data();
      assertInvoiceCreditable(factura);
      const ambienteFactura = ambienteDeClave(factura!.claveAcceso);
      if (ambienteFactura && ambienteFactura !== ambiente) {
        return NextResponse.json(
          { error: `La factura ${factura!.numero} se emitió en otro ambiente del SRI. La guía debe emitirse en el mismo ambiente.` },
          { status: 400 }
        );
      }
    }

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

    const actual = Number(firma.secuencial_gr_por_ambiente?.[ambiente] ?? 0) || 0;
    const siguiente = actual + 1;
    const secuencial = String(siguiente).padStart(9, '0');
    const numeroSri = `${firma.codigo_establecimiento}-${firma.punto_emision}-${secuencial}`;
    const claveAcceso = createAccessKey({
      fechaEmision,
      ruc: company.ruc,
      ambiente,
      establecimiento: firma.codigo_establecimiento,
      puntoEmision: firma.punto_emision,
      secuencial,
      codDoc: '06',
    });
    const xml = buildDeliveryGuideXml({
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
      guia: {
        numero: numeroSri,
        dirPartida: clean(guia.dirPartida),
        transportista: guia.transportista,
        acompanante: guia.acompanante ?? null,
        fechaIniTransporte: clean(guia.fechaIniTransporte),
        fechaFinTransporte: clean(guia.fechaFinTransporte),
        destinatario: {
          identificacion: clean(guia.destinatario?.identificacion),
          razonSocial: clean(guia.destinatario?.razonSocial),
          direccion: clean(guia.destinatario?.direccion),
          motivoTraslado: clean(guia.destinatario?.motivoTraslado),
          ruta: clean(guia.destinatario?.ruta) || undefined,
          codEstabDestino: clean(guia.destinatario?.codEstabDestino) || undefined,
          docSustento: guia.docSustento ?? null,
          detalles: guia.items ?? [],
        },
      },
      accessKey: claveAcceso,
    });
    const xmlFirmado = signXml({ xml, p12, password, tipo: 'guiaRemision' });

    // Reserva del secuencial en una transacción.
    await adminDb.runTransaction(async (tx) => {
      const firmaActual = await tx.get(firmaRef);
      const enCurso = Number(firmaActual.data()?.secuencial_gr_por_ambiente?.[ambiente] ?? 0) || 0;
      if (enCurso !== actual) throw fail('Se emitió otra guía de remisión al mismo tiempo. Vuelve a intentarlo.', 409);
      tx.set(firmaRef, { secuencial_gr_por_ambiente: { [ambiente]: siguiente } }, { merge: true });
      tx.update(guiaRef, {
        numeroInterno: guia.numeroInterno || guia.numero,
        numero: numeroSri,
        claveAcceso,
        estadoSRI: 'Pendiente',
        xmlGenerado: xml,
        xmlFirmado,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    const result = await sendToSri({ signedXml: xmlFirmado, accessKey: claveAcceso, environment: ambiente });
    return finish({ companyId, guiaId, guiaRef, numero: numeroSri, claveAcceso, uid: decoded.uid, result });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if ([400, 404, 409].includes(error?.status)) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error('Error emitiendo guía de remisión al SRI:', error);
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo emitir la guía de remisión al SRI.') }, { status: 500 });
  }
}

async function finish({
  companyId,
  guiaId,
  guiaRef,
  numero,
  claveAcceso,
  uid,
  result,
}: {
  companyId: string;
  guiaId: string;
  guiaRef: FirebaseFirestore.DocumentReference;
  numero: string;
  claveAcceso: string;
  uid: string;
  result: Awaited<ReturnType<typeof sendToSri>>;
}) {
  console.info('SRI guía de remisión', numero, result.estado, result.mensajes);
  await guiaRef.update({
    estado: result.ok ? 'Emitida' : 'Borrador',
    estadoSRI: result.estado,
    sriMensajes: result.mensajes,
    numeroAutorizacion: 'numeroAutorizacion' in result ? result.numeroAutorizacion ?? null : null,
    fechaAutorizacion: 'fechaAutorizacion' in result ? result.fechaAutorizacion ?? null : null,
    xmlAutorizado: 'xmlAutorizado' in result ? result.xmlAutorizado ?? null : null,
    updatedAt: FieldValue.serverTimestamp(),
  });
  await syncSriRetryAfterEmission(companyId, guiaId, result.estado, 'guiasRemision');
  const correo = result.ok ? await sendGuideEmailSafely(companyId, guiaId) : null;

  await createAuditRecordAdmin({
    companyId,
    uid,
    action: 'EMITIR',
    module: 'Guías de remisión',
    description: result.ok
      ? `Emitió la guía de remisión ${numero} al SRI con estado ${result.estado}.`
      : `Intentó emitir la guía de remisión ${numero} al SRI y obtuvo estado ${result.estado}.`,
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
    correo,
  });
}
