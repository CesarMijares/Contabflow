/** XML de facturas recibidas para pruebas (forma del esquema factura 1.1.0 del SRI). */
import { accessKeyCheckDigit } from '../src/lib/received-docs';

export function accessKey({ fecha, tipo = '01', ruc, ambiente = '2', estab = '001', pto = '001', secuencial }: { fecha: string; tipo?: string; ruc: string; ambiente?: string; estab?: string; pto?: string; secuencial: number }) {
  const [y, m, d] = fecha.split('-');
  const k48 = `${d}${m}${y}${tipo}${ruc}${ambiente}${estab}${pto}${String(secuencial).padStart(9, '0')}12345678` + '1';
  return k48 + accessKeyCheckDigit(k48);
}

export type FixtureLine = { codigo: string; descripcion: string; cantidad: number; precio: number; tarifa: number; codigoPorcentaje?: string };

export function invoiceXml({
  ruc,
  razonSocial,
  comprador,
  fecha,
  secuencial,
  lines,
  propina = 0,
  email = 'facturacion@proveedor.test',
  authorized = true,
}: {
  ruc: string;
  razonSocial: string;
  comprador: string;
  fecha: string;
  secuencial: number;
  lines: FixtureLine[];
  propina?: number;
  email?: string;
  authorized?: boolean;
}) {
  const clave = accessKey({ fecha, ruc, secuencial });
  const [y, m, d] = fecha.split('-');
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const det = lines.map((l) => ({ ...l, base: r2(l.cantidad * l.precio), iva: r2((l.cantidad * l.precio * l.tarifa) / 100) }));
  const subtotal = r2(det.reduce((s, l) => s + l.base, 0));
  const porTarifa = new Map<string, { base: number; iva: number; tarifa: number }>();
  for (const l of det) {
    const k = l.codigoPorcentaje ?? (l.tarifa === 15 ? '4' : l.tarifa === 0 ? '0' : '2');
    const c = porTarifa.get(k) ?? { base: 0, iva: 0, tarifa: l.tarifa };
    porTarifa.set(k, { base: r2(c.base + l.base), iva: r2(c.iva + l.iva), tarifa: l.tarifa });
  }
  const iva = r2([...porTarifa.values()].reduce((s, x) => s + x.iva, 0));
  const total = r2(subtotal + iva + propina);
  const factura = `<?xml version="1.0" encoding="UTF-8"?>
<factura id="comprobante" version="1.1.0">
  <infoTributaria>
    <ambiente>2</ambiente><tipoEmision>1</tipoEmision>
    <razonSocial>${razonSocial}</razonSocial><nombreComercial>${razonSocial}</nombreComercial>
    <ruc>${ruc}</ruc><claveAcceso>${clave}</claveAcceso><codDoc>01</codDoc>
    <estab>001</estab><ptoEmi>001</ptoEmi><secuencial>${String(secuencial).padStart(9, '0')}</secuencial>
    <dirMatriz>Av. Proveedor 1</dirMatriz>
  </infoTributaria>
  <infoFactura>
    <fechaEmision>${d}/${m}/${y}</fechaEmision>
    <tipoIdentificacionComprador>04</tipoIdentificacionComprador>
    <razonSocialComprador>EMPRESA COMPRADORA</razonSocialComprador>
    <identificacionComprador>${comprador}</identificacionComprador>
    <totalSinImpuestos>${subtotal.toFixed(2)}</totalSinImpuestos><totalDescuento>0.00</totalDescuento>
    <totalConImpuestos>${[...porTarifa.entries()]
      .map(([k, x]) => `<totalImpuesto><codigo>2</codigo><codigoPorcentaje>${k}</codigoPorcentaje><baseImponible>${x.base.toFixed(2)}</baseImponible><valor>${x.iva.toFixed(2)}</valor></totalImpuesto>`)
      .join('')}</totalConImpuestos>
    <propina>${propina.toFixed(2)}</propina><importeTotal>${total.toFixed(2)}</importeTotal><moneda>DOLAR</moneda>
  </infoFactura>
  <detalles>${det
    .map(
      (l) =>
        `<detalle><codigoPrincipal>${l.codigo}</codigoPrincipal><descripcion>${l.descripcion}</descripcion><cantidad>${l.cantidad}</cantidad><precioUnitario>${l.precio}</precioUnitario><descuento>0.00</descuento><precioTotalSinImpuesto>${l.base.toFixed(2)}</precioTotalSinImpuesto><impuestos><impuesto><codigo>2</codigo><codigoPorcentaje>${l.codigoPorcentaje ?? (l.tarifa === 15 ? '4' : '0')}</codigoPorcentaje><tarifa>${l.tarifa}</tarifa><baseImponible>${l.base.toFixed(2)}</baseImponible><valor>${l.iva.toFixed(2)}</valor></impuesto></impuestos></detalle>`
    )
    .join('')}</detalles>
  <infoAdicional><campoAdicional nombre="Email">${email}</campoAdicional></infoAdicional>
</factura>`;
  const xml = authorized
    ? `<?xml version="1.0" encoding="UTF-8"?><autorizacion><estado>AUTORIZADO</estado><numeroAutorizacion>${clave}</numeroAutorizacion><fechaAutorizacion>${fecha}T10:00:00-05:00</fechaAutorizacion><ambiente>PRODUCCIÓN</ambiente><comprobante><![CDATA[${factura}]]></comprobante></autorizacion>`
    : factura;
  return { clave, xml, subtotal, iva, total };
}
