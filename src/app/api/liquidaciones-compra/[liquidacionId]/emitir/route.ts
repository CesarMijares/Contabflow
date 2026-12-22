import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { enforceRateLimit } from '@/lib/rate-limit';
import { requireActiveSession } from '@/lib/session-guard';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { problemaFechaEmision } from '@/lib/fecha-ecuador';
import { buildPurchaseSettlementXml, createAccessKey, sendToSri, signXml, razonSocialEmisor } from '@/lib/sri';
import { assertUsableCertificate, encryptSecret, readCertificatePassword, resolveCertificatePathname } from '@/lib/sri-certificate';
import { readCertificate } from '@/lib/sri-certificate-store';
import { ambienteDeClave, normalizeAmbiente } from '@/lib/sri-environment';
import { isRetryableSriState, syncSriRetryAfterEmission } from '@/lib/sri-retry-queue';
import { assertPurchaseSettleable } from '@/lib/purchase-settlement';
import { onSettlementAuthorizedSafely, releaseSettlementClaim } from '@/lib/purchase-settlement-authorized';

type Params = { params: Promise<{ liquidacionId: string }> };

const clean = (value: unknown) => String(value ?? '').trim();
const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });

/**
 * Firma y envía al SRI una liquidación de compra (código 03, esquema 1.1.0).
 * - Secuencial propio por ambiente: perfil_firma.secuencial_lc_por_ambiente.
 * - La compra queda reservada para esta liquidación mientras está en el SRI.
 * - Si quedó pendiente, reenvía el MISMO XML con la misma clave (no consume otro número).
 * - Al autorizarse: la compra toma el número y el tipo 03, y se envía el RIDE al proveedor.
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

    const { liquidacionId } = await params;
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    if (!companyId || !liquidacionId) {
      return NextResponse.json({ error: 'Empresa y liquidación son obligatorias.' }, { status: 400 });
    }
    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite emitir liquidaciones de compra.');
    await requireCompanyPlan(companyId, 'basic', 'Liquidaciones de compra', 'emitir liquidaciones de compra');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const liqRef = companyRef.collection('liquidacionesCompra').doc(liquidacionId);
    const firmaRef = companyRef.collection('config').doc('perfil_firma');
    const [companySnap, liqSnap, firmaSnap, obligacionesSnap] = await Promise.all([
      companyRef.get(),
      liqRef.get(),
      firmaRef.get(),
      companyRef.collection('config').doc('obligaciones').get(),
    ]);
    const company = companySnap.data() as { name?: string; ruc?: string } | undefined;
    const liq = liqSnap.data() as Record<string, any> | undefined;
    const firma = (firmaSnap.data() ?? {}) as Record<string, any>;
    const obligaciones = obligacionesSnap.data() ?? {};

    if (!liq) return NextResponse.json({ error: 'Liquidación de compra no encontrada.' }, { status: 404 });
    if (!company?.name || !company?.ruc) {
      return NextResponse.json({ error: 'La empresa debe tener nombre y RUC antes de emitir.' }, { status: 400 });
    }
    if (String(liq.estadoSRI || '').toUpperCase() === 'AUTORIZADO') {
      return NextResponse.json({ error: 'Esta liquidación de compra ya está autorizada por el SRI.' }, { status: 409 });
    }
    const ambiente = normalizeAmbiente(firma.ambiente);

    // Reintento: mismo XML firmado y misma clave de acceso.
    const estadoPrevio = String(liq.estadoSRI || '').toUpperCase();
    if (liq.claveAcceso && typeof liq.xmlFirmado === 'string' && isRetryableSriState(estadoPrevio)) {
      const reintento = await sendToSri({
        signedXml: liq.xmlFirmado,
        accessKey: String(liq.claveAcceso),
        environment: ambienteDeClave(liq.claveAcceso) ?? ambiente,
      });
      return finish({ companyId, liquidacionId, liqRef, liq, numero: String(liq.numero), claveAcceso: String(liq.claveAcceso), uid: decoded.uid, result: reintento });
    }

    const fechaEmision = clean(liq.fechaEmision);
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

    const actual = Number(firma.secuencial_lc_por_ambiente?.[ambiente] ?? 0) || 0;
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
      codDoc: '03',
    });
    const xml = buildPurchaseSettlementXml({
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
      liquidacion: {
        numero: numeroSri,
        fechaEmision,
        proveedorNombre: clean(liq.proveedorNombre),
        proveedorIdentificacion: clean(liq.proveedorIdentificacion),
        proveedorDireccion: clean(liq.proveedorDireccion) || undefined,
        items: liq.items,
        formaPago: clean(liq.formaPagoSri) || '20',
      },
      accessKey: claveAcceso,
    });
    const xmlFirmado = signXml({ xml, p12, password, tipo: 'liquidacionCompra' });

    // Secuencial y reserva de la compra en una sola transacción.
    const compraRef = companyRef.collection('compras').doc(String(liq.compraId));
    await adminDb.runTransaction(async (tx) => {
      const [firmaActual, compraSnap] = [await tx.get(firmaRef), await tx.get(compraRef)];
      const compra = compraSnap.data();
      // La compra pudo cambiar desde el borrador (otra liquidación, una retención, una anulación).
      const { totales } = assertPurchaseSettleable(compra, liquidacionId);
      if (Math.round(totales.total * 100) !== Math.round(Number(liq.total) * 100)) {
        throw fail('La compra cambió desde que se creó este borrador. Elimínalo y crea la liquidación de nuevo.', 409);
      }
      const enCurso = Number(firmaActual.data()?.secuencial_lc_por_ambiente?.[ambiente] ?? 0) || 0;
      if (enCurso !== actual) throw fail('Se emitió otra liquidación de compra al mismo tiempo. Vuelve a intentarlo.', 409);
      tx.set(firmaRef, { secuencial_lc_por_ambiente: { [ambiente]: siguiente } }, { merge: true });
      tx.update(compraRef, { liquidacionEnCursoId: liquidacionId, updatedAt: FieldValue.serverTimestamp() });
      tx.update(liqRef, {
        numeroInterno: liq.numeroInterno || liq.numero,
        numero: numeroSri,
        claveAcceso,
        estadoSRI: 'Pendiente',
        xmlGenerado: xml,
        xmlFirmado,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    const result = await sendToSri({ signedXml: xmlFirmado, accessKey: claveAcceso, environment: ambiente });
    return finish({ companyId, liquidacionId, liqRef, liq, numero: numeroSri, claveAcceso, uid: decoded.uid, result });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if ([400, 404, 409].includes(error?.status)) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error('Error emitiendo liquidación de compra al SRI:', error);
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo emitir la liquidación de compra al SRI.') }, { status: 500 });
  }
}

async function finish({
  companyId,
  liquidacionId,
  liqRef,
  liq,
  numero,
  claveAcceso,
  uid,
  result,
}: {
  companyId: string;
  liquidacionId: string;
  liqRef: FirebaseFirestore.DocumentReference;
  liq: Record<string, any>;
  numero: string;
  claveAcceso: string;
  uid: string;
  result: Awaited<ReturnType<typeof sendToSri>>;
}) {
  console.info('SRI liquidación de compra', numero, result.estado, result.mensajes);
  await liqRef.update({
    estado: result.ok ? 'Emitida' : 'Borrador',
    estadoSRI: result.estado,
    sriMensajes: result.mensajes,
    numeroAutorizacion: 'numeroAutorizacion' in result ? result.numeroAutorizacion ?? null : null,
    fechaAutorizacion: 'fechaAutorizacion' in result ? result.fechaAutorizacion ?? null : null,
    xmlAutorizado: 'xmlAutorizado' in result ? result.xmlAutorizado ?? null : null,
    updatedAt: FieldValue.serverTimestamp(),
  });
  await syncSriRetryAfterEmission(companyId, liquidacionId, result.estado, 'liquidacionesCompra');
  const autorizada = result.ok ? await onSettlementAuthorizedSafely(companyId, liquidacionId) : null;
  // Rechazo definitivo: la compra queda libre para una liquidación corregida.
  if (!result.ok && !isRetryableSriState(result.estado)) await releaseSettlementClaim(companyId, String(liq.compraId), liquidacionId);

  await createAuditRecordAdmin({
    companyId,
    uid,
    action: 'EMITIR',
    module: 'Liquidaciones de compra',
    description: result.ok
      ? `Emitió la liquidación de compra ${numero} al SRI con estado ${result.estado}.`
      : `Intentó emitir la liquidación de compra ${numero} al SRI y obtuvo estado ${result.estado}.`,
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
    compraVinculada: autorizada?.compra.vinculada ?? false,
    correo: autorizada?.correo ?? null,
  });
}
