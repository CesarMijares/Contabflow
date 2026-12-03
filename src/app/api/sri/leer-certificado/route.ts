import { fechaEcuador } from '@/lib/fecha-ecuador';
import { enforceRateLimit } from '@/lib/rate-limit';
import { accessDeniedResponse } from '@/lib/http-error';
import { NextRequest, NextResponse } from 'next/server';
import { requireCompanyRole } from '@/lib/api-access';
import { adminAuth } from '@/lib/firebase-admin';
import { resolveCertificatePathname } from '@/lib/sri-certificate';
import { readCertificate } from '@/lib/sri-certificate-store';

/**
 * Lee la vigencia y el titular del certificado .p12 que la empresa acaba de cargar.
 *
 * Seguridad:
 * - Exige sesión y un rol con permiso sobre la configuración fiscal de esa empresa.
 * - Solo lee blobs dentro de company-assets/<companyId>/certificado/ (no URLs externas).
 * - La contraseña, si llega, se usa solo en memoria y no se registra.
 */
export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }
    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    await enforceRateLimit('certificate', decoded.uid);

    const body = await req.json();
    const companyId = String(body.companyId || '').trim();
    const password = typeof body.password === 'string' ? body.password : '';

    if (!companyId) {
      return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite consultar el certificado de firma.'
    );

    const pathname = resolveCertificatePathname(companyId, {
      certificado_pathname: String(body.pathname || ''),
    });
    if (!pathname) {
      return NextResponse.json({ error: 'Certificado no válido para esta empresa.' }, { status: 400 });
    }

    const p12Buffer = await readCertificate(companyId, pathname);
    const forge = (await import('node-forge')).default;

    let fecha_vigencia = '';
    let propietario = '';

    try {
      const p12Asn1 = forge.asn1.fromDer(forge.util.createBuffer(p12Buffer.toString('binary')));
      const p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, false, password);
      const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag];
      const cert = certBags?.find((bag) => bag.cert)?.cert;
      if (cert) {
        fecha_vigencia = fechaEcuador(cert.validity.notAfter);
        propietario = cert.subject.attributes
          .map((attribute) => `${attribute.shortName}=${attribute.value}`)
          .join(', ');
      }
    } catch {
      // Sin contraseña (o con una incorrecta) muchos .p12 no dejan leer el certificado:
      // se devuelve vacío y la vigencia se muestra cuando el usuario guarde la contraseña.
    }

    return NextResponse.json({ fecha_vigencia, propietario });
  } catch (error) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    console.error('Error leyendo certificado:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Error procesando certificado' }, { status: 500 });
  }
}
