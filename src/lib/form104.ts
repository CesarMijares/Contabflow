/**
 * Formulario 104 (IVA) — cálculo de casilleros.
 *
 * Fase 1 tributaria (2026-12-26): corregido contra el formulario SRI
 * (actualizado 03-feb-2025) y la guía de llenado (15-jun-2026). Ver
 * contraste-104.md. Decisiones que las fuentes no resuelven y quedan
 * pendientes (no se inventan):
 * - 435 en el numerador del factor 563: el formulario lo incluye y la guía
 *   imprime la fórmula sin 435. Se mantiene incluido, como estaba.
 * - Redondeo de 563 a 4 decimales y factor 1 sin ventas: no constan en
 *   ninguna fuente; se mantiene el comportamiento actual.
 * - 622/623 en 620: la fórmula impresa no incluye -622 ni -623 aunque
 *   aparecen como (-). Se mantiene -622 (como estaba) y no se agrega 623.
 * - 625 (ajuste crédito > 5 años) sigue como parámetro sin efecto.
 *
 * Casilleros que exigen captura nueva y no se alimentan (diferidos):
 * 203/410/420/430 tarifa variable, 423/424 y 526/527 ajustes N/C distinta
 * tarifa, 431/441 no objeto/exentas ventas, 434/444/454 y 535/545/555
 * reembolsos intermediario, 487 tamaño COPCI, 492/623 fusión, 531/541 y
 * 532/542 no objeto/exentas compras, 624, 700-702 ISD exportadores,
 * 880-889 diferido COVID/sector público, 890/897/899/903/904/999
 * sustitutivas (898 pago previo sí entra como parámetro en 902),
 * 115/117/119 conteo de comprobantes recibidos por tipo, agregación
 * semestral RIMPE código 2011. Ventas 0% con derecho a crédito (405/415):
 * el modelo no tiene señal (producto/cliente) para distinguirlas de 403;
 * `daCredito` se respeta si el dato lo trae, pero la captura queda diferida.
 */

export type TarifaIva104 = '0' | '5' | '15';

export type Form104Sale = {
  base: number;
  tarifa: TarifaIva104;
  notaCredito?: number;
  esCredito?: boolean;
  anulada?: boolean;
  daCredito?: boolean;
  /** local (defecto), activo fijo, exportación de bienes o de servicios/derechos. */
  tipo?: 'local' | 'activoFijo' | 'exportacionBienes' | 'exportacionServicios';
  /** Identifica el comprobante: 111/113 cuentan documentos, no líneas. */
  documentoId?: string;
};

export type Form104Purchase = {
  base: number;
  tarifa: TarifaIva104;
  tipo?:
    | 'local'
    | 'activoFijo'
    | 'importacion'
    | 'importacionServicios'
    | 'importacionActivoFijo'
    | 'sinDerecho'
    | 'rise';
  notaCredito?: number;
  sinDerecho?: boolean;
  anulada?: boolean;
  documentoId?: string;
};

/** Retenciones de IVA efectuadas por porcentaje retenido (721-731). */
export type RetencionesIvaEfectuadas104 = {
  cas721?: number; // 10%
  cas723?: number; // 20%
  cas725?: number; // 30%
  cas727?: number; // 50%
  cas729?: number; // 70%
  cas731?: number; // 100%
};

export const TARIFAS_IVA_104: Record<TarifaIva104, { codigo: TarifaIva104; tasa: number; label: string }> = {
  '15': { codigo: '15', tasa: 0.15, label: '15%' },
  '5': { codigo: '5', tasa: 0.05, label: '5%' },
  '0': { codigo: '0', tasa: 0, label: '0%' },
};

export const TABLA_VENCIMIENTO_104: Record<number, number> = {
  1: 10,
  2: 12,
  3: 14,
  4: 16,
  5: 18,
  6: 20,
  7: 22,
  8: 24,
  9: 26,
  0: 28,
};

export const r2 = (value: unknown) => {
  const next = Number(value ?? 0);
  return Number.isFinite(next) ? Number(next.toFixed(2)) : 0;
};

const suma = (values: unknown[]) =>
  r2(values.reduce<number>((total, value) => total + Number(value ?? 0), 0));

const neto = (bruto: number, notaCredito: number) => Math.max(r2(bruto - notaCredito), 0);

