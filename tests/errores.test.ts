/** Errores 500: los mensajes internos no llegan al navegador; los de negocio sí. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeErrorMessage } from '../src/lib/http-error';

const silencio = <T>(fn: () => T) => {
  const original = console.error;
  console.error = () => {};
  try {
    return fn();
  } finally {
    console.error = original;
  }
};

test('mensajes internos se reemplazan por uno genérico con referencia', () => {
  for (const interno of [
    '9 FAILED_PRECONDITION: The query requires an index. You can create it here: https://console.firebase.google.com/...',
    "Cannot read properties of undefined (reading 'data')",
    'TypeError: x.map is not a function',
    'fetch failed',
    'connect ECONNREFUSED 127.0.0.1:443',
    'Value for argument "documentPath" is not a valid resource path.',
    'ENOENT: no such file or directory, open /var/task/public/templates/x.xlsx',
  ]) {
    const r = silencio(() => safeErrorMessage(new Error(interno), 'No se pudo guardar la factura.'));
    assert.match(r, /^No se pudo guardar la factura\. \(ref\. [A-Z0-9]{6}\)$/, interno);
  }
});

test('mensajes de negocio en español se muestran tal cual', () => {
  for (const negocio of [
    'No existe una cuenta de ventas en el plan de cuentas.',
    'La fecha de emisión no puede ser posterior a hoy.',
    'El periodo 2025-12 está cerrado.',
  ]) {
    assert.equal(safeErrorMessage(new Error(negocio), 'x'), negocio);
  }
});

test('sin mensaje, el texto por defecto', () => {
  assert.equal(safeErrorMessage(null, 'Falló.'), 'Falló.');
  assert.equal(safeErrorMessage({}, 'Falló.'), 'Falló.');
});
