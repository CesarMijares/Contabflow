import { resolucionEspecial } from '@/lib/resoluciones-sri';
import { daysUntil } from '@/lib/certificate-expiry';
import { sriPayment } from '@/lib/invoice-payment';
import {
  assertSalesAccountsReady,
  onInvoiceAuthorizedSafely,
  onInvoiceRejectedSafely,
  reserveInvoiceStockInTx,
} from '@/lib/invoice-authorized';
import { ambienteDeClave } from '@/lib/sri-environment';
import { isRetryableSriState, syncSriRetryAfterEmission } from '@/lib/sri-retry-queue';
import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { HttpError, accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { fechaEcuador, problemaFechaEmision } from '@/lib/fecha-ecuador';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { buildInvoiceXml, createAccessKey, sendToSri, signXml, razonSocialEmisor } from '@/lib/sri';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireActiveSession } from '@/lib/session-guard';
import {
  assertUsableCertificate,
  encryptSecret,
  readCertificatePassword,
  resolveCertificatePathname,
} from '@/lib/sri-certificate';
import { readCertificate } from '@/lib/sri-certificate-store';
import { ambienteOf, documentNumberOf, finalConsumerProblem, posSerie } from '@/lib/pos-emision';
import { OPENING_DOC_BLOCKED, isOpeningDocument } from '@/lib/opening-documents';

type PerfilFirma = {
  certificado_url?: string;
  certificado_pathname?: string;
  certificado_password?: string;
  ambiente?: 'pruebas' | 'produccion';
  nombre_comercial?: string;
  direccion_matriz?: string;
  direccion_establecimiento?: string;
  codigo_establecimiento?: string;
  punto_emision?: string;
  secuencial_actual?: number;
};

type Obligaciones = {
  contribuyente_especial?: boolean;
  contribuyente_especial_resolucion?: string;
  obligado_contabilidad?: boolean;
  contribuyente_rimpe?: boolean;
  negocio_popular?: boolean;
};

