/** H-20: los comprobantes llevan la razón social de Configuración fiscal, no el nombre comercial. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { razonSocialEmisor } from '../src/lib/sri';

test('gana la razón social de Configuración fiscal sobre el nombre visible de la empresa', () => {
  const empresa = { name: 'Ferretería El Constructor', legalName: 'Rosa V.' };
  assert.equal(razonSocialEmisor(empresa, { razon_social: ' Rosa Villacrés ' }), 'Rosa Villacrés');
  assert.equal(razonSocialEmisor(empresa, {}), 'Rosa V.');
  assert.equal(razonSocialEmisor({ name: 'Solo Nombre' }, { razon_social: '' }), 'Solo Nombre');
});

test('los seis comprobantes usan la razón social del emisor', () => {
  for (const ruta of [
    'facturacion/[invoiceId]',
    'notas-credito/[notaId]',
    'notas-debito/[notaId]',
    'retenciones/[retencionId]',
    'guias-remision/[guiaId]',
    'liquidaciones-compra/[liquidacionId]',
  ]) {
    const codigo = readFileSync(`src/app/api/${ruta}/emitir/route.ts`, 'utf8');
    assert.match(codigo, /name: razonSocialEmisor\(company, firma\)/, ruta);
    assert.doesNotMatch(codigo, /name: company\.name/, ruta);
  }
});
