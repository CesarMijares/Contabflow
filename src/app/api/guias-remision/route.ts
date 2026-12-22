import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { isValidEmail } from '@/lib/email';
import { DELIVERY_GUIDE_COUNTER, formatDeliveryGuideNumber, reserveCounter } from '@/lib/document-counter';
import { assertInvoiceCreditable } from '@/lib/credit-note';
import {
  MOTIVOS_TRASLADO,
  assertWithinInvoiceQuantities,
  itemKey,
  normalizeAcompanante,
  normalizeGuideItems,
  normalizeTransportDates,
  normalizeTransportista,
} from '@/lib/delivery-guide';

const clean = (value: unknown) => String(value ?? '').trim();
const fail = (message: string, status = 400, code?: string) => Object.assign(new Error(message), { status, code });

/** Estados del SRI con los que una guía ya no cuenta para las cantidades de la factura. */
const RECHAZADAS = ['DEVUELTA', 'NO AUTORIZADO', 'RECHAZADA'];

async function authorize(request: NextRequest, companyId: string) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw fail('No autorizado.', 401);
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite gestionar guías de remisión.');
  await requireCompanyPlan(companyId, 'basic', 'Guías de remisión', 'gestionar guías de remisión');
  return decoded;
}

/** Lista las guías y devuelve el último transportista y punto de partida usados. */
export async function GET(request: NextRequest) {
  try {
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    if (!companyId) return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    await authorize(request, companyId);
    const companyRef = adminDb.collection('companies').doc(companyId);
    const [snapshot, defaultsSnap, firmaSnap, facturasSnap] = await Promise.all([
      companyRef.collection('guiasRemision').orderBy('createdAt', 'desc').get(),
      companyRef.collection('config').doc('guias_remision').get(),
      companyRef.collection('config').doc('perfil_firma').get(),
      companyRef.collection('facturas').where('estadoSRI', '==', 'AUTORIZADO').get(),
    ]);
    const defaults = defaultsSnap.data() ?? {};

    // Lo ya trasladado por factura y producto (guías no rechazadas).
    const trasladado = new Map<string, Map<string, number>>();
    for (const g of snapshot.docs) {
      const d = g.data();
      if (!d.facturaId || RECHAZADAS.includes(clean(d.estadoSRI).toUpperCase())) continue;
      const porItem = trasladado.get(String(d.facturaId)) ?? new Map<string, number>();
      for (const it of Array.isArray(d.items) ? d.items : []) porItem.set(itemKey(it), (porItem.get(itemKey(it)) ?? 0) + (Number(it.cantidad) || 0));
      trasladado.set(String(d.facturaId), porItem);
    }
    const facturas = facturasSnap.docs
      .map((f) => {
        const d = f.data();
        const ya = trasladado.get(f.id) ?? new Map<string, number>();
        const items = (Array.isArray(d.items) ? d.items : []).map((it: any) => {
          const cantidad = Number(it.cantidad) || 0;
          return {
            productoId: clean(it.productoId) || null,
            presentacionId: clean(it.presentacionId),
            codigo: clean(it.codigo),
            descripcion: clean(it.descripcion || it.nombre),
            cantidad,
            pendiente: Math.max(Math.round((cantidad - (ya.get(itemKey(it)) ?? 0)) * 100) / 100, 0),
          };
        });
        return {
          id: f.id,
          numero: clean(d.numero),
          fechaEmision: clean(d.fechaEmision).slice(0, 10),
          clienteNombre: clean(d.clienteNombre),
          clienteIdentificacion: clean(d.clienteIdentificacion),
          clienteDireccion: clean(d.clienteDireccion),
          clienteEmail: clean(d.clienteEmail),
          items,
        };
      })
      .filter((f) => f.items.some((it: { pendiente: number }) => it.pendiente > 0))
      .sort((a, b) => b.fechaEmision.localeCompare(a.fechaEmision));
    return NextResponse.json({
      motivos: MOTIVOS_TRASLADO,
      facturas,
      predeterminados: {
        dirPartida: clean(defaults.dirPartida) || clean(firmaSnap.data()?.direccion_establecimiento),
        transportista: defaults.transportista ?? null,
      },
      guias: snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          numero: clean(d.numero),
          fechaIniTransporte: clean(d.fechaIniTransporte),
          fechaFinTransporte: clean(d.fechaFinTransporte),
          facturaId: clean(d.facturaId) || null,
          facturaNumero: clean(d.docSustento?.numero) || null,
          destinatarioNombre: clean(d.destinatario?.razonSocial),
          destinatarioIdentificacion: clean(d.destinatario?.identificacion),
          destinatarioEmail: clean(d.destinatarioEmail) || null,
          destino: clean(d.destinatario?.direccion),
          motivo: clean(d.destinatario?.motivoTraslado),
          transportista: clean(d.transportista?.razonSocial),
          placa: clean(d.transportista?.placa),
          acompanante: clean(d.acompanante?.nombre) || null,
          items: Array.isArray(d.items) ? d.items : [],
          estado: clean(d.estado) || 'Borrador',
          estadoSRI: clean(d.estadoSRI) || 'No enviado',
          sriMensajes: Array.isArray(d.sriMensajes) ? d.sriMensajes.slice(0, 5).map(String) : [],
          sriProximoReintento:
            typeof d.sriReintento?.proximo?.toDate === 'function' ? d.sriReintento.proximo.toDate().toISOString() : null,
          correo: d.correo ? { estado: clean(d.correo.estado), destinatario: clean(d.correo.destinatario), detalle: clean(d.correo.detalle) || null } : null,
        };
      }),
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if (error?.status === 401) return NextResponse.json({ error: error.message }, { status: 401 });
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudieron cargar las guías de remisión.') }, { status: 500 });
  }
}

