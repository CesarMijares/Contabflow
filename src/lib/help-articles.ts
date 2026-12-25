/**
 * Centro de ayuda (ítem 51). Los artículos viven junto al código: si cambia una pantalla, su
 * artículo se actualiza en el mismo PR. Cada artículo indica la pantalla que explica.
 */

export type HelpCategory = 'Primeros pasos' | 'Facturación' | 'Compras' | 'Nómina' | 'Tributario' | 'Contabilidad' | 'Cuenta';

export type HelpArticle = {
  id: string;
  categoria: HelpCategory;
  titulo: string;
  pasos: string[];
  consejo?: string;
  ruta?: string;
  rutaNombre?: string;
  palabras?: string;
};

export const HELP_CATEGORIES: HelpCategory[] = ['Primeros pasos', 'Facturación', 'Compras', 'Nómina', 'Tributario', 'Contabilidad', 'Cuenta'];

export const HELP_ARTICLES: HelpArticle[] = [
  {
    id: 'empresa',
    categoria: 'Primeros pasos',
    titulo: 'Configura los datos de tu empresa',
    pasos: [
      'Entra a Configuración fiscal.',
      'Revisa tu RUC y razón social: ContabFlow valida el dígito verificador del RUC.',
      'Completa la dirección matriz, el código de establecimiento y el punto de emisión.',
      'Indica tu régimen y obligaciones (obligado a llevar contabilidad, RIMPE, contribuyente especial).',
      'Guarda: tu calendario de vencimientos se arma solo con el noveno dígito del RUC.',
    ],
    consejo: 'El régimen cambia qué declaraciones te tocan. Si no estás seguro, revisa tu RUC en SRI en línea.',
    ruta: '/configuracion-fiscal',
    rutaNombre: 'Configuración fiscal',
    palabras: 'ruc razon social regimen rimpe establecimiento punto emision',
  },
  {
    id: 'firma',
    categoria: 'Primeros pasos',
    titulo: 'Sube tu firma electrónica (.p12)',
    pasos: [
      'En Configuración fiscal, busca la sección de firma electrónica.',
      'Elige tu archivo .p12 y escribe su clave.',
      'ContabFlow comprueba la firma y te muestra su fecha de vencimiento.',
      'La clave se guarda cifrada; nadie del equipo de ContabFlow puede verla.',
    ],
    consejo: 'Te avisamos antes de que la firma venza. Sube la nueva antes de esa fecha para no dejar de facturar.',
    ruta: '/configuracion-fiscal',
    rutaNombre: 'Configuración fiscal',
    palabras: 'p12 certificado firma clave vencimiento',
  },
  {
    id: 'pruebas',
    categoria: 'Primeros pasos',
    titulo: 'Emite tu primera factura de prueba',
    pasos: [
      'Deja el ambiente del SRI en «Pruebas» en Configuración fiscal.',
      'En Facturación, pulsa «Nueva Factura», elige un cliente y agrega un producto o una línea manual.',
      'Pulsa «Guardar y emitir al SRI».',
      'Cuando el estado diga AUTORIZADO, tu firma y tus datos están bien.',
    ],
    consejo: 'Las facturas de pruebas no tienen validez tributaria ni cuentan en tus declaraciones.',
    ruta: '/facturacion',
    rutaNombre: 'Facturación',
    palabras: 'ambiente pruebas autorizado emitir',
  },
  {
    id: 'produccion',
    categoria: 'Primeros pasos',
    titulo: 'Pasa al ambiente de producción',
    pasos: [
      'Cuando tu factura de prueba salga AUTORIZADA, entra a Configuración fiscal.',
      'Cambia el ambiente a «Producción».',
      'Confirma escribiendo tu RUC: así se evita un cambio por error.',
      'La numeración de producción va aparte de la de pruebas. Si vienes de otro sistema, escribe el último número emitido en «Numeración de comprobantes».',
    ],
    consejo: 'Desde aquí una factura autorizada no se anula: se corrige con una nota de crédito.',
    ruta: '/configuracion-fiscal',
    rutaNombre: 'Configuración fiscal',
    palabras: 'produccion ambiente secuencial numeracion',
  },
  {
    id: 'saldos',
    categoria: 'Primeros pasos',
    titulo: 'Carga tus saldos iniciales desde Excel',
    pasos: [
      'En Saldos iniciales, pulsa «Descargar plantilla Excel»: ya trae tus cuentas de activo, pasivo y patrimonio.',
      'Llena el debe o el haber con los saldos al cierre del periodo anterior.',
      'Súbela: ContabFlow muestra el asiento de apertura antes de guardarlo.',
      'Si no cuadra, la diferencia aparece y no se registra hasta corregirla.',
      'Después, en «Documentos pendientes de apertura», detalla las facturas por cobrar y por pagar para poder cobrarlas y pagarlas.',
    ],
    ruta: '/saldos-iniciales',
    rutaNombre: 'Saldos iniciales',
    palabras: 'apertura excel plantilla saldos',
  },
  {
    id: 'equipo',
    categoria: 'Primeros pasos',
    titulo: 'Invita a tu contador u otro usuario',
    pasos: [
      'Entra a Usuarios y roles y pulsa invitar.',
      'Escribe su correo y elige el rol (por ejemplo, contador).',
      'La persona recibe un correo, crea su acceso y verifica su correo.',
    ],
    consejo: 'Cada plan tiene un número máximo de usuarios por empresa.',
    ruta: '/usuarios-roles',
    rutaNombre: 'Usuarios y roles',
    palabras: 'usuario invitar contador rol permisos',
  },
  {
    id: 'nota-credito',
    categoria: 'Facturación',
    titulo: 'Corrige una factura con nota de crédito',
    pasos: [
      'En Notas de crédito, pulsa «Nueva Nota de Crédito».',
      'Elige la factura autorizada que corriges y escribe el motivo.',
      'Revisa los valores de la nota antes de emitir.',
      'Emítela al SRI: el asiento y el saldo del cliente se ajustan solos.',
    ],
    consejo: 'Una factura autorizada no se borra: siempre se corrige con nota de crédito.',
    ruta: '/notas-credito',
    rutaNombre: 'Notas de crédito',
    palabras: 'devolucion anular corregir',
  },
  {
    id: 'retencion',
    categoria: 'Facturación',
    titulo: 'Emite un comprobante de retención',
    pasos: [
      'En Retenciones, elige la compra (factura del proveedor) sobre la que retienes.',
      'Selecciona los códigos de renta e IVA: los porcentajes vienen del catálogo vigente.',
      'Emítela al SRI: al autorizarse baja el saldo por pagar al proveedor.',
    ],
    consejo: 'Lo retenido se declara en el Formulario 103 del mes (renta) y en el 104 (IVA).',
    ruta: '/retenciones',
    rutaNombre: 'Retenciones',
    palabras: 'retener proveedor 303 312 iva renta',
  },
  {
    id: 'recibidos',
    categoria: 'Compras',
    titulo: 'Registra compras desde el SRI sin tipearlas',
    pasos: [
      'En SRI en línea, descarga el reporte de comprobantes electrónicos recibidos (.txt), o junta los XML del correo.',
      'Súbelo en Comprobantes recibidos: ContabFlow descarga cada factura del SRI.',
      'Elige si cada una es mercadería o gasto (con su cuenta) y pulsa «Importar».',
    ],
    consejo: 'Si el total trae propina o ICE, la factura queda en «Revisar» para registrarla a mano.',
    ruta: '/comprobantes-recibidos',
    rutaNombre: 'Comprobantes recibidos',
    palabras: 'xml reporte recibidos importar compras masiva',
  },
  {
    id: 'compra',
    categoria: 'Compras',
    titulo: 'Registra una compra a mano',
    pasos: [
      'En Compras, crea una compra y elige el proveedor.',
      'Elige el tipo: Mercadería (va a inventario) o Gasto o servicio (va a una cuenta de gasto).',
      'Agrega las líneas con cantidad, precio e IVA.',
      'Si es a crédito, queda en Cuentas por pagar.',
    ],
    ruta: '/compras',
    rutaNombre: 'Compras',
    palabras: 'proveedor factura compra gasto mercaderia',
  },
  {
    id: 'kardex',
    categoria: 'Compras',
    titulo: 'Activa el Kardex y lleva el costo de ventas',
    pasos: [
      'En Inventario, abre Kardex y entra a «Activar Kardex».',
      'Revisa el costo inicial de cada producto (sale de la última compra) y escribe el que falte.',
      'Mira el cuadre con la cuenta Inventario y decide si registras el ajuste por la diferencia.',
      'Desde ese momento cada factura autorizada, nota de venta y nota de crédito registra su costo de ventas.',
      'Para mermas, daños o diferencias de conteo usa «Ajuste de inventario»: la cantidad ya no se edita en la ficha del producto.',
    ],
    consejo: 'El método es promedio ponderado: el costo se recalcula con cada compra y las devoluciones vuelven al costo con que salieron.',
    ruta: '/inventario/kardex',
    rutaNombre: 'Kardex',
    palabras: 'kardex inventario costo de ventas promedio ponderado ajuste merma existencia stock valuacion',
  },
  {
    id: 'rol',
    categoria: 'Nómina',
    titulo: 'Aprueba el rol de pagos del mes',
    pasos: [
      'En Nómina e IESS, crea las fichas de tus empleados.',
      'En «Rol del mes», registra las novedades (horas extra, bonos, anticipos) con el lápiz de cada fila.',
      'Pulsa «Aprobar rol y contabilizar»: se registra el asiento con las provisiones.',
      'Registra el pago de los netos y de la planilla del IESS contra caja o bancos.',
    ],
    consejo: 'Los roles del año se aprueban en orden, porque la retención de IR se acumula mes a mes.',
    ruta: '/nomina',
    rutaNombre: 'Nómina e IESS',
    palabras: 'empleados sueldo iess rol pagos',
  },
  {
    id: 'decimos',
    categoria: 'Nómina',
    titulo: 'Décimos mensuales o acumulados',
    pasos: [
      'En la ficha del empleado elige «Mensual» o «Acumulado» para el décimo tercero y el décimo cuarto.',
      'Si es acumulado, se provisiona cada mes en el rol.',
      'Págalo en su fecha desde la pestaña «Décimos acumulados».',
    ],
    consejo: 'Décimo tercero: hasta el 24 de diciembre. Décimo cuarto: Sierra y Amazonía hasta el 15 de agosto; Costa y Galápagos hasta el 15 de marzo.',
    ruta: '/nomina',
    rutaNombre: 'Nómina e IESS',
    palabras: 'decimo tercero cuarto fondos reserva vacaciones',
  },
  {
    id: 'f104',
    categoria: 'Tributario',
    titulo: 'Prepara el Formulario 104 (IVA)',
    pasos: [
      'En Impuestos → Declaraciones y calendario, abre «104».',
      'Pulsa «Recalcular desde sistema»: toma tus facturas autorizadas, compras y notas de crédito del mes.',
      'Revisa los avisos de facturas sin autorizar.',
      'Pulsa «Generar declaracion 104» y presenta los valores en SRI en línea.',
    ],
    ruta: '/tributos-sri',
    rutaNombre: 'Declaraciones y calendario',
    palabras: 'iva 104 declaracion mensual',
  },
  {
    id: 'f103',
    categoria: 'Tributario',
    titulo: 'Declara el Formulario 103 (retenciones)',
    pasos: [
      'En Impuestos → Declaraciones y calendario, abre «103» y elige el mes.',
      'Revisa los avisos: retenciones sin autorizar, compras sin retención o rol sin aprobar.',
      'Presenta en SRI en línea y luego pulsa «Marcar como declarado» con el número de formulario.',
      'Registra el pago al SRI contra bancos.',
    ],
    consejo: 'El cuadre compara lo retenido con el saldo contable de «retenciones por enterar».',
    ruta: '/tributos-sri',
    rutaNombre: 'Declaraciones y calendario',
    palabras: '103 retenciones fuente relacion dependencia',
  },
  {
    id: 'rdep',
    categoria: 'Tributario',
    titulo: 'Anexo RDEP y Formulario 107',
    pasos: [
      'En Impuestos → Declaraciones y calendario, abre «RDEP» y elige el año.',
      'Revisa los meses sin rol aprobado y los empleados marcados «revisar».',
      'Descarga el Excel para el programa RDEP del SRI.',
      'Entrega a cada empleado su Formulario 107 en PDF.',
    ],
    consejo: 'El RDEP se presenta entre enero y febrero según tu noveno dígito: confirma la fecha en el calendario del SRI.',
    ruta: '/tributos-sri',
    rutaNombre: 'Declaraciones y calendario',
    palabras: 'rdep 107 anexo relacion dependencia',
  },
  {
    id: 'conciliacion-tributaria',
    categoria: 'Tributario',
    titulo: 'Conciliación tributaria y provisión del IR',
    pasos: [
      'En Conciliación tributaria, elige el ejercicio.',
      'Revisa ingresos y gastos de tus libros, y agrega gastos no deducibles e ingresos exentos.',
      'Registra la provisión de participación de trabajadores e impuesto a la renta al 31 de diciembre.',
    ],
    consejo: 'Revísala con tu contador antes de declarar: ContabFlow suma, pero no decide qué es deducible.',
    ruta: '/conciliacion-tributaria',
    rutaNombre: 'Conciliación tributaria',
    palabras: 'impuesto renta 101 utilidad participacion',
  },
  {
    id: 'cierre',
    categoria: 'Contabilidad',
    titulo: 'Cierra un periodo o el ejercicio',
    pasos: [
      'En Periodos, cierra cada mes cuando esté revisado: ya no se podrán registrar asientos con esa fecha.',
      'Al final del año, registra el asiento de cierre del ejercicio.',
      'Si necesitas corregir, revierte el cierre desde la misma pantalla.',
    ],
    ruta: '/periodos',
    rutaNombre: 'Periodos',
    palabras: 'cierre mes ejercicio bloquear periodo',
  },
  {
    id: 'lector-codigo-barras',
    categoria: 'Facturación',
    titulo: 'Usa un lector de código de barras',
    pasos: [
      'Conecta el lector USB. Funciona como un teclado: no hay que instalar nada, solo debe terminar cada lectura con Enter.',
      'En Inventario, edita el producto, haz clic en Código de barras y pasa el lector. La caja lleva su propio código en Presentaciones.',
      'En Punto de venta o en Compras, pasa el lector: el producto se agrega solo.',
      'En Comprobantes recibidos, pásalo por la clave de acceso de la factura del proveedor para traerla del SRI.',
    ],
    ruta: '/inventario',
    rutaNombre: 'Inventario',
    palabras: 'escaner scanner pistola barras ean upc gtin clave acceso lector usb',
  },
  {
    id: 'cuentas-bancarias',
    categoria: 'Contabilidad',
    titulo: 'Registra tus bancos, cajas y tarjetas',
    pasos: [
      'En Cuentas bancarias, pulsa Nueva cuenta y elige si es banco, caja o tarjeta de crédito.',
      'Marca para qué la usas: proveedores, nómina, impuestos, cobros…',
      'Compara el saldo con el de tus libros. Guardar la cuenta no crea ningún asiento.',
      'En cada pago o cobro aparece elegida y la puedes cambiar solo para esa operación.',
    ],
    ruta: '/cuentas-bancarias',
    rutaNombre: 'Cuentas bancarias',
    palabras: 'banco cooperativa caja chica tarjeta credito numero cuenta uso pago nomina proveedores',
  },
  {
    id: 'ubicaciones',
    categoria: 'Facturación',
    titulo: 'Ordena a tus clientes por asociación y pasillo',
    pasos: [
      'En Clientes, pulsa Ubicaciones y crea tus asociaciones, o carga las del Mayorista Textil de Ambato.',
      'Ordena los pasillos como los recorres e indica cuántos bloques tiene cada uno.',
      'En la ficha del cliente elige asociación, pasillo y bloque. El local y la referencia se escriben a mano.',
    ],
    ruta: '/clientes/ubicaciones',
    rutaNombre: 'Ubicaciones',
    palabras: 'mercado mayorista textil pasaje pasillo bloque local recorrido ruta',
  },
  {
    id: 'conciliacion',
    categoria: 'Contabilidad',
    titulo: 'Concilia tu cuenta bancaria',
    pasos: [
      'En Conciliación bancaria, importa el estado de cuenta del banco.',
      'ContabFlow propone las coincidencias con tus movimientos registrados.',
      'Confirma, y registra lo que falte (comisiones, intereses).',
    ],
    ruta: '/conciliacion',
    rutaNombre: 'Conciliación bancaria',
    palabras: 'banco estado cuenta extracto',
  },
  {
    id: 'exportar',
    categoria: 'Cuenta',
    titulo: 'Exporta todos tus datos',
    pasos: [
      'En Configuración General, busca la sección de respaldo de datos.',
      'Genera y descarga el respaldo de tu empresa.',
      'Si tu plan está vencido, la descarga sigue disponible en Mi suscripción.',
    ],
    ruta: '/settings',
    rutaNombre: 'Configuración General',
    palabras: 'respaldo backup exportar datos',
  },
  {
    id: 'soporte',
    categoria: 'Cuenta',
    titulo: 'Escribe a soporte',
    pasos: ['Entra a Soporte.', 'Describe qué intentabas hacer, en qué pantalla y qué mensaje viste.', 'Te respondemos en la misma conversación.'],
    ruta: '/soporte',
    rutaNombre: 'Soporte',
    palabras: 'ayuda problema error ticket',
  },
];