/** Cuenta comprobantes: documentos distintos si hay documentoId; si no, líneas. */
const contarComprobantes = (items: Array<{ documentoId?: string }>) => {
  const ids = new Set(items.map((item) => item.documentoId).filter(Boolean));
  return ids.size > 0 ? ids.size : items.length;
};

type Grupo = { bruto: number; nc: number; neto: number };
const grupo = (items: Array<{ base: number; notaCredito?: number }>): Grupo => {
  const bruto = suma(items.map((item) => item.base));
  const nc = suma(items.map((item) => item.notaCredito ?? 0));
  return { bruto, nc, neto: neto(bruto, nc) };
};

export function calcularVentas104(
  facturas: Form104Sale[] = [],
  opts: {
    /** 483: impuesto a liquidar del mes anterior (485 del período anterior). */
    cas483?: number;
    /** Liquidar también el IVA de ventas a crédito en este mes (484 = 482). */
    liquidarCredito?: boolean;
    /** 484 manual: se acota entre el mínimo (IVA de contado) y 482. */
    cas484Override?: number | null;
    /** Período AAAA-MM, para el mes a pagar del diferido (486). */
    periodo?: string;
  } = {}
) {
  const valid = facturas.filter((item) => !item.anulada);
  const tipo = (item: Form104Sale) => item.tipo ?? 'local';

  const g401 = grupo(valid.filter((i) => tipo(i) === 'local' && i.tarifa === '15'));
  const g402 = grupo(valid.filter((i) => tipo(i) === 'activoFijo' && i.tarifa !== '0'));
  const g425 = grupo(valid.filter((i) => tipo(i) === 'local' && i.tarifa === '5'));
  const g403 = grupo(valid.filter((i) => tipo(i) === 'local' && i.tarifa === '0' && !i.daCredito));
  const g404 = grupo(valid.filter((i) => tipo(i) === 'activoFijo' && i.tarifa === '0' && !i.daCredito));
  const g405 = grupo(valid.filter((i) => tipo(i) === 'local' && i.tarifa === '0' && i.daCredito));
  const g406 = grupo(valid.filter((i) => tipo(i) === 'activoFijo' && i.tarifa === '0' && i.daCredito));
  const g407 = grupo(valid.filter((i) => tipo(i) === 'exportacionBienes'));
  const g408 = grupo(valid.filter((i) => tipo(i) === 'exportacionServicios'));

  const cas401 = g401.bruto;
  const cas402 = g402.bruto;
  const cas425 = g425.bruto;
  const cas403 = g403.bruto;
  const cas404 = g404.bruto;
  const cas405 = g405.bruto;
  const cas406 = g406.bruto;
  const cas407 = g407.bruto;
  const cas408 = g408.bruto;

  const cas411 = g401.neto;
  const cas412 = g402.neto;
  const cas435 = g425.neto;
  const cas413 = g403.neto;
  const cas414 = g404.neto;
  const cas415 = g405.neto;
  const cas416 = g406.neto;
  const cas417 = g407.neto;
  const cas418 = g408.neto;

  // Impuesto generado: 421/422/445 son impuesto, no base.
  const af15 = grupo(valid.filter((i) => tipo(i) === 'activoFijo' && i.tarifa === '15'));
  const af5 = grupo(valid.filter((i) => tipo(i) === 'activoFijo' && i.tarifa === '5'));
  const cas421 = r2(cas411 * 0.15);
  const cas422 = r2(af15.neto * 0.15 + af5.neto * 0.05);
  const cas445 = r2(cas435 * 0.05);
  const cas423 = 0;
  const cas424 = 0;
  const cas429 = suma([cas421, cas422, cas445, cas423, -cas424]);

  const cas409 = suma([cas401, cas402, cas425, cas403, cas404, cas405, cas406, cas407, cas408]);
  const cas419 = suma([cas411, cas412, cas435, cas413, cas414, cas415, cas416, cas417, cas418]);
  const cas482 = cas429;

  // N/C que exceden las ventas del mes: se compensan el próximo mes.
  const exc15 = Math.max(r2(g401.nc + g402.nc - cas401 - cas402), 0);
  const exc5 = Math.max(r2(g425.nc - cas425), 0);
  const cas443 = r2(exc15 + exc5);
  const cas453 = r2(exc15 * 0.15 + exc5 * 0.05);
  const cas442 = Math.max(
    r2(g403.nc + g404.nc + g405.nc + g406.nc - cas403 - cas404 - cas405 - cas406),
    0
  );

  // Liquidación 480-499: transferencias gravadas tarifa ≠0 netas de N/C,
  // separadas contado/crédito. La N/C sin esCredito conocido se reparte en
  // proporción al bruto contado/crédito de su tarifa.
  const gravadas = valid.filter(
    (i) => (tipo(i) === 'local' || tipo(i) === 'activoFijo') && i.tarifa !== '0'
  );
  const netoContadoCredito = (tarifa: TarifaIva104) => {
    const items = gravadas.filter((i) => i.tarifa === tarifa);
    const brutoContado = suma(items.filter((i) => !i.esCredito).map((i) => i.base));
    const brutoCredito = suma(items.filter((i) => i.esCredito).map((i) => i.base));
    const ncContadoDirecta = suma(
      items.filter((i) => i.esCredito === false).map((i) => i.notaCredito ?? 0)
    );
    const ncCreditoDirecta = suma(
      items.filter((i) => i.esCredito === true).map((i) => i.notaCredito ?? 0)
    );
    const ncSinAsignar = suma(
      items.filter((i) => i.esCredito === undefined).map((i) => i.notaCredito ?? 0)
    );
    const brutoTotal = brutoContado + brutoCredito;
    const ncContado =
      ncContadoDirecta + (brutoTotal > 0 ? ncSinAsignar * (brutoContado / brutoTotal) : ncSinAsignar);
    const ncCredito = ncCreditoDirecta + (ncSinAsignar - (ncContado - ncContadoDirecta));
    return {
      contado: neto(brutoContado, ncContado),
      credito: neto(brutoCredito, ncCredito),
    };
  };
  const cc15 = netoContadoCredito('15');
  const cc5 = netoContadoCredito('5');
  const netoGravado = suma([cas411, cas412, cas435]);
  let cas480 = suma([cc15.contado, cc5.contado]);
  let cas481 = suma([cc15.credito, cc5.credito]);
  if (r2(cas480 + cas481) !== netoGravado) {
    // El clamp por tarifa puede descuadrar: se preserva el contado (mínimo a
    // liquidar) y el crédito absorbe la diferencia, sin pasar del neto.
    cas480 = Math.min(cas480, netoGravado);
    cas481 = r2(netoGravado - cas480);
  }
  const ivaContado =
    cas481 <= 0
      ? cas482
      : cas480 <= 0
        ? 0
        : Math.min(cas482, r2(cc15.contado * 0.15 + cc5.contado * 0.05));

  const cas483 = r2(opts.cas483);
  // 484: impuesto a liquidar en este mes; mínimo el IVA de contado (480),
  // más el de crédito (481) si aplica. 485 es lo que se difiere al 483 siguiente.
  const cas484 =
    opts.cas484Override !== null && opts.cas484Override !== undefined
      ? Math.min(cas482, Math.max(ivaContado, r2(opts.cas484Override)))
      : opts.liquidarCredito
        ? cas482
        : ivaContado;
  const cas485 = r2(cas482 - cas484);
  // 486: mes (no monto) a pagar el IVA diferido por ventas a crédito.
  const mesPeriodo = Number((opts.periodo ?? '').split('-')[1]);
  const cas486 = cas485 > 0 && mesPeriodo >= 1 && mesPeriodo <= 12 ? (mesPeriodo % 12) + 1 : 0;
  const cas499 = suma([cas483, cas484]);

  const cas111 = contarComprobantes(valid.filter((i) => i.documentoId || i.base > 0));
  const cas113 = contarComprobantes(facturas.filter((i) => i.anulada));

  return {
    cas111,
    cas113,
    cas401,
    cas402,
    cas403,
    cas404,
    cas405,
    cas406,
    cas407,
    cas408,
    cas409,
    cas411,
    cas412,
    cas413,
    cas414,
    cas415,
    cas416,
    cas417,
    cas418,
    cas419,
    cas421,
    cas422,
    cas423,
    cas424,
    cas425,
    cas429,
    cas435,
    cas442,
    cas443,
    cas445,
    cas453,
    cas480,
    cas481,
    cas482,
    cas483,
    cas484,
    cas485,
    cas486,
    cas499,
    totalComprobantesEmitidos: cas111,
    totalComprobantesAnulados: cas113,
  };
}