/** Crea una guía en borrador, sustentada en una factura autorizada o sin factura (traslados). */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const companyId = clean(body.companyId);
    const facturaId = clean(body.facturaId);
    if (!companyId) return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    const decoded = await authorize(request, companyId);

    const transportista = normalizeTransportista(body.transportista);
    const acompanante = normalizeAcompanante(body.acompanante);
    const items = normalizeGuideItems(body.items);
    const { fechaIni, fechaFin } = normalizeTransportDates(body.fechaIniTransporte || hoyEcuador(), body.fechaFinTransporte);
    const dirPartida = clean(body.dirPartida).slice(0, 300);
    if (!dirPartida) throw fail('Indica la dirección de partida.', 400, 'GR_PARTIDA');
    const motivoClave = clean(body.motivo);
    const motivoTraslado = (MOTIVOS_TRASLADO[motivoClave] && motivoClave !== 'otros' ? MOTIVOS_TRASLADO[motivoClave] : clean(body.motivoTexto)).slice(0, 300);
    if (!motivoTraslado) throw fail('Indica el motivo del traslado.', 400, 'GR_MOTIVO');
    const codEstabDestino = clean(body.codEstabDestino);
    if (codEstabDestino && !/^\d{3}$/.test(codEstabDestino)) throw fail('El establecimiento de destino debe tener 3 dígitos (001).');
    const emailDestinatario = clean(body.destinatarioEmail);
    if (emailDestinatario && !isValidEmail(emailDestinatario)) throw fail('El correo del destinatario no es válido.');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const guiaRef = companyRef.collection('guiasRemision').doc();

    // Guías anteriores de la misma factura (para no trasladar más de lo facturado).
    const previas = facturaId ? await companyRef.collection('guiasRemision').where('facturaId', '==', facturaId).get() : null;
    const yaTrasladado = new Map<string, number>();
    for (const g of previas?.docs ?? []) {
      const d = g.data();
      if (RECHAZADAS.includes(clean(d.estadoSRI).toUpperCase())) continue;
      for (const it of Array.isArray(d.items) ? d.items : []) {
        yaTrasladado.set(itemKey(it), (yaTrasladado.get(itemKey(it)) ?? 0) + (Number(it.cantidad) || 0));
      }
    }

    const numero = await adminDb.runTransaction(async (tx) => {
      let destinatario: Record<string, string>;
      let docSustento: Record<string, string> | null = null;
      let email = emailDestinatario;
      if (facturaId) {
        const factura = (await tx.get(companyRef.collection('facturas').doc(facturaId))).data();
        assertInvoiceCreditable(factura);
        assertWithinInvoiceQuantities(factura!, items, yaTrasladado);
        if (fechaIni < clean(factura!.fechaEmision).slice(0, 10)) {
          throw fail('El transporte no puede empezar antes de la fecha de la factura.', 400, 'GR_FECHA');
        }
        docSustento = {
          numero: clean(factura!.numero),
          numeroAutorizacion: clean(factura!.numeroAutorizacion) || clean(factura!.claveAcceso),
          fechaEmision: clean(factura!.fechaEmision).slice(0, 10),
        };
        destinatario = {
          identificacion: clean(body.destinatario?.identificacion) || clean(factura!.clienteIdentificacion),
          razonSocial: clean(body.destinatario?.razonSocial) || clean(factura!.clienteNombre),
          direccion: clean(body.destinatario?.direccion) || clean(factura!.clienteDireccion),
        };
        email = email || clean(factura!.clienteEmail);
      } else {
        destinatario = {
          identificacion: clean(body.destinatario?.identificacion),
          razonSocial: clean(body.destinatario?.razonSocial),
          direccion: clean(body.destinatario?.direccion),
        };
      }
      if (!destinatario.identificacion || !destinatario.razonSocial) throw fail('Indica la identificación y el nombre del destinatario.', 400, 'GR_DESTINATARIO');
      if (!destinatario.direccion) throw fail('Indica la dirección de destino.', 400, 'GR_DESTINATARIO');

      const counter = await reserveCounter(tx, companyRef, DELIVERY_GUIDE_COUNTER);
      const numero = formatDeliveryGuideNumber(counter.value, fechaIni.slice(0, 4));
      counter.commit();
      tx.set(guiaRef, {
        companyId,
        numero,
        facturaId: facturaId || null,
        docSustento,
        dirPartida,
        transportista,
        acompanante,
        fechaIniTransporte: fechaIni,
        fechaFinTransporte: fechaFin,
        destinatario: {
          ...destinatario,
          motivoTraslado,
          ruta: clean(body.ruta).slice(0, 300) || null,
          codEstabDestino: codEstabDestino || null,
        },
        destinatarioEmail: email || null,
        items,
        estado: 'Borrador',
        estadoSRI: 'No enviado',
        createdAt: FieldValue.serverTimestamp(),
        createdBy: decoded.uid,
        updatedAt: FieldValue.serverTimestamp(),
      });
      // Se recuerdan para la próxima guía.
      tx.set(companyRef.collection('config').doc('guias_remision'), { dirPartida, transportista, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return numero;
    });

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'CREAR',
      module: 'Guías de remisión',
      description: `Creó la guía de remisión ${numero}${facturaId ? ` de la factura ${facturaId}` : ''}.`,
    });
    return NextResponse.json({ success: true, guiaId: guiaRef.id, numero });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if ([400, 401, 404, 409].includes(error?.status)) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo crear la guía de remisión.') }, { status: 500 });
  }
}
