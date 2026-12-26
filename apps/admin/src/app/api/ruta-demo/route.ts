import { NextResponse } from 'next/server';
import admin from 'firebase-admin';
import { getCurrentActor, assertSameOrigin } from '@/lib/session';
import { can } from '@/lib/access';
import { writeAudit } from '@/lib/audit';
import { adminDb } from '@/lib/firebase-admin';
import { conApiRutaDelActor } from '@/lib/ruta-actor-api';
import { FOTOS_DEMO } from '@/lib/ruta-demo-fotos';
import {
  CATALOGO_DEMO, CLIENTES_DEMO, DEMO_CATEGORIA_ID, DEMO_CATEGORIA_NOMBRE, IDS_MESAS_VIEJAS,
  DEMO_NOMBRE, MENU_DEMO, UUIDS_SIEMBRA, confirmacionDemoValida, esEmpresaDemo,
  mesaViejaSinSaldo, sembrarVentasDemo, type PasoSiembra,
} from '@/lib/ruta-demo';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const hoyEcuador = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

const PLAN_CUENTAS_BASE = [
  ['1000', 'Efectivo', 'ASSET', 'DEBIT', 'CURRENT_ASSET'],
  ['1100', 'Bancos', 'ASSET', 'DEBIT', 'CURRENT_ASSET'],
  ['1200', 'Cuentas por Cobrar', 'ASSET', 'DEBIT', 'CURRENT_ASSET'],
  ['2000', 'Cuentas por Pagar', 'LIABILITY', 'CREDIT', 'CURRENT_LIABILITY'],
  ['3000', 'Capital', 'EQUITY', 'CREDIT', 'EQUITY'],
  ['4000', 'Ingresos', 'INCOME', 'CREDIT', 'INCOME'],
  ['5000', 'Gastos', 'EXPENSE', 'DEBIT', 'EXPENSE'],
] as const;

/**
 * Sembrador de la empresa demo de restaurante (reunión de enero 2027).
 *
 * Solo superadmin (ruta:view) y solo sobre la empresa exacta
 * «Restaurante — DEMO», confirmando el nombre. Nunca toca empresas reales
 * ni «Ruta Mayorista — PRUEBA», y no cambia el plan ni la empresa activa
 * del superadmin: el plan Básico va en el documento de la empresa demo
 * (la API de ruta valida el plan por empresa) y solo se agrega su id a
 * companyIds para que aparezca en el selector de la PWA.
 *
 * Acciones: `sembrar` (idempotente) y `reiniciar` (borra solo las
 * operaciones/facturas de siembra de la demo, restaura el stock inicial y
 * vuelve a sembrar). Queda en internal_audit_logs como `ruta_demo`.
 */

type Actor = { uid: string; email: string };

async function buscarOCrearEmpresaDemo(actor: Actor): Promise<{ companyId: string; creada: boolean }> {
  const db = adminDb();
  const snap = await db.collection('companies').where('name', '==', DEMO_NOMBRE).limit(5).get();
  const propia = snap.docs.find((d) => d.data()?.ownerId === actor.uid);
  const ajena = snap.docs.find((d) => d.data()?.ownerId !== actor.uid);
  if (!propia && ajena) {
    throw Object.assign(
      new Error(`Ya existe una empresa «${DEMO_NOMBRE}» de otro dueño; no se toca.`),
      { status: 409 },
    );
  }
  const ahora = new Date();
  const vence = new Date(ahora.getTime() + 180 * 86_400_000);
  if (propia) {
    const d = propia.data();
    const vencido = !d.planExpiresAt || (d.planExpiresAt.toDate?.() ?? new Date(0)) <= ahora;
    // Solo la demo: si su plan venció o quedó en trial, se deja en Básico
    // vigente para que la API de ruta la acepte en la reunión.
    if (vencido || d.plan === 'trial' || d.subscriptionStatus !== 'active') {
      await propia.ref.update({
        plan: 'basic', subscriptionStatus: 'active', status: 'active',
        planActivatedAt: admin.firestore.Timestamp.fromDate(ahora),
        planExpiresAt: admin.firestore.Timestamp.fromDate(vence),
        isTestAccount: true, demoRestaurante: true,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedBy: actor.uid,
      });
    }
    return { companyId: propia.id, creada: false };
  }

  const ref = db.collection('companies').doc();
  const ts = admin.firestore.FieldValue.serverTimestamp();
  await ref.set({
    id: ref.id, name: DEMO_NOMBRE,
    legalName: 'Restaurante — DEMO (datos de ejemplo)',
    country: 'EC', currency: 'USD', ruc: '',
    plan: 'basic', subscriptionStatus: 'active', status: 'active',
    planActivatedAt: admin.firestore.Timestamp.fromDate(ahora),
    planExpiresAt: admin.firestore.Timestamp.fromDate(vence),
    planDurationDays: 180,
    ownerId: actor.uid, isTestAccount: true, demoRestaurante: true,
    createdAt: ts, createdBy: actor.uid, updatedAt: ts, updatedBy: actor.uid,
  });
  const batch = db.batch();
  for (const [code, name, type, nature, financialGroup] of PLAN_CUENTAS_BASE) {
    batch.set(ref.collection('chart_of_accounts').doc(code), {
      code, name, type, nature, financialGroup, parentId: null,
      balance: 0, currency: 'USD', isActive: true, acceptsEntries: true,
      companyId: ref.id, createdAt: ts, createdBy: actor.uid, updatedAt: ts, updatedBy: actor.uid,
    });
  }
  await batch.commit();
  return { companyId: ref.id, creada: true };
}

