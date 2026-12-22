import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { enforceRateLimit } from '@/lib/rate-limit';
import { requireActiveSession } from '@/lib/session-guard';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { problemaFechaEmision } from '@/lib/fecha-ecuador';
import { buildWithholdingXml, createAccessKey, sendToSri, signXml, razonSocialEmisor } from '@/lib/sri';
import { assertUsableCertificate, encryptSecret, readCertificatePassword, resolveCertificatePathname } from '@/lib/sri-certificate';
import { readCertificate } from '@/lib/sri-certificate-store';
import { ambienteDeClave, normalizeAmbiente } from '@/lib/sri-environment';
import { isRetryableSriState, syncSriRetryAfterEmission } from '@/lib/sri-retry-queue';
import { assertPurchaseWithholdable, purchaseBalanceCents } from '@/lib/withholding';
import { onWithholdingAuthorizedSafely, releaseWithholdingClaim } from '@/lib/withholding-authorized';

type Params = { params: Promise<{ retencionId: string }> };

const clean = (value: unknown) => String(value ?? '').trim();
const toCents = (value: unknown) => Math.round((Number(value) || 0) * 100);
const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });

/**
 * Firma y envía al SRI un comprobante de retención (código 07, esquema 2.0.0).
 * - Secuencial propio por ambiente: perfil_firma.secuencial_ret_por_ambiente.
 * - La compra queda reservada para esta retención (no se emiten dos sobre la misma factura).
 * - Si quedó pendiente, reenvía el MISMO XML con la misma clave (no consume otro número).
 * - Al autorizarse: asiento, baja el saldo por pagar de la compra y correo al proveedor.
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

    const { retencionId } = await params;
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    if (!companyId || !retencionId) {
      return NextResponse.json({ error: 'Empresa y retención son obligatorias.' }, { status: 400 });
    }
    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite emitir retenciones.');
    await requireCompanyPlan(companyId, 'basic', 'Retenciones', 'emitir retenciones');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const retRef = companyRef.collection('retenciones').doc(retencionId);
    const firmaRef = companyRef.collection('config').doc('perfil_firma');
    const [companySnap, retSnap, firmaSnap, obligacionesSnap] = await Promise.all([
      companyRef.get(),
      retRef.get(),
      firmaRef.get(),
      companyRef.collection('config').doc('obligaciones').get(),
    ]);
    const company = companySnap.data() as { name?: string; ruc?: string } | undefined;
    const ret = retSnap.data() as Record<string, any> | undefined;
    const firma = (firmaSnap.data() ?? {}) as Record<string, any>;
    const obligaciones = obligacionesSnap.data() ?? {};

    if (!ret) return NextResponse.json({ error: 'Retención no encontrada.' }, { status: 404 });
    if (!company?.name || !company?.ruc) {
      return NextResponse.json({ error: 'La empresa debe tener nombre y RUC antes de emitir.' }, { status: 400 });
    }
    if (String(ret.estadoSRI || '').toUpperCase() === 'AUTORIZADO') {
      return NextResponse.json({ error: 'Esta retención ya está autorizada por el SRI.' }, { status: 409 });
    }
    if (!obligaciones.agente_retencion && !obligaciones.contribuyente_especial) {
      return NextResponse.json(
        { error: 'Solo los agentes de retención emiten comprobantes de retención. Actívalo en Configuración fiscal → Obligaciones.' },
        { status: 400 }
      );
    }

    const ambiente = normalizeAmbiente(firma.ambiente);

    // Reintento: mismo XML firmado y misma clave de acceso.
    const estadoPrevio = String(ret.estadoSRI || '').toUpperCase();
    if (ret.claveAcceso && typeof ret.xmlFirmado === 'string' && isRetryableSriState(estadoPrevio)) {
      const reintento = await sendToSri({
        signedXml: ret.xmlFirmado,
        accessKey: String(ret.claveAcceso),
        environment: ambienteDeClave(ret.claveAcceso) ?? ambiente,
      });
      return finish({ companyId, retencionId, retRef, ret, numero: String(ret.numero), claveAcceso: String(ret.claveAcceso), uid: decoded.uid, result: reintento });
    }

    const fechaEmision = clean(ret.fechaEmision);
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

    const actual = Number(firma.secuencial_ret_por_ambiente?.[ambiente] ?? 0) || 0;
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
      codDoc: '07',
    });
    const xml = buildWithholdingXml({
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
      retencion: {
        numero: numeroSri,
        fechaEmision,
        proveedorNombre: clean(ret.proveedorNombre),
        proveedorIdentificacion: clean(ret.proveedorIdentificacion),
        parteRelacionada: ret.parteRelacionada === true,
        docSustento: ret.docSustento,
        retenciones: ret.lineas,
      },
      accessKey: claveAcceso,
    });
    const xmlFirmado = signXml({ xml, p12, password, tipo: 'retencion' });

    // Secuencial y reserva de la compra en una sola transacción.
    const compraRef = companyRef.collection('compras').doc(String(ret.compraId));
    await adminDb.runTransaction(async (tx) => {
      const [firmaActual, compraSnap] = [await tx.get(firmaRef), await tx.get(compraRef)];
      const compra = compraSnap.data();
      assertPurchaseWithholdable(compra);
      if (compra!.retencionId) throw fail(`Esta compra ya tiene la retención ${compra!.retencionNumero || ''} autorizada.`, 409);
      if (compra!.retencionEnCursoId && compra!.retencionEnCursoId !== retencionId) {
        throw fail('Ya hay otra retención en proceso en el SRI para esta compra.', 409);
      }
      if (toCents(ret.total) > purchaseBalanceCents(compra!)) {
        throw fail('La retención supera el saldo por pagar de la compra: se pagó después de crear el borrador.', 400);
      }
      const enCurso = Number(firmaActual.data()?.secuencial_ret_por_ambiente?.[ambiente] ?? 0) || 0;
      if (enCurso !== actual) throw fail('Se emitió otra retención al mismo tiempo. Vuelve a intentarlo.', 409);
      tx.set(firmaRef, { secuencial_ret_por_ambiente: { [ambiente]: siguiente } }, { merge: true });
      tx.update(compraRef, { retencionEnCursoId: retencionId, updatedAt: FieldValue.serverTimestamp() });
      tx.update(retRef, {
        numeroInterno: ret.numeroInterno || ret.numero,
        numero: numeroSri,
        claveAcceso,
        estadoSRI: 'Pendiente',
        xmlGenerado: xml,
        xmlFirmado,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    const result = await sendToSri({ signedXml: xmlFirmado, accessKey: claveAcceso, environment: ambiente });
    return finish({ companyId, retencionId, retRef, ret, numero: numeroSri, claveAcceso, uid: decoded.uid, result });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if ([400, 404, 409].includes(error?.status)) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error('Error emitiendo retención al SRI:', error);
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo emitir la retención al SRI.') }, { status: 500 });
  }
}

async function finish({
  companyId,
  retencionId,
  retRef,
  ret,
  numero,
  claveAcceso,
  uid,
  result,
}: {
  companyId: string;
  retencionId: string;
  retRef: FirebaseFirestore.DocumentReference;
  ret: Record<string, any>;
  numero: string;
  claveAcceso: string;
  uid: string;
  result: Awaited<ReturnType<typeof sendToSri>>;
}) {
  console.info('SRI retención', numero, result.estado, result.mensajes);
  await retRef.update({
    estado: result.ok ? 'Emitida' : 'Borrador',
    estadoSRI: result.estado,
    sriMensajes: result.mensajes,
    numeroAutorizacion: 'numeroAutorizacion' in result ? result.numeroAutorizacion ?? null : null,
    fechaAutorizacion: 'fechaAutorizacion' in result ? result.fechaAutorizacion ?? null : null,
    xmlAutorizado: 'xmlAutorizado' in result ? result.xmlAutorizado ?? null : null,
    updatedAt: FieldValue.serverTimestamp(),
  });
  await syncSriRetryAfterEmission(companyId, retencionId, result.estado, 'retenciones');
  const autorizada = result.ok ? await onWithholdingAuthorizedSafely(companyId, retencionId) : null;
  // Rechazo definitivo: la compra queda libre para una retención corregida.
  if (!result.ok && !isRetryableSriState(result.estado)) await releaseWithholdingClaim(companyId, String(ret.compraId), retencionId);

  await createAuditRecordAdmin({
    companyId,
    uid,
    action: 'EMITIR',
    module: 'Retenciones',
    description: result.ok
      ? `Emitió la retención ${numero} al SRI con estado ${result.estado}.`
      : `Intentó emitir la retención ${numero} al SRI y obtuvo estado ${result.estado}.`,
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
