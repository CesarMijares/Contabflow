import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, it, before } from 'node:test';
import forge from 'node-forge';
import { DOMParser } from '@xmldom/xmldom';
import { SignedXml } from 'xml-crypto';

import { buildInvoiceXml, createAccessKey, signXml } from '../src/lib/sri';
import { decryptSecret, encryptSecret, isEncryptedSecret } from '../src/lib/secret-box';
import {
  assertUsableCertificate,
  readCertificatePassword,
  resolveCertificatePathname,
} from '../src/lib/sri-certificate';

/** Certificado de prueba autofirmado (no es un certificado real del SRI). */
function makeP12(password: string, { daysValid = 365, offsetDays = 0 } = {}) {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  const start = new Date(Date.now() + offsetDays * 864e5);
  cert.validity.notBefore = start;
  cert.validity.notAfter = new Date(start.getTime() + daysValid * 864e5);
  const attrs = [{ name: 'commonName', value: 'PRUEBA CONTABFLOW' }, { name: 'countryName', value: 'EC' }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, { algorithm: '3des' });
  return Buffer.from(forge.asn1.toDer(asn1).getBytes(), 'binary');
}

function sampleInvoiceXml() {
  const accessKey = createAccessKey({
    fechaEmision: '2026-12-02',
    ruc: '1760758613001',
    ambiente: 'pruebas',
    establecimiento: '001',
    puntoEmision: '001',
    secuencial: '000000001',
  });
  const xml = buildInvoiceXml({
    company: { name: 'MIJARES GUEVARA CESAR ENRIQUE', ruc: '1760758613001' },
    firma: {
      ambiente: 'pruebas',
      codigo_establecimiento: '001',
      punto_emision: '001',
      direccion_matriz: 'Ambato',
      direccion_establecimiento: 'Ambato',
      nombre_comercial: 'IATALENTHUB',
    },
    obligaciones: { obligado_contabilidad: false },
    invoice: {
      numero: '001-001-000000001',
      fechaEmision: '2026-12-02',
      clienteNombre: 'Cliente & Asociados',
      clienteIdentificacion: '1712345678',
      subtotal: 100,
      descuentoTotal: 0,
      ivaTotal: 15,
      total: 115,
      items: [
        { codigo: 'SRV-1', descripcion: 'Servicio de prueba', cantidad: 1, precioUnitario: 100, descuento: 0, tarifaIva: 15, total: 100 },
      ],
    },
    accessKey,
  });
  return { xml, accessKey };
}

function verify(signedXml: string) {
  const doc = new DOMParser().parseFromString(signedXml, 'text/xml');
  const signature = doc.getElementsByTagNameNS('http://www.w3.org/2000/09/xmldsig#', 'Signature')[0];
  assert.ok(signature, 'el XML firmado debe tener ds:Signature');
  const cert = doc.getElementsByTagNameNS('http://www.w3.org/2000/09/xmldsig#', 'X509Certificate')[0].textContent!.replace(/\s+/g, '');
  const pem = `-----BEGIN CERTIFICATE-----\n${cert.match(/.{1,64}/g)!.join('\n')}\n-----END CERTIFICATE-----\n`;
  const sig = new SignedXml({ publicCert: pem, getCertFromKeyInfo: () => pem });
  sig.loadSignature(signature as unknown as Node);
  return sig.checkSignature(signedXml);
}