export function calcularCompras104(
  facturas: Form104Purchase[] = [],
  ventasCasilleros: ReturnType<typeof calcularVentas104>,
  factorOverride: number | null = null
) {
  const valid = facturas.filter((item) => !item.anulada);
  const tipo = (item: Form104Purchase) => item.tipo ?? 'local';
  const esRise = (i: Form104Purchase) => tipo(i) === 'rise';
  const esSinDerecho = (i: Form104Purchase) =>
    !esRise(i) && i.tarifa !== '0' && (Boolean(i.sinDerecho) || tipo(i) === 'sinDerecho');

  const g500 = grupo(
    valid.filter((i) => tipo(i) === 'local' && i.tarifa === '15' && !esSinDerecho(i))
  );
  const g501 = grupo(valid.filter((i) => tipo(i) === 'activoFijo' && i.tarifa !== '0' && !esSinDerecho(i)));
  const g502 = grupo(valid.filter(esSinDerecho));
  const g503 = grupo(
    valid.filter((i) => tipo(i) === 'importacionServicios' && i.tarifa !== '0' && !esSinDerecho(i))
  );
  const g504 = grupo(valid.filter((i) => tipo(i) === 'importacion' && i.tarifa !== '0' && !esSinDerecho(i)));
  const g505 = grupo(
    valid.filter((i) => tipo(i) === 'importacionActivoFijo' && i.tarifa !== '0' && !esSinDerecho(i))
  );
  const g506 = grupo(
    valid.filter(
      (i) =>
        i.tarifa === '0' &&
        (tipo(i) === 'importacion' || tipo(i) === 'importacionActivoFijo')
    )
  );
  const g507 = grupo(
    valid.filter(
      (i) =>
        i.tarifa === '0' &&
        !esRise(i) &&
        tipo(i) !== 'importacion' &&
        tipo(i) !== 'importacionActivoFijo'
    )
  );
  const g508 = grupo(valid.filter(esRise));
  const g540 = grupo(
    valid.filter((i) => tipo(i) === 'local' && i.tarifa === '5' && !esSinDerecho(i))
  );

  const cas500 = g500.bruto;
  const cas501 = g501.bruto;
  const cas502 = g502.bruto;
  const cas503 = g503.bruto;
  const cas504 = g504.bruto;
  const cas505 = g505.bruto;
  const cas506 = g506.bruto;
  const cas507 = g507.bruto;
  const cas508 = g508.bruto;
  const cas540 = g540.bruto;

  const cas510 = g500.neto;
  const cas511 = g501.neto;
  const cas512 = g502.neto;
  const cas513 = g503.neto;
  const cas514 = g504.neto;
  const cas515 = g505.neto;
  const cas516 = g506.neto;
  const cas517 = g507.neto;
  const cas518 = g508.neto;
  const cas550 = g540.neto;

  // Impuesto sobre el neto, ponderado por tarifa dentro de cada grupo.
  const impuestoGrupo = (items: Form104Purchase[]) => {
    const g15 = grupo(items.filter((i) => i.tarifa === '15'));
    const g5 = grupo(items.filter((i) => i.tarifa === '5'));
    return r2(g15.neto * 0.15 + g5.neto * 0.05);
  };
  const cas520 = r2(cas510 * 0.15);
  const cas521 = impuestoGrupo(valid.filter((i) => tipo(i) === 'activoFijo' && i.tarifa !== '0' && !esSinDerecho(i)));
  const cas522 = impuestoGrupo(valid.filter(esSinDerecho));
  const cas523 = impuestoGrupo(
    valid.filter((i) => tipo(i) === 'importacionServicios' && i.tarifa !== '0' && !esSinDerecho(i))
  );
  const cas524 = impuestoGrupo(valid.filter((i) => tipo(i) === 'importacion' && i.tarifa !== '0' && !esSinDerecho(i)));
  const cas525 = impuestoGrupo(
    valid.filter((i) => tipo(i) === 'importacionActivoFijo' && i.tarifa !== '0' && !esSinDerecho(i))
  );
  const cas526 = 0;
  const cas527 = 0;
  const cas560 = r2(cas550 * 0.05);

  const cas509 = suma([cas500, cas501, cas502, cas503, cas504, cas505, cas506, cas507, cas508, cas540]);
  const cas519 = suma([cas510, cas511, cas512, cas513, cas514, cas515, cas516, cas517, cas518, cas550]);
  // 529: total impuesto generado en adquisiciones, incluido el sin derecho (522).
  const cas529 = suma([cas520, cas521, cas522, cas523, cas524, cas525, cas526, -cas527, cas560]);

  // N/C de compras que exceden el mes: se compensan el próximo mes.
  const excCompras15 = Math.max(
    r2(
      g500.nc + g501.nc + g502.nc + g503.nc + g504.nc + g505.nc -
        (cas500 + cas501 + cas502 + cas503 + cas504 + cas505)
    ),
    0
  );
  const excCompras5 = Math.max(r2(g540.nc - cas540), 0);
  const cas544 = r2(excCompras15 + excCompras5);
  const cas554 = r2(excCompras15 * 0.15 + excCompras5 * 0.05);
  const cas543 = Math.max(r2(g506.nc + g507.nc + g508.nc - cas506 - cas507 - cas508), 0);

  // Factor 563: (411+412+435+415+416+417+418) / 419. El 435 se mantiene en el
  // numerador (formulario) aunque la guía lo omite: discrepancia pendiente.
  const numerador563 = suma([
    ventasCasilleros.cas411,
    ventasCasilleros.cas412,
    ventasCasilleros.cas435,
    ventasCasilleros.cas415,
    ventasCasilleros.cas416,
    ventasCasilleros.cas417,
    ventasCasilleros.cas418,
  ]);
  const cas563 =
    factorOverride !== null
      ? Number(factorOverride)
      : ventasCasilleros.cas419 > 0
        ? Number((numerador563 / ventasCasilleros.cas419).toFixed(4))
        : 1;
  // Base de crédito 564: excluye el impuesto sin derecho (522).
  const baseCredito564 = suma([cas520, cas521, cas523, cas524, cas525, cas526, -cas527, cas560]);
  const cas564_sugerido = r2(baseCredito564 * cas563);
  const cas565 = Math.max(r2(baseCredito564 - cas564_sugerido), 0);

  return {
    cas500,
    cas501,
    cas502,
    cas503,
    cas504,
    cas505,
    cas506,
    cas507,
    cas508,
    cas509,
    cas510,
    cas511,
    cas512,
    cas513,
    cas514,
    cas515,
    cas516,
    cas517,
    cas518,
    cas519,
    cas520,
    cas521,
    cas522,
    cas523,
    cas524,
    cas525,
    cas526,
    cas527,
    cas529,
    cas540,
    cas543,
    cas544,
    cas550,
    cas554,
    cas560,
    cas563,
    baseCredito564,
    cas564_sugerido,
    cas565,
    totalComprobantesRecibidos: contarComprobantes(valid.filter((i) => i.documentoId || i.base > 0)),
  };
}

