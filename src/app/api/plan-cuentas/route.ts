import { NextRequest, NextResponse } from 'next/server';
import { adminDb, adminAuth } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';

export async function POST(request: NextRequest) {
  try {
    // 1. Verificar autenticación
    const authHeader = request.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: 401 }
      );
    }

    const token = authHeader.split('Bearer ')[1];
    const decodedToken = await adminAuth.verifyIdToken(token);
    const uid = decodedToken.uid;

    // 2. Obtener datos del body
    const body = await request.json();
    const {
      codigo,
      nombre,
      tipoCuenta,
      cuentaPadre,
      nivelCuenta,
      descripcion,
      companyId,
    } = body;

    // 3. Validaciones
    if (!codigo || !nombre || !tipoCuenta || !companyId) {
      return NextResponse.json(
        { error: 'Faltan campos requeridos' },
        { status: 400 }
      );
    }

    // 4. Verificar que el código no esté duplicado en la empresa
    const cuentasRef = adminDb.collection('planCuentas');
    const duplicado = await cuentasRef
      .where('companyId', '==', companyId)
      .where('codigo', '==', codigo.trim())
      .get();

    if (!duplicado.empty) {
      return NextResponse.json(
        { error: `El código ${codigo} ya existe en el plan de cuentas` },
        { status: 409 }
      );
    }

    // 5. Determinar naturaleza según tipo
    const naturalezaMap: Record<string, string> = {
      activo: 'deudora',
      gasto: 'deudora',
      pasivo: 'acreedora',
      patrimonio: 'acreedora',
      ingreso: 'acreedora',
    };
    const naturaleza = naturalezaMap[tipoCuenta] || 'deudora';

    // 6. Calcular nivel según código
    const nivel = codigo.trim().split('.').length;

    // 7. Crear la cuenta
    const nuevaCuenta = {
      codigo: codigo.trim(),
      nombre: nombre.trim(),
      tipoCuenta,
      naturaleza,
      nivel,
      cuentaPadre: cuentaPadre || null,
      esAcumulativa: nivelCuenta === 'grupo',
      estado: 'activa',
      saldo: 0,
      descripcion: descripcion?.trim() || null,
      companyId,
      createdBy: uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    // 8. Guardar en Firestore
    const docRef = await cuentasRef.add(nuevaCuenta);

    // 9. Respuesta exitosa
    return NextResponse.json(
      {
        success: true,
        message: `Cuenta ${codigo} creada correctamente`,
        id: docRef.id,
        cuenta: {
          id: docRef.id,
          ...nuevaCuenta,
          createdAt: new Date().toISOString(),
        },
      },
      { status: 201 }
    );

  } catch (error: any) {
    console.error('Error en API plan-cuentas:', error);

    // Error de token inválido
    if (error.code === 'auth/id-token-expired' || error.code === 'auth/invalid-id-token') {
      return NextResponse.json(
        { error: 'Sesión expirada. Por favor inicia sesión nuevamente.' },
        { status: 401 }
      );
    }

    return NextResponse.json(
      { error: error.message || 'Error interno del servidor' },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    // 1. Verificar autenticación
    const authHeader = request.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: 401 }
      );
    }

    const token = authHeader.split('Bearer ')[1];
    await adminAuth.verifyIdToken(token);

    // 2. Obtener companyId del query
    const { searchParams } = new URL(request.url);
    const companyId = searchParams.get('companyId');

    if (!companyId) {
      return NextResponse.json(
        { error: 'companyId es requerido' },
        { status: 400 }
      );
    }

    // 3. Obtener cuentas de la empresa
    const snapshot = await adminDb
      .collection('planCuentas')
      .where('companyId', '==', companyId)
      .orderBy('codigo', 'asc')
      .get();

    const cuentas = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
      createdAt: doc.data().createdAt?.toDate?.()?.toISOString() || null,
      updatedAt: doc.data().updatedAt?.toDate?.()?.toISOString() || null,
    }));

    return NextResponse.json({ cuentas }, { status: 200 });

  } catch (error: any) {
    console.error('Error en GET plan-cuentas:', error);
    return NextResponse.json(
      { error: error.message || 'Error interno del servidor' },
      { status: 500 }
    );
  }
      }