/** Membresía owner + visibilidad en la PWA, sin tocar plan ni empresa activa. */
async function asegurarMembresia(companyId: string, actor: Actor) {
  const db = adminDb();
  const ts = admin.firestore.FieldValue.serverTimestamp();
  await db.collection('companies').doc(companyId).collection('users').doc(actor.uid)
    .set({ role: 'owner', joinedAt: ts }, { merge: true });
  await db.collection('users').doc(actor.uid).set(
    { companyIds: admin.firestore.FieldValue.arrayUnion(companyId) }, { merge: true },
  );
}

/** Catálogo Salón + asociaciones de Johanna, categoría, menú con fotos y clientes de locales con ID fijo. */
async function asegurarDatosBase(companyId: string, actor: Actor, restaurarStock: boolean) {
  const db = adminDb();
  const ref = db.collection('companies').doc(companyId);
  const ts = admin.firestore.FieldValue.serverTimestamp();
  const ahoraIso = new Date().toISOString();

  await ref.collection('config').doc('ubicaciones').set(
    { asociaciones: CATALOGO_DEMO, version: 1, updatedAt: ts, updatedBy: actor.uid },
    { merge: true },
  );
  await ref.collection('product_categories').doc(DEMO_CATEGORIA_ID).set(
    { nombre: DEMO_CATEGORIA_NOMBRE, demo: true, createdAt: ts, updatedAt: ts },
    { merge: true },
  );

  for (const p of MENU_DEMO) {
    const prodRef = ref.collection('productos').doc(p.id);
    const actual = await prodRef.get();
    const base = {
      codigo_principal: p.codigo, codigo_auxiliar: null, codigo_barras: null, codigos_barras: [],
      nombre: p.nombre, categoria_id: DEMO_CATEGORIA_ID, categoria_nombre: DEMO_CATEGORIA_NOMBRE,
      tipo: 'producto', proveedor_ids: [], proveedor_nombres: [], proveedor_rucs: [],
      proveedor_principal_id: null, proveedor_principal_nombre: null,
      image_url: null, image_pathname: null, image_name: null,
      foto_ruta: FOTOS_DEMO[p.id] ?? null,
      unidad_medida: 'unidad', stock_minimo: null,
      precio_unitario: p.precio, info_adicional: 'DEMO restaurante · datos de ejemplo',
      tarifa_iva: String(p.tarifaIva), aplica_iva_turismo: false, aplica_ice: false, codigo_ice: null,
      demo: true, updated_at: ahoraIso, updatedAt: ts, updatedBy: actor.uid,
    };
    if (!actual.exists) {
      await prodRef.set({ ...base, cantidad: p.stock, createdAt: ts, createdBy: actor.uid });
    } else if (restaurarStock) {
      // Reinicio: stock inicial completo; la siembra vuelve a descontar
      // lo suyo (stockDescontadoSiembra) al registrar las ventas.
      await prodRef.update({ ...base, cantidad: p.stock });
    } else {
      // Re-sembrar no infla ni repone stock: solo refresca nombre/precio.
      await prodRef.update(base);
    }
  }

  // Siembra anterior con mesas: se quitan solo en la empresa DEMO y solo
  // si no les queda saldo por cobrar (una deuda de ensayo no se orfana).
  for (const mesaId of IDS_MESAS_VIEJAS) {
    const mesaRef = ref.collection('clientes').doc(mesaId);
    if (!(await mesaRef.get()).exists) continue;
    // Un solo campo en la consulta y saldo en memoria: combinar
    // clienteId == con saldoRuta > pediría un índice compuesto.
    const facturas = await ref.collection('facturas')
      .where('clienteId', '==', mesaId).get();
    if (mesaViejaSinSaldo(facturas.docs.map((d) => d.data()))) await mesaRef.delete();
  }

  for (const c of CLIENTES_DEMO) {
    await ref.collection('clientes').doc(c.id).set({
      nombre: c.nombre, tipoId: 'cedula', ruc: '', email: '', telefono: '', direccion: '',
      ubicacion: c.ubicacion, estado: 'Activo', origen: 'demo', demo: true,
      updatedAt: ts, updatedBy: actor.uid,
    }, { merge: true });
  }
}