export function calcularResumenImpositivo104(params: {
  cas499?: number;
  cas564?: number;
  cas603?: number;
  cas604?: number;
  cas605?: number;
  cas606?: number;
  cas607?: number;
  cas608?: number;
  cas609?: number;
  cas622?: number;
  cas610?: number;
  cas611?: number;
  cas612?: number;
  cas613?: number;
  cas614?: number;
  cas621?: number;
  cas625?: number;
  retencionesEfectuadas?: RetencionesIvaEfectuadas104;
  cas800?: number;
  cas802?: number;
  /** 898: pago previo imputado a impuesto (sustitutivas). */
  cas898?: number;
} = {}) {
  const cas499 = r2(params.cas499);
  const cas564 = r2(params.cas564);
  const diferencia = r2(cas499 - cas564);
  const cas601 = diferencia > 0 ? diferencia : 0;
  const cas602 = diferencia < 0 ? Math.abs(diferencia) : 0;

  const cas603 = r2(params.cas603);
  const cas604 = r2(params.cas604);
  const cas605 = r2(params.cas605);
  const cas606 = r2(params.cas606);
  const cas607 = r2(params.cas607);
  const cas608 = r2(params.cas608);
  const cas609 = r2(params.cas609);
  const cas622 = r2(params.cas622);
  const cas610 = r2(params.cas610);
  const cas611 = r2(params.cas611);
  const cas612 = r2(params.cas612);
  const cas613 = r2(params.cas613);
  const cas614 = r2(params.cas614);
  const cas621 = r2(params.cas621);
  // 620 con lo confirmado: -604 y +611. El -622 se mantiene como estaba
  // (pendiente: la fórmula impresa no lo incluye) y 623 no se agrega.
  const cas620 = r2(
    cas601 - cas602 - cas603 - cas604 - cas605 - cas606 - cas607 - cas608 - cas609 - cas622 +
      cas610 + cas611 + cas612 + cas613 + cas614
  );

  // Desglose del saldo a favor próximo mes: 615 adquisiciones, 617 retenciones,
  // 618 compensación medio electrónico, 619 compensación zonas afectadas.
  // Orden de aplicación contra el impuesto causado y ajustes: compensaciones
  // del período (603/604/622), saldo y crédito por adquisiciones (605/602),
  // saldo y retenciones del período (606/609), saldos de compensación
  // (607/608). Lo no aplicado de cada concepto arrastra a su casillero.
  let deuda = r2(cas601 + cas610 + cas611 + cas612 + cas613 + cas614);
  const aplicar = (disponible: number) => {
    const usado = Math.min(Math.max(disponible, 0), Math.max(deuda, 0));
    deuda = r2(deuda - usado);
    return r2(disponible - usado);
  };
  const resto603 = aplicar(cas603);
  const resto604 = aplicar(cas604);
  const resto622 = aplicar(cas622);
  const resto605 = aplicar(cas605);
  const resto602 = aplicar(cas602);
  const resto606 = aplicar(cas606);
  const resto609 = aplicar(cas609);
  const resto607 = aplicar(cas607);
  const resto608 = aplicar(cas608);
  const cas615 = r2(resto605 + resto602);
  const cas617 = r2(resto606 + resto609);
  const cas618 = r2(resto603 + resto607);
  const cas619 = r2(resto604 + resto608);
  const creditoProximoMes = r2(cas615 + cas617 + cas618 + cas619);

  const cas625 = r2(params.cas625);
  const cas699 = r2(Math.max(cas620, 0) + cas621);

  const ret = params.retencionesEfectuadas ?? {};
  const cas721 = r2(ret.cas721);
  const cas723 = r2(ret.cas723);
  const cas725 = r2(ret.cas725);
  const cas727 = r2(ret.cas727);
  const cas729 = r2(ret.cas729);
  const cas731 = r2(ret.cas731);
  const cas799 = suma([cas721, cas723, cas725, cas727, cas729, cas731]);
  const cas800 = r2(params.cas800);
  const cas802 = r2(params.cas802);
  const cas801 = Math.max(r2(cas799 - cas800 - cas802), 0);
  const cas859 = r2(cas699 + cas801);
  const cas898 = r2(params.cas898);
  const cas902 = Math.max(r2(cas859 - cas898), 0);

  return {
    cas601,
    cas602,
    cas603,
    cas604,
    cas605,
    cas606,
    cas607,
    cas608,
    cas609,
    cas622,
    cas610,
    cas611,
    cas612,
    cas613,
    cas614,
    cas615,
    cas617,
    cas618,
    cas619,
    cas620,
    cas621,
    cas625,
    cas699,
    cas721,
    cas723,
    cas725,
    cas727,
    cas729,
    cas731,
    cas799,
    cas800,
    cas801,
    cas802,
    cas859,
    cas898,
    cas902,
    creditoProximoMes,
    /** Excedente de 622 sin casillero de saldo: no arrastra en el desglose. */
    cas622Excedente: resto622,
    resultado: {
      tipo: cas902 > 0 ? 'PAGO' : creditoProximoMes > 0 ? 'CREDITO' : 'CERO',
      montoPagar: cas902,
      montoCredito: creditoProximoMes,
      descripcion:
        cas902 > 0
          ? `Pagar $${cas902.toFixed(2)} antes del vencimiento`
          : creditoProximoMes > 0
            ? `Credito $${creditoProximoMes.toFixed(2)} para el proximo mes`
            : 'Declaracion sin valor a pagar',
    },
  };
}

