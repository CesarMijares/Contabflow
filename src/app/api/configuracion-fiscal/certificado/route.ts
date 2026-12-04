import { createHash } from 'node:crypto';
import { enforceRateLimit } from '@/lib/rate-limit';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { NextRequest, NextResponse } from 'next/server';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { FIRESTORE_CERT_MARKER, assertP12File, encryptCertificate } from '@/lib/sri-certificate';
import { certificateDoc } from '@/lib/sri-certificate-store';

/**
 * Sube el certificado .p12 de firma electrónica y lo guarda CIFRADO en Firestore.
 * El navegador nunca vuelve a recibir el archivo; solo el servidor lo descifra para firmar.
 */
export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }
    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    await enforceRateLimit('certificate', decoded.uid);

    const formData = await request.formData();
    const companyId = String(formData.get('companyId') || '').trim();
    const file = formData.get('file');
    if (!companyId || !(file instanceof File)) {
      return NextResponse.json({ error: 'Empresa y archivo son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite cargar el certificado de firma.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Configuracion fiscal', 'cargar el certificado de firma');

    const bytes = Buffer.from(await file.arrayBuffer());
    try {
      await assertP12File(file.name, bytes);
    } catch (error) {
      const accessDenied = accessDeniedResponse(error);
      if (accessDenied) return accessDenied;
      return NextResponse.json({ error: (error as Error).message }, { status: 400 });
    }

    const ts = new Date().toISOString();
    const nombre = file.name.replace(/[^\w.\- ]+/g, '_').slice(0, 120);
    const batch = adminDb.batch();
    batch.set(certificateDoc(companyId), {
      p12_cifrado: encryptCertificate(bytes),
      nombre,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      subido_at: ts,
      subido_por: decoded.uid,
    });
    // Archivo nuevo: queda "Sin verificar" hasta guardar con la contraseña correcta.
    batch.set(
      adminDb.collection('companies').doc(companyId).collection('config').doc('perfil_firma'),
      {
        certificado_pathname: FIRESTORE_CERT_MARKER,
        certificado_nombre: nombre,
        certificado_url: FieldValue.delete(),
        certificado_verificado_at: FieldValue.delete(),
        certificado_verificado_para: FieldValue.delete(),
        fecha_vigencia: FieldValue.delete(),
        propietario: FieldValue.delete(),
        updated_at: ts,
      },
      { merge: true }
    );
    await batch.commit();

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'CONFIGURAR',
      module: 'Configuracion Fiscal',
      description: `Cargó el certificado de firma electrónica ${nombre}.`,
    });

    return NextResponse.json({ pathname: FIRESTORE_CERT_MARKER, nombre }, { status: 201 });
  } catch (error) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    const err = error as Error & { status?: number };
    console.error('Error cargando certificado:', err.message);
    return NextResponse.json(
      { error: safeErrorMessage(err, 'No se pudo cargar el certificado.') },
      { status: Number(err.status) || 500 }
    );
  }
}
