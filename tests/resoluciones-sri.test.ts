/** H-02, H-03 y H-21: número de resolución de agente de retención y contribuyente especial. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { agenteRetencionXml, contribuyenteEspecialXml, resolucionAgente, resolucionEspecial } from '../src/lib/resoluciones-sri';
import { leyendas, problemaResolucion } from '../src/lib/perfil-tributario';

test('del número completo de la resolución sale el que acepta el XML', () => {
  assert.equal(resolucionAgente('NAC-DNCRASC20-00000001'), '1');
  assert.equal(resolucionAgente(' 00000012 '), '12');
  for (const malo of ['', '0', 'NAC', 'NAC-ABC', '123456789', 'NAC-GEN-123456789', '12 34']) assert.equal(resolucionAgente(malo), '', malo);
  assert.equal(resolucionEspecial('12345'), '12345');
  assert.equal(resolucionEspecial('NAC-PCTRSGE14-00012'), '');
});

test('solo sale lo que está marcado y tiene número', () => {
  assert.match(agenteRetencionXml({ agente_retencion: true, agente_retencion_resolucion: 'NAC-DNCRASC20-00000001' }), /<agenteRetencion>1<\/agenteRetencion>/);
  assert.equal(agenteRetencionXml({ agente_retencion: false, agente_retencion_resolucion: '1' }), '');
  assert.equal(agenteRetencionXml({ agente_retencion: true }), '');
  assert.equal(contribuyenteEspecialXml({ contribuyente_especial: true, contribuyente_especial_resolucion: '1-2' }), '');
});

test('el asistente avisa del número que no sirve y no muestra «[resolución]»', () => {
  assert.equal(problemaResolucion('agente', ''), '');
  assert.match(problemaResolucion('agente', 'abc'), /resolución completa/);
  assert.match(problemaResolucion('especial', ''), /número de resolución/);
  assert.deepEqual(leyendas('general', { agente: true, especial: true }, {}), []);
  assert.deepEqual(leyendas('general', { agente: true }, { agente: 'NAC-DNCRASC20-00000001' }), ['Agente de Retención Resolución No. 1']);
});

test('los seis comprobantes llevan el dato en infoTributaria', () => {
  const sri = readFileSync('src/lib/sri.ts', 'utf8');
  assert.equal(sri.match(/<\/dirMatriz>\$\{agenteRetencionXml\(obligaciones\)\}/g)?.length, 6);
});
