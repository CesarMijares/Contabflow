import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { IGNORAR_ERRORES, scrubEvent, scrubText, scrubValue, sentryBaseOptions, sentryEnvironment } from '../src/lib/sentry-options';

describe('Sentry: filtro de datos personales y secretos', () => {
  it('borra RUC, cédula, clave de acceso, correo, teléfono y tokens de un texto', () => {
    const clave = '0412202601176075861300110010020000000071234567811';
    const jwt = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJhLWRlLXBydWViYQ';
    const texto = `Factura ${clave} de 1790012345001 (cédula 1712345678) para ana.perez@correo.ec, tel +593987654321, auth Bearer ${jwt}, llave re_AbCdEfGh123456`;
    const limpio = scrubText(texto);
    for (const dato of [clave, '1790012345001', '1712345678', 'ana.perez@correo.ec', '987654321', jwt, 're_AbCdEfGh123456']) {
      assert.ok(!limpio.includes(dato), `quedó: ${dato} → ${limpio}`);
    }
    assert.match(limpio, /\[clave-acceso\].*\[ruc\].*\[cedula\].*\[correo\].*\[telefono\].*\[token\].*\[llave\]/);
    // Montos y números cortos se conservan: sirven para depurar.
    assert.equal(scrubText('Total 115.00 en 3 líneas, secuencial 000000123'), 'Total 115.00 en 3 líneas, secuencial 000000123');
  });

  it('borra campos sensibles por nombre en objetos anidados', () => {
    const limpio = scrubValue({
      factura: { total: 115, clienteRuc: '1790012345001', items: [{ descripcion: 'Varilla' }] },
      certificado_password: 'x',
      p12: 'MIIK...',
      nota: 'enviado a ana@x.ec',
    }) as any;
    assert.equal(limpio.factura.total, 115);
    assert.equal(limpio.factura.clienteRuc, '[filtrado]');
    assert.equal(limpio.factura.items[0].descripcion, 'Varilla');
    assert.equal(limpio.certificado_password, '[filtrado]');
    assert.equal(limpio.p12, '[filtrado]');
    assert.equal(limpio.nota, 'enviado a [correo]');
  });

  it('limpia el evento completo: mensaje, excepciones, rastro, petición y usuario', () => {
    const evento = scrubEvent({
      message: 'Fallo con 1790012345001',
      exception: { values: [{ value: 'El cliente ana@x.ec no existe' }] },
      breadcrumbs: [{ message: 'fetch /api/clientes?ruc=1790012345001', data: { url: '/api/x?email=a@b.ec', authorization: 'Bearer abc' } }],
      extra: { body: { password: '123', total: 10 } },
      request: {
        url: 'https://app.contabflow.com/api/facturacion/create?companyId=abc&ruc=1790012345001',
        query_string: 'ruc=1790012345001',
        data: '{"clienteRuc":"1790012345001"}',
        cookies: { session: 'x' },
        headers: { authorization: 'Bearer y' },
      },
      user: { email: 'ana@x.ec', ip_address: '1.2.3.4' },
    });
    const json = JSON.stringify(evento);
    for (const dato of ['1790012345001', 'ana@x.ec', 'a@b.ec', 'Bearer abc', 'Bearer y', '"123"', '1.2.3.4']) {
      assert.ok(!json.includes(dato), `quedó: ${dato}`);
    }
    assert.equal(evento.request!.url, 'https://app.contabflow.com/api/facturacion/create');
    assert.equal(evento.request!.data, undefined);
    assert.equal(evento.user, undefined);
    assert.equal((evento.extra!.body as any).total, 10);
  });

  it('sin DSN o en desarrollo queda apagado; en Vercel separa producción y staging', () => {
    assert.equal(sentryEnvironment('production'), 'production');
    assert.equal(sentryEnvironment('preview'), 'staging');
    assert.equal(sentryEnvironment(undefined), 'development');

    const previo = process.env.VERCEL_ENV;
    try {
      process.env.VERCEL_ENV = 'production';
      assert.equal(sentryBaseOptions(undefined).enabled, false, 'sin DSN no envía nada');
      const prod = sentryBaseOptions('https://abc@o1.ingest.sentry.io/1');
      assert.equal(prod.enabled, true);
      assert.equal(prod.sendDefaultPii, false);
      assert.deepEqual(prod.dataCollection.httpBodies, []);
      assert.equal(prod.dataCollection.cookies, false);
      assert.equal(prod.dataCollection.stackFrameVariables, false);
      delete process.env.VERCEL_ENV;
      assert.equal(sentryBaseOptions('https://abc@o1.ingest.sentry.io/1').enabled, false, 'en desarrollo no envía');
    } finally {
      if (previo === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = previo;
    }
  });

  it('ignora ruido conocido', () => {
    assert.ok(IGNORAR_ERRORES.some((p) => (typeof p === 'string' ? p === 'NEXT_REDIRECT' : p.test('NEXT_REDIRECT'))));
    assert.ok(IGNORAR_ERRORES.some((p) => typeof p !== 'string' && p.test('Failed to fetch')));
  });
});