export function calcularFechaVencimiento104(periodo: string, ruc: string) {
  if (!periodo || !ruc || ruc.length < 9) return null;
  const [year, month] = periodo.split('-').map(Number);
  if (!year || !month) return null;

  const ninthDigit = Number.parseInt(ruc[8] ?? '0', 10);
  const day = TABLA_VENCIMIENTO_104[Number.isFinite(ninthDigit) ? ninthDigit : 0] ?? 10;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const dueDate = new Date(nextYear, nextMonth - 1, day);
  const monthName = [
    '',
    'Enero',
    'Febrero',
    'Marzo',
    'Abril',
    'Mayo',
    'Junio',
    'Julio',
    'Agosto',
    'Septiembre',
    'Octubre',
    'Noviembre',
    'Diciembre',
  ][nextMonth];

  return {
    dia: day,
    mes: nextMonth,
    anio: nextYear,
    fecha: dueDate.toISOString().slice(0, 10),
    descripcion: `${day} de ${monthName} ${nextYear}`,
    novenoDigito: ninthDigit,
    diasRestantes: Math.ceil((dueDate.getTime() - Date.now()) / 86400000),
  };
}

export function validarFormulario104(input: {
  ventas: ReturnType<typeof calcularVentas104>;
  compras: ReturnType<typeof calcularCompras104> & { cas564?: number };
  resumen: ReturnType<typeof calcularResumenImpositivo104>;
  cas564: number;
  /** Saldos del formulario guardado del mes anterior, para validar el arrastre. */
  saldosAnterioresEsperados?: { cas605?: number; cas606?: number; cas483?: number };
}) {
  const errores: Array<{ casillero: number | string; mensaje: string; valorActual?: number; valorCorrecto?: number }> = [];
  const advertencias: Array<{ casillero: number | string; mensaje: string; tipo?: 'info' | 'warn' }> = [];

  if (input.compras.cas517 > input.compras.cas507) {
    errores.push({
      casillero: 517,
      mensaje: 'El valor neto 517 no puede ser mayor al valor bruto 507.',
      valorActual: input.compras.cas517,
      valorCorrecto: input.compras.cas507,
    });
  }

  if (input.compras.cas510 > input.compras.cas500) {
    errores.push({
      casillero: 510,
      mensaje: 'El valor neto 510 no puede ser mayor al valor bruto 500.',
      valorActual: input.compras.cas510,
      valorCorrecto: input.compras.cas500,
    });
  }

  if (input.resumen.cas601 > 0 && input.resumen.cas602 > 0) {
    errores.push({
      casillero: '601/602',
      mensaje: 'Los casilleros 601 y 602 no pueden tener valor simultaneamente.',
    });
  }

  const diff564 = Math.abs(r2(input.compras.cas564_sugerido - input.cas564));
  if (diff564 > 0.01) {
    advertencias.push({
      casillero: 564,
      mensaje: `El credito tributario aplicado difiere del sugerido por $${diff564.toFixed(2)}.`,
      tipo: 'warn',
    });
  }

  if (input.compras.cas563 < 1) {
    advertencias.push({
      casillero: 563,
      mensaje: `Factor de proporcionalidad ${input.compras.cas563}. Solo parte del IVA en compras aplica como credito.`,
      tipo: 'warn',
    });
  }

  if (input.compras.cas507 > 0) {
    advertencias.push({
      casillero: '507/517',
      mensaje: `Compras tarifa 0% por $${input.compras.cas507.toFixed(2)} no generan credito tributario.`,
      tipo: 'info',
    });
  }

  if (input.ventas.cas485 > 0) {
    advertencias.push({
      casillero: 485,
      mensaje: `Impuesto diferido por ventas a credito $${input.ventas.cas485.toFixed(2)}: se traslada al casillero 483 del proximo mes.`,
      tipo: 'info',
    });
  }

  if (input.resumen.cas622Excedente > 0) {
    advertencias.push({
      casillero: 622,
      mensaje: `El casillero 622 excede el impuesto del mes en $${input.resumen.cas622Excedente.toFixed(2)} y ese excedente no tiene casillero de saldo a favor.`,
      tipo: 'warn',
    });
  }

  const esperados = input.saldosAnterioresEsperados ?? {};
  const revisarArrastre = (casillero: number, actual: number, esperado?: number) => {
    if (esperado === undefined || Math.abs(r2(actual - esperado)) <= 0.01) return;
    advertencias.push({
      casillero,
      mensaje: `El casillero ${casillero} ($${actual.toFixed(2)}) no coincide con el saldo del formulario guardado del mes anterior ($${r2(esperado).toFixed(2)}).`,
      tipo: 'warn',
    });
  };
  revisarArrastre(483, input.ventas.cas483, esperados.cas483);
  revisarArrastre(605, input.resumen.cas605, esperados.cas605);
  revisarArrastre(606, input.resumen.cas606, esperados.cas606);

  return { errores, advertencias, esValida: errores.length === 0 };
}

