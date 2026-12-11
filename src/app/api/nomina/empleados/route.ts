import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { loadCostCenters } from '@/lib/cost-centers-admin';
import { authorizePayroll, httpError, payrollFailure } from '@/lib/payroll-http';
import { listEmployees } from '@/lib/payroll-admin';
import { sanitizeEmployee } from '@/lib/payroll';

/** Fichas de empleados (ítem 43). No se borran: se dan de baja con fecha de salida o inactivas. */

const clean = (v: unknown) => String(v ?? '').trim();

async function save(request: NextRequest, mode: 'create' | 'update') {
  const body = await request.json().catch(() => ({}));
  const companyId = clean(body.companyId);
  if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
  const uid = await authorizePayroll(request, companyId, 'editar empleados');
  const parsed = sanitizeEmployee(body.employee ?? body);
  if ('error' in parsed) throw httpError(400, parsed.error);
  const emp = parsed.employee;
  if (emp.centroCostoId) {
    const { centers } = await loadCostCenters(companyId);
    if (!centers.some((c) => c.id === emp.centroCostoId && c.active)) throw httpError(400, 'El centro de costo no existe o está inactivo.');
  }
  const col = adminDb.collection('companies').doc(companyId).collection('empleados');
  const id = mode === 'update' ? clean(body.id) : col.doc().id;
  if (mode === 'update' && (!id || !(await col.doc(id).get()).exists)) throw httpError(404, 'Empleado no encontrado.');
  const duplicado = (await listEmployees(companyId)).find((e) => e.cedula === emp.cedula && e.id !== id);
  if (duplicado) throw httpError(409, `Ya existe un empleado con esa cédula (${duplicado.nombre}).`);
  await col.doc(id).set(
    { ...emp, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid, ...(mode === 'create' ? { createdAt: FieldValue.serverTimestamp(), createdBy: uid } : {}) },
    { merge: true }
  );
  await createAuditRecordAdmin({ companyId, uid, action: mode, module: 'nomina', description: `${mode === 'create' ? 'Creó' : 'Actualizó'} la ficha de ${emp.nombre}.` });
  return NextResponse.json({ success: true, id });
}

export async function GET(request: NextRequest) {
  try {
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    await authorizePayroll(request, companyId, 'ver empleados');
    return NextResponse.json({ employees: await listEmployees(companyId) });
  } catch (error: any) {
    return payrollFailure(error, 'No se pudieron cargar los empleados.');
  }
}

export async function POST(request: NextRequest) {
  try {
    return await save(request, 'create');
  } catch (error: any) {
    return payrollFailure(error, 'No se pudo crear el empleado.');
  }
}

export async function PATCH(request: NextRequest) {
  try {
    return await save(request, 'update');
  } catch (error: any) {
    return payrollFailure(error, 'No se pudo actualizar el empleado.');
  }
}