async function requireMembership(companyId: string, uid: string) {
  const membershipSnap = await adminDb
    .collection('companies')
    .doc(companyId)
    .collection('users')
    .doc(uid)
    .get();

  return membershipSnap.exists;
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ invoiceId: string }> }
) {
  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decodedToken = await adminAuth.verifyIdToken(token);
    await enforceRateLimit('sriEmit', decodedToken.uid);
    await requireActiveSession(request, decodedToken.uid);
    const uid = decodedToken.uid;

    const body = await request.json();
    const companyId = String(body.companyId || '').trim();
    const { invoiceId } = await context.params;

    if (!companyId || !invoiceId) {
      return NextResponse.json({ error: 'companyId e invoiceId son requeridos' }, { status: 400 });
    }

    const hasMembership = await requireMembership(companyId, uid);
    if (!hasMembership) {
      return NextResponse.json({ error: 'No tienes acceso a esta empresa' }, { status: 403 });
    }

    const companyRef = adminDb.collection('companies').doc(companyId);
    const invoiceRef = companyRef.collection('facturas').doc(invoiceId);
    const firmaRef = companyRef.collection('config').doc('perfil_firma');
    const obligacionesRef = companyRef.collection('config').doc('obligaciones');

    const [companySnap, invoiceSnap, firmaSnap, obligacionesSnap] = await Promise.all([
      companyRef.get(),
      invoiceRef.get(),
      firmaRef.get(),
      obligacionesRef.get(),
    ]);

    if (!companySnap.exists) {
      return NextResponse.json({ error: 'Empresa no encontrada' }, { status: 404 });
    }

    if (!invoiceSnap.exists) {
      return NextResponse.json({ error: 'Factura no encontrada' }, { status: 404 });
    }

    if (isOpeningDocument(invoiceSnap.data())) return NextResponse.json({ error: OPENING_DOC_BLOCKED }, { status: 400 });

    if (!firmaSnap.exists) {
      return NextResponse.json(
        { error: 'Configura primero la firma electrónica y los datos SRI.' },
        { status: 400 }
      );
    }

    const company = companySnap.data() as { name?: string; ruc?: string };
    const invoice = invoiceSnap.data() as Record<string, any>;
    const firma = firmaSnap.data() as PerfilFirma;
    const obligaciones = (obligacionesSnap.data() ?? {}) as Obligaciones;

    if (!company.name || !company.ruc) {
      return NextResponse.json(
        { error: 'La empresa debe tener nombre y RUC antes de emitir.' },
        { status: 400 }
      );
    }

    const certificatePathname = resolveCertificatePathname(companyId, firma);

    const faltantes = [
      !certificatePathname && 'certificado .p12 (súbelo y pulsa Guardar)',
      !firma.certificado_password && 'contraseña del certificado',
      !String(firma.direccion_matriz || '').trim() && 'dirección matriz',
      !String(firma.direccion_establecimiento || '').trim() && 'dirección del establecimiento',
      !/^\d{3}$/.test(String(firma.codigo_establecimiento || '')) && 'código de establecimiento (3 dígitos)',
      !/^\d{3}$/.test(String(firma.punto_emision || '')) && 'punto de emisión (3 dígitos)',
    ].filter(Boolean);

    if (
      faltantes.length ||
      !certificatePathname ||
      !firma.certificado_password ||
      !firma.direccion_matriz ||
      !firma.direccion_establecimiento ||
      !firma.codigo_establecimiento ||
      !firma.punto_emision
    ) {
      return NextResponse.json(
        {
          error: `Completa en Configuración fiscal → Firma electrónica y pulsa Guardar: ${faltantes.join(', ')}.`,
          faltantes,
        },
        { status: 400 }
      );
    }

    if (
      obligaciones.contribuyente_especial &&
      !resolucionEspecial(obligaciones.contribuyente_especial_resolucion)
    ) {
      return NextResponse.json(
        {
          error:
            'Marcaste "Contribuyente especial": ingresa el número de resolución en Configuración fiscal → Obligaciones antes de emitir.',
        },
        { status: 400 }
      );
    }

    if (String(invoice.estadoSRI || '').toUpperCase() === 'AUTORIZADO') {
      return NextResponse.json(
        { error: 'Esta factura ya está autorizada por el SRI.' },
        { status: 409 }
      );
    }

    const problemaFecha = problemaFechaEmision(String(invoice.fechaEmision || ''));
    if (problemaFecha) {
      return NextResponse.json({ error: problemaFecha }, { status: 400 });
    }

    // Si el comprobante ya se firmó y quedó pendiente (sin respuesta o en proceso),
    // se reenvía el MISMO XML con la misma clave: no se consume otro secuencial.
    const estadoPrevio = String(invoice.estadoSRI || '').toUpperCase();
    if (
      invoice.claveAcceso &&
      typeof invoice.xmlFirmado === 'string' &&
      ['PENDIENTE', 'EN PROCESO', 'RECIBIDA', 'SIN_CONEXION'].includes(estadoPrevio)
    ) {
      const reintento = await sendToSri({
        signedXml: invoice.xmlFirmado,
        accessKey: String(invoice.claveAcceso),
        // Mismo ambiente en el que se firmó (dígito 24 de la clave), aunque la empresa haya cambiado después.
        environment:
          ambienteDeClave(invoice.claveAcceso) ?? (firma.ambiente === 'produccion' ? 'produccion' : 'pruebas'),
      });
      console.info('SRI reintento', invoice.numero, reintento.estado, reintento.mensajes);
      await invoiceRef.update({
        estado: reintento.ok ? 'Emitida' : invoice.estado ?? 'Borrador',
        estadoSRI: reintento.estado,
        sriMensajes: reintento.mensajes,
        numeroAutorizacion: 'numeroAutorizacion' in reintento ? reintento.numeroAutorizacion ?? null : null,
        fechaAutorizacion: 'fechaAutorizacion' in reintento ? reintento.fechaAutorizacion ?? null : null,
        xmlAutorizado: 'xmlAutorizado' in reintento ? reintento.xmlAutorizado ?? null : null,
        updatedAt: FieldValue.serverTimestamp(),
      });
      await syncSriRetryAfterEmission(companyId, invoiceId, reintento.estado);
      const autorizacionReintento = reintento.ok ? await onInvoiceAuthorizedSafely(companyId, invoiceId) : null;
      if (!reintento.ok && !isRetryableSriState(reintento.estado)) await onInvoiceRejectedSafely(companyId, invoiceId);
      const correoReintento = autorizacionReintento?.correo ?? null;
      if (!reintento.ok) {
        return NextResponse.json(
          {
            error: `El SRI respondió ${reintento.estado}.${isRetryableSriState(reintento.estado) ? ' Se volverá a intentar automáticamente.' : ''}`,
            estadoSRI: reintento.estado,
            mensajes: reintento.mensajes,
            reintentoAutomatico: isRetryableSriState(reintento.estado),
          },
          { status: 422 }
        );
      }
      return NextResponse.json({
        success: true,
        numero: invoice.numero,
        claveAcceso: invoice.claveAcceso,
        estadoSRI: reintento.estado,
        correo: correoReintento,
        numeroAutorizacion: 'numeroAutorizacion' in reintento ? reintento.numeroAutorizacion ?? null : null,
      });
    }

    if (!Array.isArray(invoice.items) || invoice.items.length === 0) {
      return NextResponse.json(
        { error: 'La factura no tiene líneas válidas para emitir.' },
        { status: 400 }
      );
    }

    if (!invoice.clienteNombre || !invoice.clienteIdentificacion) {
      return NextResponse.json(
        { error: 'La factura no tiene cliente o identificación válidos.' },
        { status: 400 }
      );
    }

    const problemaCliente = finalConsumerProblem(invoice.clienteIdentificacion, invoice.total);
    if (problemaCliente) return NextResponse.json({ error: problemaCliente, code: 'CONSUMIDOR_FINAL' }, { status: 400 });

    // Abrir y validar el certificado ANTES de reservar el secuencial: si la contraseña
    // es incorrecta o el certificado venció, no se consume un número de factura.
    const { password: certificatePassword, needsMigration } = readCertificatePassword(
      firma.certificado_password
    );
    const p12 = await readCertificate(companyId, certificatePathname);
    const { notAfter: certificadoVence } = await assertUsableCertificate(p12, certificatePassword);
    const diasFirma = daysUntil(fechaEcuador(certificadoVence));

    if (needsMigration) {
      // Contraseña guardada en texto plano por una versión anterior: se cifra ahora.
      await firmaRef.update({ certificado_password: encryptSecret(certificatePassword) });
    }

    // Las cuentas de ventas deben existir ANTES de enviar: una vez autorizada por el SRI
    // la factura tiene que poder contabilizarse.
    await assertSalesAccountsReady(companyId, Number(invoice.ivaTotal ?? 0));

    // El Punto de venta puede tener su propio punto de emisión y numeración (H-26).
    const posRef = companyRef.collection('config').doc('facturacion_fisica');
    const serieDe = (f: PerfilFirma, pos: Record<string, any> | undefined) => posSerie(f, invoice.canal === 'pos' ? pos : null);
    const serie = serieDe(firma, invoice.canal === 'pos' ? (await posRef.get()).data() : undefined);
    const nextSequence = serie.ultimo + 1;
    const sequential = String(nextSequence).padStart(9, '0');
    const numeroSri = documentNumberOf(serie, nextSequence);
    const accessKey = createAccessKey({
      fechaEmision: String(invoice.fechaEmision),
      ruc: company.ruc,
      ambiente: firma.ambiente === 'produccion' ? 'produccion' : 'pruebas',
      establecimiento: firma.codigo_establecimiento,
      puntoEmision: serie.punto,
      secuencial: sequential,
    });

    const xml = buildInvoiceXml({
      company: {
        name: razonSocialEmisor(company, firma),
        ruc: company.ruc,
      },
      firma: {
        ambiente: firma.ambiente === 'produccion' ? 'produccion' : 'pruebas',
        codigo_establecimiento: firma.codigo_establecimiento,
        punto_emision: serie.punto,
        direccion_matriz: firma.direccion_matriz,
        direccion_establecimiento: firma.direccion_establecimiento,
        nombre_comercial: firma.nombre_comercial,
      },
      obligaciones,
      invoice: {
        numero: numeroSri,
        fechaEmision: String(invoice.fechaEmision),
        clienteNombre: String(invoice.clienteNombre),
        clienteIdentificacion: String(invoice.clienteIdentificacion),
        clienteDireccion: String(invoice.clienteDireccion || ''),
        subtotal: Number(invoice.subtotal ?? 0),
        descuentoTotal: Number(invoice.descuentoTotal ?? 0),
        ivaTotal: Number(invoice.ivaTotal ?? 0),
        total: Number(invoice.total ?? 0),
        formaPago: String(invoice.formaPago || ''),
        pago: sriPayment(invoice.pago, String(invoice.formaPago || '')),
        items: invoice.items.map((item: Record<string, any>) => ({
          codigo: String(item.codigo || 'SIN-CODIGO'),
          descripcion: String(item.descripcion || ''),
          cantidad: Number(item.cantidad ?? 0),
          precioUnitario: Number(item.precioUnitario ?? 0),
          descuento: Number(item.descuento ?? 0),
          tarifaIva: Number(item.tarifaIva ?? 0),
          total: Number(item.total ?? 0),
        })),
      },
      accessKey,
    });

    const xmlFirmado = signXml({
      xml,
      p12,
      password: certificatePassword,
    });

    // El secuencial se reserva solo cuando el XML ya está armado y firmado. Si otra
    // emisión tomó el mismo número mientras tanto, se cancela para no duplicarlo.
    await adminDb.runTransaction(async (transaction) => {
      const currentFirma = await transaction.get(firmaRef);
      const currentInvoice = (await transaction.get(invoiceRef)).data() ?? invoice;
      const currentPos = serie.propia ? (await transaction.get(posRef)).data() : undefined;
      // Reserva del stock antes de enviar: si no alcanza, no se envía al SRI.
      const stock = await reserveInvoiceStockInTx(transaction, companyRef, currentInvoice);
      const actual = serieDe((currentFirma.data() ?? {}) as PerfilFirma, currentPos);
      if (actual.clave !== serie.clave || actual.ultimo + 1 !== nextSequence) {
        throw new Error('Se emitió otra factura al mismo tiempo. Vuelve a intentarlo.');
      }
      stock.apply(invoiceRef);
      if (serie.propia) {
        transaction.set(
          posRef,
          { secuenciales_punto: { [serie.clave]: { [ambienteOf(firma)]: nextSequence } }, updated_at: new Date().toISOString() },
          { merge: true }
        );
      } else {
        transaction.update(firmaRef, {
          secuencial_actual: nextSequence,
          updated_at: new Date().toISOString(),
        });
      }
      transaction.update(invoiceRef, {
        numero: numeroSri,
        claveAcceso: accessKey,
        estadoSRI: 'Pendiente',
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    const sriResult = await sendToSri({
      signedXml: xmlFirmado,
      accessKey,
      environment: firma.ambiente === 'produccion' ? 'produccion' : 'pruebas',
    });

    console.info('SRI emisión', numeroSri, sriResult.estado, sriResult.mensajes);

    await invoiceRef.update({
      estado: sriResult.ok ? 'Emitida' : invoice.estado ?? 'Borrador',
      estadoSRI: sriResult.estado,
      xmlGenerado: xml,
      xmlFirmado,
      sriMensajes: sriResult.mensajes,
      numeroAutorizacion: 'numeroAutorizacion' in sriResult ? sriResult.numeroAutorizacion ?? null : null,
      fechaAutorizacion: 'fechaAutorizacion' in sriResult ? sriResult.fechaAutorizacion ?? null : null,
      xmlAutorizado: 'xmlAutorizado' in sriResult ? sriResult.xmlAutorizado ?? null : null,
      updatedAt: FieldValue.serverTimestamp(),
    });
    await syncSriRetryAfterEmission(companyId, invoiceId, sriResult.estado);
    const autorizacion = sriResult.ok ? await onInvoiceAuthorizedSafely(companyId, invoiceId) : null;
    if (!sriResult.ok && !isRetryableSriState(sriResult.estado)) await onInvoiceRejectedSafely(companyId, invoiceId);
    const correo = autorizacion?.correo ?? null;

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'EMITIR',
      module: 'Facturación',
      description: sriResult.ok
        ? `Emitió la factura ${numeroSri} al SRI con estado ${sriResult.estado}.`
        : `Intentó emitir la factura ${numeroSri} al SRI y obtuvo estado ${sriResult.estado}.`,
    });

    if (!sriResult.ok) {
      return NextResponse.json(
        {
          error: `El SRI respondió ${sriResult.estado}.${isRetryableSriState(sriResult.estado) ? ' Se volverá a intentar automáticamente.' : ''}`,
          estadoSRI: sriResult.estado,
          mensajes: sriResult.mensajes,
          reintentoAutomatico: isRetryableSriState(sriResult.estado),
        },
        { status: 422 }
      );
    }

    return NextResponse.json({
      success: true,
      numero: numeroSri,
      claveAcceso: accessKey,
      estadoSRI: sriResult.estado,
      correo,
      contabilizada: autorizacion?.contabilidad.contabilizada ?? false,
      numeroAutorizacion: 'numeroAutorizacion' in sriResult ? sriResult.numeroAutorizacion ?? null : null,
      fechaAutorizacion: 'fechaAutorizacion' in sriResult ? sriResult.fechaAutorizacion ?? null : null,
      ...(diasFirma !== null && diasFirma <= 30
        ? { avisoFirma: { dias: diasFirma, vence: fechaEcuador(certificadoVence) } }
        : {}),
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if (error instanceof HttpError && error.status >= 400 && error.status < 500) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error('Error emitiendo factura al SRI:', error);
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo emitir la factura al SRI.') },
      { status: 500 }
    );
  }
}
