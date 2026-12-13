/**
 * XML del anexo RDEP (ítem 44 pendiente, esquema «RDEP 2023» del SRI). Función pura.
 *
 * Orden y tipos según el esquema oficial (tests/fixtures/sri/rdep-2023.xsd; las pruebas validan cada XML
 * generado con xmllint). Reglas del esquema que importan aquí:
 * - Apellidos y nombres solo con letras sin tilde y espacios ([A-Za-z\s]{2,100}): se quitan tildes y la ñ pasa a n.
 * - Montos con 2 decimales y nunca negativos.
 * - Un empleado no puede repetirse (misma identificación y tipo).
 *
 * Valores por defecto (no se registran todavía en ContabFlow): residente en Ecuador (01, país 593), sin convenio
 * de doble imposición (NA), sin discapacidad (04, 0 %, N), sin salario neto (1), empleador privado y IESS.
 */
import type { GastosDetalle } from '@/lib/payroll';
import type { RdepEmployee } from '@/lib/f103-rdep';

export const RDEP_SCHEMA = 'RDEP 2023';

const money = (n: unknown) => {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return (v < 0 ? 0 : v).toFixed(2);
};

/** Solo letras ASCII y espacios, como exige el esquema. */
export function asciiName(text: string) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[ñÑ]/g, (c) => (c === 'ñ' ? 'n' : 'N'))
    .replace(/[^A-Za-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
}

/**
 * Apellidos y nombres. Si la ficha no los tiene por separado, se toma «Apellido1 Apellido2 Nombres…»
 * (las dos primeras palabras como apellidos) y se avisa para revisar.
 */
export function splitName(e: Pick<RdepEmployee, 'nombre' | 'apellidos' | 'nombres'>) {
  if (e.apellidos && e.nombres) return { apellidos: asciiName(e.apellidos), nombres: asciiName(e.nombres), automatico: false };
  const partes = asciiName(e.nombre).split(' ').filter(Boolean);
  if (partes.length <= 1) return { apellidos: partes[0] ?? '', nombres: partes[0] ?? '', automatico: true };
  const corte = partes.length >= 4 ? 2 : 1;
  return { apellidos: partes.slice(0, corte).join(' '), nombres: partes.slice(corte).join(' '), automatico: true };
}

const tag = (name: string, value: string, indent: string) => `${indent}<${name}>${value}</${name}>`;

export type RdepXmlInput = {
  ruc: string;
  year: number;
  /** Código de establecimiento (3 dígitos). */
  estab: string;
  empleados: RdepEmployee[];
};

export type RdepXmlResult = { xml: string | null; errores: string[]; avisos: string[] };

export function buildRdepXml(input: RdepXmlInput): RdepXmlResult {
  const errores: string[] = [];
  const avisos: string[] = [];
  const ruc = String(input.ruc ?? '').replace(/\D/g, '');
  if (ruc.length !== 13) errores.push('El RUC de la empresa debe tener 13 dígitos (Configuración fiscal).');
  if (!Number.isInteger(input.year) || input.year < 2004) errores.push('Año no válido.');
  const estab = /^\d{3}$/.test(String(input.estab)) ? String(input.estab) : '001';

  const vistos = new Set<string>();
  const bloques: string[] = [];
  const empleados = input.empleados.filter((e) => e.meses > 0 || e.sueldos > 0 || e.decimoTercero > 0 || e.decimoCuarto > 0 || e.fondosReserva > 0);
  if (!empleados.length) avisos.push('No hay ingresos de empleados en el año: el anexo sale sin detalle.');

  for (const e of empleados) {
    const id = String(e.cedula ?? '').replace(/\D/g, '');
    if (!/^\d{10}$/.test(id)) {
      errores.push(`${e.nombre}: la cédula debe tener 10 dígitos.`);
      continue;
    }
    if (vistos.has(id)) {
      errores.push(`${e.nombre}: la cédula ${id} está repetida en otra ficha.`);
      continue;
    }
    vistos.add(id);
    const n = splitName(e);
    if (n.apellidos.length < 2 || n.nombres.length < 2) {
      errores.push(`${e.nombre}: escribe apellidos y nombres en la ficha del empleado.`);
      continue;
    }
    if (n.automatico) avisos.push(`${e.nombre}: se tomó «${n.apellidos}» como apellidos y «${n.nombres}» como nombres. Revísalo en la ficha.`);

    const g: GastosDetalle = e.gastosDetalle ?? { vivienda: 0, salud: 0, educacion: 0, alimentacion: 0, vestimenta: 0, turismo: 0 };
    const sumaRubros = Object.values(g).reduce((s, v) => s + (Number(v) || 0), 0);
    if ((Number(e.gastosProyectados) || 0) > 0 && sumaRubros <= 0) {
      errores.push(`${e.nombre}: el anexo pide los gastos personales por rubro (vivienda, salud, educación…). Complétalos en la ficha.`);
      continue;
    }
    if (!e.cuadra) avisos.push(`${e.nombre}: lo retenido no cuadra con el impuesto del año (diferencia ${money(e.diferencia)}).`);
    if (e.mesesFaltantes.length) avisos.push(`${e.nombre}: meses sin rol aprobado (${e.mesesFaltantes.join(', ')}).`);

    const gravado = (Number(e.sueldos) || 0) + (Number(e.sobresueldos) || 0);
    const i3 = '\t\t\t';
    const i4 = '\t\t\t\t';
    bloques.push(
      [
        '\t\t<datRetRelDep>',
        `${i3}<empleado>`,
        tag('benGalpg', 'NO', i4),
        tag('numCargRebGastPers', String(Math.max(0, Math.min(5, Math.round(Number(e.cargas) || 0)))), i4),
        tag('tipIdRet', 'C', i4),
        tag('idRet', id, i4),
        tag('apellidoTrab', n.apellidos, i4),
        tag('nombreTrab', n.nombres, i4),
        tag('estab', estab, i4),
        tag('residenciaTrab', '01', i4),
        tag('paisResidencia', '593', i4),
        tag('aplicaConvenio', 'NA', i4),
        tag('tipoTrabajDiscap', '04', i4),
        tag('porcentajeDiscap', '0', i4),
        tag('tipIdDiscap', 'N', i4),
        `${i3}</empleado>`,
        // Ingresos
        tag('suelSal', money(e.sueldos), i3),
        tag('sobSuelComRemu', money(e.sobresueldos), i3),
        tag('partUtil', money(0), i3),
        tag('intGrabGen', money(0), i3),
        tag('impRentEmpl', money(0), i3),
        tag('decimTer', money(e.decimoTercero), i3),
        tag('decimCuar', money(e.decimoCuarto), i3),
        tag('fondoReserva', money(e.fondosReserva), i3),
        tag('salarioDigno', money(0), i3),
        tag('otrosIngRenGrav', money(0), i3),
        tag('ingGravConEsteEmpl', money(gravado), i3),
        // Gastos
        tag('sisSalNet', '1', i3),
        tag('apoPerIess', money(e.aportePersonal), i3),
        tag('aporPerIessConOtrosEmpls', money(0), i3),
        tag('deducVivienda', money(g.vivienda), i3),
        tag('deducSalud', money(g.salud), i3),
        tag('deducEducartcult', money(g.educacion), i3),
        tag('deducAliement', money(g.alimentacion), i3),
        tag('deducVestim', money(g.vestimenta), i3),
        tag('deduccionTurismo', money(g.turismo), i3),
        tag('exoDiscap', money(0), i3),
        tag('exoTerEd', money(0), i3),
        // Resumen impositivo
        tag('basImp', money(e.baseImponible), i3),
        tag('impRentCaus', money(e.impuestoCausado), i3),
        tag('rebajaGastosPersonales', money(e.rebaja), i3),
        tag('impuestoRentaRebajaGastosPersonales', money(e.impuestoNeto), i3),
        tag('valRetAsuOtrosEmpls', money(0), i3),
        tag('valImpAsuEsteEmpl', money(0), i3),
        tag('valRet', money(e.retenido), i3),
        '\t\t</datRetRelDep>',
      ].join('\n')
    );
  }

  if (empleados.length) {
    avisos.push('Utilidades, ingresos con otros empleadores, discapacidad y tercera edad salen en cero: si aplican, corrígelos en el programa del SRI antes de enviar.');
  }
  if (errores.length) return { xml: null, errores, avisos };

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rdep>',
    tag('numRuc', ruc, '\t'),
    tag('anio', String(input.year), '\t'),
    tag('tipoEmpleador', 'PRIVADO_MIXTO', '\t'),
    tag('enteSegSocial', 'IESS', '\t'),
    ...(bloques.length ? ['\t<retRelDep>', ...bloques, '\t</retRelDep>'] : []),
    '</rdep>',
    '',
  ].join('\n');
  return { xml, errores, avisos };
}