describe('firma electrónica XAdES-BES (SRI)', () => {
  const password = 'Clave-de-prueba-123';
  let p12: Buffer;

  before(() => {
    p12 = makeP12(password);
  });

  it('firma una factura con estructura XAdES-BES y la firma se puede verificar', () => {
    const { xml } = sampleInvoiceXml();
    const signed = signXml({ xml, p12, password });

    assert.match(signed, /<ds:Signature[^>]*Id="Signature/);
    assert.match(signed, /<etsi:SignedProperties|<xades:SignedProperties|SignedProperties/);
    assert.match(signed, /SigningCertificate/);
    assert.match(signed, /<ds:SignatureMethod Algorithm="http:\/\/www\.w3\.org\/2000\/09\/xmldsig#rsa-sha1"/);
    assert.match(signed, /enveloped-signature/);
    assert.ok(signed.trim().endsWith('</factura>'));
    assert.equal(verify(signed), true);
  });

  it('detecta si alguien altera la factura después de firmarla', () => {
    const { xml } = sampleInvoiceXml();
    const signed = signXml({ xml, p12, password });
    const tampered = signed.replace('<importeTotal>115.00</importeTotal>', '<importeTotal>1.00</importeTotal>');
    assert.notEqual(tampered, signed);
    assert.throws(() => {
      if (!verify(tampered)) throw new Error('firma inválida');
    });
  });

  it('rechaza una contraseña incorrecta con un mensaje claro', () => {
    const { xml } = sampleInvoiceXml();
    assert.throws(() => signXml({ xml, p12, password: 'otra' }), /contraseña/i);
  });

  it('valida el certificado antes de emitir: contraseña, vencido y aún no vigente', async () => {
    await assertUsableCertificate(p12, password);
    await assert.rejects(assertUsableCertificate(p12, 'mala'), /contraseña/i);
    const vencido = makeP12(password, { daysValid: 10, offsetDays: -20 });
    await assert.rejects(assertUsableCertificate(vencido, password), /venció/);
    const futuro = makeP12(password, { daysValid: 10, offsetDays: 5 });
    await assert.rejects(assertUsableCertificate(futuro, password), /todavía no está vigente/);
  });
});

describe('cifrado de la contraseña del certificado', () => {
  before(() => {
    process.env.FIRMA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  });

  it('cifra y descifra sin guardar el texto en claro', () => {
    const stored = encryptSecret('Mi$Clave');
    assert.ok(isEncryptedSecret(stored));
    assert.ok(!stored.includes('Mi$Clave'));
    assert.notEqual(encryptSecret('Mi$Clave'), stored, 'cada cifrado usa un IV distinto');
    assert.equal(decryptSecret(stored), 'Mi$Clave');
  });

  it('falla si el valor cifrado fue alterado', () => {
    const stored = encryptSecret('Mi$Clave');
    const parts = stored.split(':');
    const data = Buffer.from(parts[4], 'base64url');
    data[0] ^= 1;
    parts[4] = data.toString('base64url');
    assert.throws(() => decryptSecret(parts.join(':')));
  });

  it('falla con otra clave de cifrado', () => {
    const stored = encryptSecret('Mi$Clave');
    process.env.FIRMA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
    assert.throws(() => decryptSecret(stored));
  });

  it('exige la variable de entorno con 32 bytes', () => {
    const previous = process.env.FIRMA_ENCRYPTION_KEY;
    delete process.env.FIRMA_ENCRYPTION_KEY;
    assert.throws(() => encryptSecret('x'), /FIRMA_ENCRYPTION_KEY/);
    process.env.FIRMA_ENCRYPTION_KEY = Buffer.from('corta').toString('base64');
    assert.throws(() => encryptSecret('x'), /32 bytes/);
    process.env.FIRMA_ENCRYPTION_KEY = previous;
  });

  it('marca para migrar las contraseñas antiguas en texto plano', () => {
    assert.deepEqual(readCertificatePassword('antigua'), { password: 'antigua', needsMigration: true });
    const stored = encryptSecret('nueva');
    assert.deepEqual(readCertificatePassword(stored), { password: 'nueva', needsMigration: false });
    assert.deepEqual(readCertificatePassword(undefined), { password: '', needsMigration: false });
  });
});

describe('ubicación del certificado', () => {
  it('solo acepta certificados de la carpeta de la propia empresa', () => {
    assert.equal(
      resolveCertificatePathname('emp1', { certificado_pathname: 'company-assets/emp1/certificado/1-firma.p12' }),
      'company-assets/emp1/certificado/1-firma.p12'
    );
    assert.equal(resolveCertificatePathname('emp1', { certificado_pathname: 'company-assets/emp2/certificado/1-firma.p12' }), null);
    assert.equal(resolveCertificatePathname('emp1', { certificado_pathname: 'company-assets/emp1/certificado/../../emp2/x.p12' }), null);
    assert.equal(resolveCertificatePathname('emp1', { certificado_pathname: 'company-assets/emp1/logo/x.png' }), null);
  });

  it('recupera el pathname de configuraciones antiguas que solo guardaban la URL interna', () => {
    const url = `/api/blob/file?companyId=emp1&pathname=${encodeURIComponent('company-assets/emp1/certificado/9-f.p12')}`;
    assert.equal(resolveCertificatePathname('emp1', { certificado_url: url }), 'company-assets/emp1/certificado/9-f.p12');
    assert.equal(resolveCertificatePathname('emp1', { certificado_url: 'https://evil.example/x.p12' }), null);
  });
});