export function calcularFormulario104(input: {
  facturasVentas?: Form104Sale[];
  facturasCompras?: Form104Purchase[];
  /** 605: saldo crédito mes anterior por adquisiciones. */
  saldoMesAnterior?: number;
  /** 606: saldo crédito mes anterior por retenciones. */
  saldoRetencionesAnterior?: number;
  /** 483: impuesto a liquidar del mes anterior (485 anterior). */
  impuestoLiquidarMesAnterior?: number;
  liquidarCredito?: boolean;
  cas484Override?: number | null;
  retencionesRecibidas?: number;
  retencionesEfectuadas?: RetencionesIvaEfectuadas104;
  cas564Override?: number | null;
  periodo?: string;
  ruc?: string;
  saldosAnterioresEsperados?: { cas605?: number; cas606?: number; cas483?: number };
  /** Parámetros manuales del resumen impositivo (compensaciones y ajustes). */
  resumenParams?: {
    cas603?: number;
    cas604?: number;
    cas607?: number;
    cas608?: number;
    cas610?: number;
    cas611?: number;
    cas612?: number;
    cas613?: number;
    cas614?: number;
    cas621?: number;
    cas622?: number;
    cas625?: number;
    cas800?: number;
    cas802?: number;
    cas898?: number;
  };
} = {}) {
  const ventas = calcularVentas104(input.facturasVentas ?? [], {
    cas483: input.impuestoLiquidarMesAnterior,
    liquidarCredito: input.liquidarCredito,
    cas484Override: input.cas484Override,
    periodo: input.periodo,
  });
  const comprasBase = calcularCompras104(input.facturasCompras ?? [], ventas);
  const cas564 = input.cas564Override !== null && input.cas564Override !== undefined
    ? r2(input.cas564Override)
    : comprasBase.cas564_sugerido;
  const compras = {
    ...comprasBase,
    cas564,
    cas564_override: input.cas564Override !== null && input.cas564Override !== undefined,
    cas565: Math.max(r2(comprasBase.baseCredito564 - cas564), 0),
  };
  const resumen = calcularResumenImpositivo104({
    cas499: ventas.cas499,
    cas564,
    cas605: input.saldoMesAnterior,
    cas606: input.saldoRetencionesAnterior,
    cas609: input.retencionesRecibidas,
    retencionesEfectuadas: input.retencionesEfectuadas,
    ...(input.resumenParams ?? {}),
  });
  const validaciones = validarFormulario104({
    ventas,
    compras,
    resumen,
    cas564,
    saldosAnterioresEsperados: input.saldosAnterioresEsperados,
  });

  return {
    periodo: input.periodo ?? '',
    ruc: input.ruc ?? '',
    fechaCalculo: new Date().toISOString(),
    vencimiento: calcularFechaVencimiento104(input.periodo ?? '', input.ruc ?? ''),
    ventas,
    compras,
    resumen,
    validaciones,
    esValida: validaciones.esValida,
    resumenEjecutivo: {
      totalVentasBase: r2(ventas.cas409),
      totalVentasIVA: r2(ventas.cas482),
      impuestoDiferido: r2(ventas.cas485),
      totalComprasBase: r2(compras.cas509),
      totalComprasIVA: r2(compras.cas529),
      creditoTributario: cas564,
      factorProporcionalidad: compras.cas563,
      saldoMesAnterior: r2(input.saldoMesAnterior),
      impuestoCausado: r2(resumen.cas601),
      retencionesEfectuadas: r2(resumen.cas801),
      totalAPagar: r2(resumen.cas902),
      creditoProximoMes: r2(resumen.creditoProximoMes),
      tipo: resumen.resultado.tipo,
    },
  };
}