/** Reinicio acotado: solo operaciones/facturas de siembra de la empresa DEMO. */
async function reiniciarSiembra(companyId: string): Promise<number> {
  const db = adminDb();
  const ref = db.collection('companies').doc(companyId);
  let borradas = 0;
  for (const uuid of UUIDS_SIEMBRA) {
    const opRef = ref.collection('ruta_operaciones').doc(uuid);
    const op = await opRef.get();
    const facturaId = String(op.data()?.resultado?.facturaId ?? '');
    if (facturaId) {
      const facRef = ref.collection('facturas').doc(facturaId);
      const fac = await facRef.get();
      // Doble llave: solo se borra si la factura es de esta siembra.
      if (fac.exists && fac.data()?.rutaOperacionUuid === uuid) {
        await facRef.delete();
        borradas += 1;
      }
    }
    if (op.exists) await opRef.delete();
  }
  return borradas;
}

export async function POST(request: Request) {
  let actor = null;
  try { assertSameOrigin(request); actor = await getCurrentActor(); } catch { actor = null; }
  if (!actor) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  if (!can(actor.role, 'ruta:view')) {
    await writeAudit({
      request, action: 'access_denied', result: 'denied', uid: actor.uid,
      email: actor.email, role: actor.role, reason: 'ruta:view sembrador demo',
    }).catch(() => undefined);
    return NextResponse.json(
      { error: 'El sembrador de la demo es solo para el superadmin.' }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const accion = String(body.accion ?? 'sembrar');
  if (!confirmacionDemoValida(body.confirmacion) || !['sembrar', 'reiniciar'].includes(accion)) {
    await writeAudit({
      request, action: 'ruta_demo', result: 'denied', uid: actor.uid, email: actor.email,
      role: actor.role, reason: `Confirmación o acción inválida: ${accion}`,
    }).catch(() => undefined);
    return NextResponse.json({
      error: `Escribe el nombre exacto «${DEMO_NOMBRE}» para confirmar.`,
    }, { status: 400 });
  }

  const fecha = hoyEcuador();
  try {
    const { companyId, creada } = await buscarOCrearEmpresaDemo(actor);
    // Doble llave de aislamiento antes de escribir nada más.
    const empresa = await adminDb().collection('companies').doc(companyId).get();
    if (!esEmpresaDemo(empresa.data()?.name) || empresa.data()?.ownerId !== actor.uid) {
      throw Object.assign(new Error('La empresa resuelta no es la demo del superadmin; no se tocó nada más.'), { status: 409 });
    }
    await asegurarMembresia(companyId, actor);

    const pasos: PasoSiembra[] = [{
      id: 'empresa', nombre: `Empresa «${DEMO_NOMBRE}»`, ok: true,
      detalle: creada
        ? `Creada (${companyId}) en plan Básico de demo, sin tocar tu plan ni tu empresa activa.`
        : `Reutilizada (${companyId}); no se creó duplicado.`,
    }];

    if (accion === 'reiniciar') {
      const borradas = await reiniciarSiembra(companyId);
      pasos.push({
        id: 'reinicio', nombre: 'Reinicio de la siembra anterior', ok: true,
        detalle: `Borradas ${borradas} factura(s) de siembra y sus operaciones; stock restaurado al inicial. Las ventas de ensayo hechas a mano quedan en el historial.`,
      });
    }
    await asegurarDatosBase(companyId, actor, accion === 'reiniciar');
    pasos.push({
      id: 'datos', nombre: 'Menú con fotos y clientes de locales', ok: true,
      detalle: `${MENU_DEMO.length} platos con foto, ${CLIENTES_DEMO.length} clientes ficticios en locales del mercado; Salón sin Terraza y sin mesas.`,
    });

    const ventas = await conApiRutaDelActor(actor.uid, (fetchApi) =>
      sembrarVentasDemo({ companyId, fecha, fetchApi }));
    pasos.push(...ventas);

    const ok = pasos.every((p) => p.ok);
    await writeAudit({
      request, action: 'ruta_demo', result: ok ? 'success' : 'error',
      uid: actor.uid, email: actor.email, role: actor.role, target: companyId,
      reason: `${accion === 'reiniciar' ? 'Reinicio y siembra' : 'Siembra'} demo restaurante (${fecha}): `
        + pasos.map((p) => `${p.id}=${p.ok ? 'OK' : 'FAIL'}`).join(' '),
    }).catch(() => undefined);
    return NextResponse.json({ ok, companyId, companyName: DEMO_NOMBRE, creada, fecha, pasos });
  } catch (e: any) {
    await writeAudit({
      request, action: 'ruta_demo', result: 'error', uid: actor.uid, email: actor.email,
      role: actor.role,
      reason: `Siembra demo restaurante: ${String(e?.message || e).slice(0, 300)}`,
    }).catch(() => undefined);
    return NextResponse.json(
      { error: e?.message || 'No se pudo sembrar la demo de restaurante.' },
      { status: e?.status || 500 });
  }
}
