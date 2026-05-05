export type TarifaIva104 = '0' | '5' | '15';

export type Form104Sale = {
  base: number;
  tarifa: TarifaIva104;
  notaCredito?: number;
  esCredito?: boolean;
  anulada?: boolean;
  daCredito?: boolean;
};

export type Form104Purchase = {
  base: number;
  tarifa: TarifaIva104;
  tipo?: 'local' | 'activoFijo' | 'importacion' | 'sinDerecho' | 'rise';
  notaCredito?: number;
  sinDerecho?: boolean;
  anulada?: boolean;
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

export function calcularVentas104(facturas: Form104Sale[] = []) {
  const valid = facturas.filter((item) => !item.anulada);
  const v15 = valid.filter((item) => item.tarifa === '15');
  const v5 = valid.filter((item) => item.tarifa === '5');
  const v0 = valid.filter((item) => item.tarifa === '0');

  const cas401 = suma(v15.map((item) => item.base));
  const cas402 = 0;
  const cas425 = suma(v5.map((item) => item.base));
  const cas403 = suma(v0.filter((item) => !item.daCredito).map((item) => item.base));
  const cas405 = suma(v0.filter((item) => item.daCredito).map((item) => item.base));
  const cas407 = 0;
  const cas408 = 0;

  const nc15 = suma(v15.map((item) => item.notaCredito ?? 0));
  const nc5 = suma(v5.map((item) => item.notaCredito ?? 0));

  const cas411 = Math.max(r2(cas401 - nc15), 0);
  const cas412 = 0;
  const cas435 = Math.max(r2(cas425 - nc5), 0);
  const cas421 = r2(cas411 + cas412);

  const cas429 = r2(cas421 * 0.15);
  const cas445 = r2(cas435 * 0.05);
  const cas423 = 0;
  const cas424 = 0;

  const cas409 = suma([cas401, cas402, cas425, cas403, cas405, cas407, cas408]);
  const cas419 = suma([cas421, cas435, cas403, cas405, cas407, cas408]);
  const cas482 = suma([cas429, cas445, cas423, -cas424]);

  const cas480 = suma([...v15, ...v5].filter((item) => !item.esCredito).map((item) => item.base));
  const cas481 = suma([...v15, ...v5].filter((item) => item.esCredito).map((item) => item.base));
  const cas483 = 0;
  const cas484 = r2(cas481 * 0.15);
  const cas485 = 0;
  const cas486 = cas484;
  const cas499 = Math.max(r2(cas482 + cas483 - cas484), 0);

  return {
    cas401,
    cas402,
    cas425,
    cas403,
    cas405,
    cas407,
    cas408,
    cas409,
    cas411,
    cas412,
    cas435,
    cas421,
    cas429,
    cas445,
    cas423,
    cas424,
    cas419,
    cas482,
    cas480,
    cas481,
    cas483,
    cas484,
    cas485,
    cas486,
    cas499,
    totalComprobantesEmitidos: valid.length,
    totalComprobantesAnulados: facturas.filter((item) => item.anulada).length,
  };
}

export function calcularCompras104(
  facturas: Form104Purchase[] = [],
  ventasCasilleros: ReturnType<typeof calcularVentas104>,
  factorOverride: number | null = null
) {
  const valid = facturas.filter((item) => !item.anulada);
  const c15 = valid.filter(
    (item) => item.tarifa === '15' && item.tipo !== 'activoFijo' && item.tipo !== 'importacion' && !item.sinDerecho
  );
  const c15af = valid.filter((item) => item.tarifa === '15' && item.tipo === 'activoFijo');
  const c15imp = valid.filter((item) => item.tarifa === '15' && item.tipo === 'importacion');
  const c5 = valid.filter((item) => item.tarifa === '5');
  const c0 = valid.filter((item) => item.tarifa === '0' && item.tipo !== 'importacion');
  const c0imp = valid.filter((item) => item.tarifa === '0' && item.tipo === 'importacion');
  const cSinDerecho = valid.filter((item) => item.tarifa === '15' && item.sinDerecho);

  const nc15 = suma(c15.map((item) => item.notaCredito ?? 0));
  const nc5 = suma(c5.map((item) => item.notaCredito ?? 0));

  const cas500 = suma(c15.map((item) => item.base));
  const cas501 = suma(c15af.map((item) => item.base));
  const cas540 = suma(c5.map((item) => item.base));
  const cas502 = suma(cSinDerecho.map((item) => item.base));
  const cas503 = 0;
  const cas504 = suma(c15imp.map((item) => item.base));
  const cas505 = 0;
  const cas506 = suma(c0imp.map((item) => item.base));
  const cas507 = suma(c0.map((item) => item.base));
  const cas508 = 0;

  const cas510 = Math.max(r2(cas500 - nc15), 0);
  const cas511 = r2(cas501);
  const cas550 = Math.max(r2(cas540 - nc5), 0);
  const cas517 = cas507;

  const cas520 = r2(cas510 * 0.15);
  const cas521 = r2(cas511 * 0.15);
  const cas560 = r2(cas550 * 0.05);
  const cas522 = 0;
  const cas523 = 0;
  const cas524 = r2(cas504 * 0.15);
  const cas525 = 0;
  const cas526 = 0;
  const cas527 = 0;

  const cas509 = suma([cas500, cas501, cas540, cas502, cas503, cas504, cas505, cas506, cas507, cas508]);
  const cas519 = suma([cas510, cas511, cas550, cas517, cas508]);
  const cas529 = suma([cas520, cas521, cas560, cas523, cas524, cas525, cas526, -cas527]);

  const ventasGravadas = suma([ventasCasilleros.cas411, ventasCasilleros.cas412, ventasCasilleros.cas435]);
  const ventasTotal = suma([
    ventasGravadas,
    ventasCasilleros.cas403,
    ventasCasilleros.cas405,
    ventasCasilleros.cas407,
    ventasCasilleros.cas408,
  ]);
  const cas563 = factorOverride !== null ? Number(factorOverride) : ventasTotal > 0 ? Number((ventasGravadas / ventasTotal).toFixed(4)) : 1;
  const cas564_sugerido = r2(cas529 * cas563);
  const cas565 = Math.max(r2(cas529 - cas564_sugerido), 0);

  return {
    cas500,
    cas501,
    cas540,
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
    cas550,
    cas517,
    cas519,
    cas520,
    cas521,
    cas560,
    cas522,
    cas523,
    cas524,
    cas525,
    cas526,
    cas527,
    cas529,
    cas563,
    cas564_sugerido,
    cas565,
    totalComprobantesRecibidos: valid.length,
  };
}

export function calcularResumenImpositivo104(params: {
  cas499?: number;
  cas564?: number;
  cas603?: number;
  cas605?: number;
  cas606?: number;
  cas607?: number;
  cas608?: number;
  cas609?: number;
  cas622?: number;
  cas610?: number;
  cas612?: number;
  cas613?: number;
  cas614?: number;
  cas625?: number;
} = {}) {
  const cas499 = r2(params.cas499);
  const cas564 = r2(params.cas564);
  const diferencia = r2(cas499 - cas564);
  const cas601 = diferencia > 0 ? diferencia : 0;
  const cas602 = diferencia < 0 ? Math.abs(diferencia) : 0;

  const cas603 = r2(params.cas603);
  const cas605 = r2(params.cas605);
  const cas606 = r2(params.cas606);
  const cas607 = r2(params.cas607);
  const cas608 = r2(params.cas608);
  const cas609 = r2(params.cas609);
  const cas622 = r2(params.cas622);
  const cas610 = r2(params.cas610);
  const cas612 = r2(params.cas612);
  const cas613 = r2(params.cas613);
  const cas614 = r2(params.cas614);
  const cas620 = r2(cas601 - cas602 - cas603 - cas605 - cas606 - cas607 - cas608 - cas609 - cas622 + cas610 + cas612 + cas613 + cas614);
  const cas615 = cas620 < 0 ? Math.abs(cas620) : 0;
  const cas617 = 0;
  const cas618 = 0;
  const cas619 = 0;
  const cas625 = r2(params.cas625);
  const cas699 = cas620 > 0 ? cas620 : 0;
  const cas801 = 0;
  const cas859 = r2(cas699 + cas801);
  const cas902 = cas859;

  return {
    cas601,
    cas602,
    cas603,
    cas605,
    cas606,
    cas607,
    cas608,
    cas609,
    cas622,
    cas610,
    cas612,
    cas613,
    cas614,
    cas620,
    cas615,
    cas617,
    cas618,
    cas619,
    cas625,
    cas699,
    cas801,
    cas859,
    cas902,
    resultado: {
      tipo: cas902 > 0 ? 'PAGO' : cas615 > 0 ? 'CREDITO' : 'CERO',
      montoPagar: cas902,
      montoCredito: cas615,
      descripcion:
        cas902 > 0
          ? `Pagar $${cas902.toFixed(2)} antes del vencimiento`
          : cas615 > 0
            ? `Credito $${cas615.toFixed(2)} para el proximo mes`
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

  return { errores, advertencias, esValida: errores.length === 0 };
}

export function calcularFormulario104(input: {
  facturasVentas?: Form104Sale[];
  facturasCompras?: Form104Purchase[];
  saldoMesAnterior?: number;
  retencionesRecibidas?: number;
  cas564Override?: number | null;
  periodo?: string;
  ruc?: string;
} = {}) {
  const ventas = calcularVentas104(input.facturasVentas ?? []);
  const comprasBase = calcularCompras104(input.facturasCompras ?? [], ventas);
  const cas564 = input.cas564Override !== null && input.cas564Override !== undefined
    ? r2(input.cas564Override)
    : comprasBase.cas564_sugerido;
  const compras = {
    ...comprasBase,
    cas564,
    cas564_override: input.cas564Override !== null && input.cas564Override !== undefined,
    cas565: Math.max(r2(comprasBase.cas529 - cas564), 0),
  };
  const resumen = calcularResumenImpositivo104({
    cas499: ventas.cas499,
    cas564,
    cas605: input.saldoMesAnterior,
    cas609: input.retencionesRecibidas,
  });
  const validaciones = validarFormulario104({ ventas, compras, resumen, cas564 });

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
      totalComprasBase: r2(compras.cas509),
      totalComprasIVA: r2(compras.cas529),
      creditoTributario: cas564,
      factorProporcionalidad: compras.cas563,
      saldoMesAnterior: r2(input.saldoMesAnterior),
      impuestoCausado: r2(resumen.cas601),
      totalAPagar: r2(resumen.cas902),
      creditoProximoMes: r2(resumen.cas615),
      tipo: resumen.resultado.tipo,
    },
  };
}
