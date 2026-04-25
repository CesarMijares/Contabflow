import { NextRequest, NextResponse } from 'next/server';
import { get } from '@vercel/blob';

export async function POST(req: NextRequest) {
  try {
    const { url, pathname } = await req.json();

    if (!url && !pathname) {
      return NextResponse.json({ error: 'URL o pathname requerido' }, { status: 400 });
    }

    let arrayBuffer: ArrayBuffer;

    if (pathname) {
      const result = await get(String(pathname), { access: 'private' });
      if (!result || result.statusCode !== 200 || !result.stream) {
        return NextResponse.json({ error: 'Certificado no encontrado' }, { status: 404 });
      }
      arrayBuffer = await new Response(result.stream).arrayBuffer();
    } else {
      const res = await fetch(String(url));
      arrayBuffer = await res.arrayBuffer();
    }

    const p12Buffer = Buffer.from(arrayBuffer);
    const forge = await import('node-forge');

    let fecha_vigencia = '';
    let propietario = '';

    try {
      const p12Base64 = p12Buffer.toString('base64');
      const p12Der = forge.util.decode64(p12Base64);
      const p12Asn1 = forge.asn1.fromDer(p12Der);
      const p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, false, '');
      const bags = p12.getBags({ bagType: forge.pki.oids.certBag });
      const certBags = bags[forge.pki.oids.certBag];

      if (certBags && certBags.length > 0) {
        const cert = certBags[0].cert;
        if (cert) {
          fecha_vigencia = cert.validity.notAfter.toISOString().split('T')[0];
          propietario = cert.subject.attributes
            .map((a: any) => `${a.shortName}=${a.value}`)
            .join(', ');
        }
      }
    } catch {
      // Si falla sin contraseña, devolvemos solo la carga base.
    }

    return NextResponse.json({ fecha_vigencia, propietario });
  } catch (error) {
    console.error('Error leyendo certificado:', error);
    return NextResponse.json({ error: 'Error procesando certificado' }, { status: 500 });
  }
}
