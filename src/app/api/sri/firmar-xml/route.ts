// src/app/api/sri/firmar-xml/route.ts
// Firma un XML con el certificado .p12 usando XAdES-BES (estándar SRI Ecuador)
import { NextRequest, NextResponse } from 'next/server'

export async function POST(req: NextRequest) {
  try {
    const { xml, certificado_url, password } = await req.json()

    if (!xml)              return NextResponse.json({ error: 'XML requerido' }, { status: 400 })
    if (!certificado_url)  return NextResponse.json({ error: 'Certificado requerido' }, { status: 400 })
    if (!password)         return NextResponse.json({ error: 'Contraseña requerida' }, { status: 400 })

    // Descargar certificado
    const res    = await fetch(certificado_url)
    const buffer = Buffer.from(await res.arrayBuffer())

    const forge = await import('node-forge')

    // Parsear .p12
    const p12Base64 = buffer.toString('base64')
    const p12Der    = forge.util.decode64(p12Base64)
    const p12Asn1   = forge.asn1.fromDer(p12Der)
    const p12       = forge.pkcs12.pkcs12FromAsn1(p12Asn1, false, password)

    // Extraer clave privada y certificado
    const keyBags  = p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })
    const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })

    const privateKey = keyBags[forge.pki.oids.pkcs8ShroudedKeyBag]?.[0]?.key
    const cert       = certBags[forge.pki.oids.certBag]?.[0]?.cert

    if (!privateKey || !cert) {
      return NextResponse.json({ error: 'No se pudo extraer la clave del certificado. Verifique la contraseña.' }, { status: 400 })
    }

    // Firmar el XML con XAdES-BES
    // Implementación básica — en producción usar librería xades-js o similar
    const certDer    = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes()
    const certBase64 = forge.util.encode64(certDer)

    // Hash del documento
    const md = forge.md.sha1.create()
    md.update(xml)
    const docHash = forge.util.encode64(md.digest().getBytes())

    // Firma digital
    const signature = privateKey.sign(md)
    const signatureBase64 = forge.util.encode64(signature)

    // XML firmado (estructura XAdES-BES simplificada)
    const xmlFirmado = xml.replace(
      '</factura>',
      `<ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
        <ds:SignedInfo>
          <ds:CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"/>
          <ds:SignatureMethod Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"/>
          <ds:Reference URI="">
            <ds:DigestMethod Algorithm="http://www.w3.org/2000/09/xmldsig#sha1"/>
            <ds:DigestValue>${docHash}</ds:DigestValue>
          </ds:Reference>
        </ds:SignedInfo>
        <ds:SignatureValue>${signatureBase64}</ds:SignatureValue>
        <ds:KeyInfo>
          <ds:X509Data>
            <ds:X509Certificate>${certBase64}</ds:X509Certificate>
          </ds:X509Data>
        </ds:KeyInfo>
      </ds:Signature>
    </factura>`
    )

    return NextResponse.json({ xml_firmado: xmlFirmado })
  } catch (error: any) {
    console.error('Error firmando XML:', error)
    return NextResponse.json(
      { error: error.message || 'Error al firmar el documento' },
      { status: 500 }
    )
  }
}