/** Artículo de la pantalla actual, por prefijo de ruta (el más específico gana). */
const ROUTE_ARTICLE: Array<[string, string]> = [
  ['/configuracion-fiscal', 'firma'],
  ['/facturacion', 'pruebas'],
  ['/notas-credito', 'nota-credito'],
  ['/retenciones', 'retencion'],
  ['/comprobantes-recibidos', 'recibidos'],
  ['/compras', 'compra'],
  ['/nomina', 'rol'],
  ['/tributos-sri', 'f103'],
  ['/conciliacion-tributaria', 'conciliacion-tributaria'],
  ['/saldos-iniciales', 'saldos'],
  ['/usuarios-roles', 'equipo'],
  ['/periodos', 'cierre'],
  ['/cuentas-bancarias', 'cuentas-bancarias'],
  ['/clientes/ubicaciones', 'ubicaciones'],
  ['/conciliacion', 'conciliacion'],
  ['/settings', 'exportar'],
];

export function articleForPath(pathname: string): HelpArticle | null {
  const match = ROUTE_ARTICLE.filter(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`)).sort((a, b) => b[0].length - a[0].length)[0];
  return match ? HELP_ARTICLES.find((a) => a.id === match[1]) ?? null : null;
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Búsqueda sin tildes en título, pasos, consejo y palabras clave; el título pesa más. */
export function searchArticles(query: string, categoria?: HelpCategory | null): HelpArticle[] {
  const terms = norm(query).split(/\s+/).filter(Boolean);
  const pool = HELP_ARTICLES.filter((a) => !categoria || a.categoria === categoria);
  if (!terms.length) return pool;
  return pool
    .map((a) => {
      const titulo = norm(a.titulo);
      const cuerpo = norm(`${a.pasos.join(' ')} ${a.consejo ?? ''} ${a.palabras ?? ''}`);
      let score = 0;
      for (const t of terms) {
        if (titulo.includes(t)) score += 3;
        else if (cuerpo.includes(t)) score += 1;
        else return null;
      }
      return { a, score };
    })
    .filter((x): x is { a: HelpArticle; score: number } => !!x)
    .sort((x, y) => y.score - x.score)
    .map((x) => x.a);
}

export const HELP_EVENT = 'contabflow:ayuda';
/** Abre el centro de ayuda (opcionalmente en un artículo) desde cualquier componente. */
export function openHelp(articleId?: string) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(HELP_EVENT, { detail: { articleId } }));
}
