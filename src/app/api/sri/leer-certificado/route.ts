// src/app/api/sri/leer-certificado/route.ts
import { NextRequest, NextResponse } from 'next/server'

export async function POST(req: NextRequest) {
  try {
    const { url, companyId } = await req.json()
    if (!url) return NextResponse.json({ error: 'URL requerida' }, { status: 400 })

    // Descargar el archivo .p12
    const res = await fetch(url)
    const buffer = await res.arrayBuffer()
    const p12Buffer = Buffer.from(buffer)

    // Leer metadata con node-forge
    const forge = await import('node-forge')
    
    // Intentar leer sin contraseña primero para obtener metadata
    // En producción se necesitará la contraseña del certificado
    let fecha_vigencia = ''
    let propietario    = ''

    try {
      // Convertir a base64 para procesamiento
      const p12Base64 = p12Buffer.toString('base64')
      const p12Der    = forge.util.decode64(p12Base64)
      const p12Asn1   = forge.asn1.fromDer(p12Der)
      const p12       = forge.pkcs12.pkcs12FromAsn1(p12Asn1, false, '')

      // Extraer certificados
      const bags = p12.getBags({ bagType: forge.pki.oids.certBag })
      const certBags = bags[forge.pki.oids.certBag]

      if (certBags && certBags.length > 0) {
        const cert = certBags[0].cert
        if (cert) {
          fecha_vigencia = cert.validity.notAfter.toISOString().split('T')[0]
          // Construir propietario desde el subject
          const subject = cert.subject.attributes
            .map((a: any) => `${a.shortName}=${a.value}`)
            .join(', ')
          propietario = subject
        }
      }
    } catch {
      // Si falla con contraseña vacía, retornar sin metadata
      // El usuario deberá ingresar la contraseña manualmente
    }

    return NextResponse.json({ fecha_vigencia, propietario })
  } catch (error) {
    console.error('Error leyendo certificado:', error)
    return NextResponse.json({ error: 'Error procesando certificado' }, { status: 500 })
  }
}
