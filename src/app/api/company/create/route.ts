import { NextRequest, NextResponse } from 'next/server';
import { clientIp, enforceRateLimit } from '@/lib/rate-limit';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth } from '@/lib/firebase-admin';
import { provisionCompany } from '@/lib/company-provisioning';
import { validateEcuadorRuc } from '@/lib/ecuador-ruc';
import { recordUsage } from '@/lib/usage-admin';

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    let decodedToken;

    try {
      decodedToken = await adminAuth.verifyIdToken(token);
    } catch (error) {
      console.error('Token invalido:', error);
      return NextResponse.json({ error: 'Token invalido' }, { status: 401 });
    }

    const uid = decodedToken.uid;
    await enforceRateLimit('companyCreate', uid);
    await enforceRateLimit('companyCreateIp', clientIp(request));
    const companyData = await request.json();
    const companyName = String(companyData.companyName || '').trim();
    const legalName = String(companyData.legalName || '').trim();
    const rucValidation = validateEcuadorRuc(String(companyData.ruc || ''));
    if (!rucValidation.ok) {
      return NextResponse.json({ error: rucValidation.message }, { status: 400 });
    }

    const ruc = rucValidation.value;
    const country = String(companyData.country || 'EC').trim();
    const currency = String(companyData.currency || 'USD').trim();

    if (!companyName) {
      return NextResponse.json(
        { error: 'El nombre de la empresa es obligatorio' },
        { status: 400 }
      );
    }

    const { companyId } = await provisionCompany({
      uid,
      companyName,
      legalName,
      ruc,
      country,
      currency,
      plan: companyData.plan,
    });
    await recordUsage(companyId, 'empresa_creada');

    return NextResponse.json({
      success: true,
      companyId,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    console.error('Error creando empresa:', error);
    return NextResponse.json(
      { error: safeErrorMessage(error, 'Error al crear la empresa') },
      { status: 500 }
    );
  }
}
