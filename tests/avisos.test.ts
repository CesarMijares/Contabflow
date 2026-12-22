import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addToast, toastDuration, type ToastVariant } from '../src/lib/toast-policy';

const t = (id: string, variant: ToastVariant = 'default', createdAt = 0, open = true) => ({ id, variant, createdAt, open });
const ids = (l: { id: string }[]) => l.map((x) => x.id).join('');

test('los errores no se cierran solos, aunque la pantalla pida una duración', () => {
  assert.equal(toastDuration({ variant: 'destructive', duration: 20000 }), Infinity);
  assert.equal(toastDuration({ action: {} }), Infinity);
  assert.equal(toastDuration({}), 5000);
  assert.equal(toastDuration({ variant: 'warning' }), 8000);
});

test('al guardar bien se quita el error anterior, pero no el de la misma acción', () => {
  assert.equal(ids(addToast([t('e', 'destructive', 0)], t('b', 'default', 9000))), 'b');
  assert.equal(ids(addToast([t('e', 'destructive', 8900)], t('b', 'default', 9000))), 'be');
  assert.equal(ids(addToast([t('e', 'destructive', 0)], t('w', 'warning', 9000))), 'we');
});

test('con más de tres avisos, un error sin leer no se pierde', () => {
  assert.equal(ids(addToast([t('3', 'warning'), t('2', 'warning'), t('e', 'destructive')], t('4', 'warning'))), '43e');
  assert.equal(ids(addToast([t('c', 'destructive'), t('b', 'destructive'), t('a', 'destructive')], t('d', 'destructive'))), 'dcb');
  assert.equal(ids(addToast([t('x', 'default', 0, false)], t('n'))), 'n');
});
