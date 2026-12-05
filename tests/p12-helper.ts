import forge from 'node-forge';

/** Certificado de prueba autofirmado (no es un certificado real del SRI). */
export function makeP12(password: string, { daysValid = 365, offsetDays = 0 } = {}) {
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
