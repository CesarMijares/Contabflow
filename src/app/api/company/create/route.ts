import { NextRequest, NextResponse } from 'next/server';
import { adminDb, adminAuth } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import admin from 'firebase-admin';
import { computePlanWindow, normalizeBillingPlan } from '@/lib/billing';

// Plan de cuentas básico
const defaultChartOfAccounts = [
  { code: "1000", name: "Efectivo", type: "ASSET", nature: "DEBIT", parentId: null },
  { code: "1100", name: "Bancos", type: "ASSET", nature: "DEBIT", parentId: null },
  { code: "1200", name: "Cuentas por Cobrar", type: "ASSET", nature: "DEBIT", parentId: null },
  { code: "2000", name: "Cuentas por Pagar", type: "LIABILITY", nature: "CREDIT", parentId: null },
  { code: "3000", name: "Capital", type: "EQUITY", nature: "CREDIT", parentId: null },
  { code: "4000", name: "Ingresos", type: "INCOME", nature: "CREDIT", parentId: null },
  { code: "5000", name: "Gastos", type: "EXPENSE", nature: "DEBIT", parentId: null }
];

export async function POST(request: NextRequest) {
  console.log("🚀 === INICIO createCompany API ===");
  
  try {
    // 1. VERIFICAR AUTENTICACIÓN
    console.log("1️⃣ Verificando autenticación...");
    const authHeader = request.headers.get('authorization');
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: 401 }
      );
    }

    const token = authHeader.split('Bearer ')[1];
    let decodedToken;
    
    try {
      decodedToken = await adminAuth.verifyIdToken(token);
    } catch (error) {
      console.error("❌ Token inválido:", error);
      return NextResponse.json(
        { error: 'Token inválido' },
        { status: 401 }
      );
    }

    const uid = decodedToken.uid;
    console.log("✅ Usuario autenticado:", uid);

    // 2. OBTENER DATOS DE LA EMPRESA
    console.log("2️⃣ Obteniendo datos de la empresa...");
    const body = await request.json();
    const companyData = body;
    
    if (!companyData.companyName) {
      return NextResponse.json(
        { error: 'El nombre de la empresa es obligatorio' },
        { status: 400 }
      );
    }

    console.log("✅ Datos de la empresa:", companyData);

    // 3. CREAR EMPRESA
    console.log("3️⃣ Creando empresa...");
    const companyRef = adminDb.collection("companies").doc();
    const companyId = companyRef.id;
    const normalizedPlan = normalizeBillingPlan(companyData.plan);
    const planWindow = computePlanWindow(normalizedPlan);

    await companyRef.set({
      id: companyId,
      name: companyData.companyName,
      country: companyData.country || "EC",
      currency: companyData.currency || "USD",
      plan: normalizedPlan,
      subscriptionStatus: normalizedPlan !== 'trial' ? 'active' : 'trialing',
      planActivatedAt: admin.firestore.Timestamp.fromDate(planWindow.activatedAt),
      planExpiresAt: admin.firestore.Timestamp.fromDate(planWindow.expiresAt),
      planDurationDays: planWindow.validityDays,
      ruc: companyData.ruc || "",
      ownerId: uid,
      status: "active",
      createdAt: FieldValue.serverTimestamp(),
    });
    console.log("✅ Empresa creada:", companyId);

    // 4. CREAR MEMBRESÍA
    console.log("4️⃣ Creando membresía...");
    await companyRef.collection("users").doc(uid).set({
      role: "owner",
      joinedAt: FieldValue.serverTimestamp(),
    });
    console.log("✅ Membresía creada");

    // 5. CREAR PLAN DE CUENTAS
    console.log("5️⃣ Creando plan de cuentas...");
    const batch = adminDb.batch();
    
    for (const account of defaultChartOfAccounts) {
      const accountRef = companyRef.collection('chart_of_accounts').doc(account.code);
      batch.set(accountRef, {
        code: account.code,
        name: account.name,
        type: account.type,
        balance: 0,
        currency: companyData.currency || "USD",
        isActive: true,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    
    await batch.commit();
    console.log("✅ Plan de cuentas creado:", defaultChartOfAccounts.length);

    // 6. ACTUALIZAR USUARIO
    console.log("6️⃣ Actualizando usuario...");
    const userRef = adminDb.collection("users").doc(uid);
    await userRef.update({
      companyIds: FieldValue.arrayUnion(companyId),
      activeCompanyId: companyId,
      role: "owner",
      plan: normalizedPlan,
      subscriptionStatus: normalizedPlan !== 'trial' ? 'active' : 'trialing',
      planActivatedAt: admin.firestore.Timestamp.fromDate(planWindow.activatedAt),
      planExpiresAt: admin.firestore.Timestamp.fromDate(planWindow.expiresAt),
      planDurationDays: planWindow.validityDays,
      wizard: FieldValue.delete(),
    });
    console.log("✅ Usuario actualizado");

    console.log("🎉 === ÉXITO TOTAL ===");
    
    return NextResponse.json({
      success: true,
      companyId: companyId
    });

  } catch (error: any) {
    console.error("💥 ERROR:", error);
    return NextResponse.json(
      { error: error.message || 'Error al crear la empresa' },
      { status: 500 }
    );
  }
}
