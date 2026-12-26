# API Ruta Mayorista · Fase 1

Base: `/api/ruta/*`. Autenticación `Authorization: Bearer <ID token Firebase>`.
El `companyId` se valida en servidor contra la membresía y el rol del usuario
(owner/admin/accountant/contador) y exige plan Básico o superior.

## Lectura

- `GET /api/ruta/bootstrap?companyId=…` — clientes con ubicación y saldo,
  catálogo de ubicaciones, productos con precio/stock/foto, deudores, carga
  del día y `qrDeuna` (QR de cobro de la empresa, solo para sus miembros).
  Payload `version: 1` para caché offline de la app (Fase 2).
- `GET /api/ruta/deudores?companyId=…` — saldo > 0 agrupado por cliente, en
  orden de recorrido (asociación → pasillo → bloque → local).
- `GET /api/ruta/carga-dia?companyId=…&fecha=AAAA-MM-DD` — carga de la persona
  autenticada (o `uid` de un miembro, para supervisión).

## Escritura idempotente

Toda escritura exige `operacion_uuid` (UUID generado en el teléfono) y
`companyId`. La operación se guarda en
`companies/{companyId}/ruta_operaciones/{uuid}` en la misma transacción que su
efecto: reenviar el mismo UUID devuelve el resultado original con
`duplicada: true` y suma un intento visible en el panel del admin.

- `POST /api/ruta/carga-dia` — `{ operacion_uuid, fecha, items[] }` suma carga.
- `POST /api/ruta/ventas` — `{ operacion_uuid, fecha, cliente_id?, tipo:
  contado|fiado|parcial, pagado?, metodo_pago, items[{productoId, cantidad,
  precioUnitario?, tarifaIva?}] }`. Crea la factura borrador `canal: 'ruta'`,
  descuenta el stock entregado (marcado reservado para no descontar dos veces
  al emitir) y deja la deuda en `saldoRuta` de esa misma factura. Fiado/parcial
  exige cliente identificado **con ubicación del local** (asociación, pasillo
  y número de local; sin ubicación se rechaza con `FIADO_SIN_UBICACION`), y
  puede traer `cliente_nuevo {nombre, ubicacion}` para crear el cliente del
  local en la misma transacción (también sin señal). Transferencia/Deuna con
  pago exigen `numero_transaccion` (único por banco, como en abonos).
- `POST /api/ruta/abonos` — `{ operacion_uuid, fecha, factura_id, monto,
  metodo, banco?, numero_transaccion? }`. El n.º de transacción es obligatorio
  salvo efectivo y no puede repetirse por banco. Si la factura ya tiene cuenta
  por cobrar, registra el cobro contable existente; si aún es borrador de ruta,
  abona sobre `saldoRuta` (al autorizarse el comprobante, el saldo ya descuenta
  `cobrosRuta`).
- `POST /api/ruta/clientes` — alta rápida con `ubicacion`
  `{asociacionId, pasilloId, bloque, local, referencia}` validada contra el
  catálogo de la empresa.
- `POST /api/ruta/productos` — plato/producto desde la app
  `{ producto_id?, nombre, precio, stock?, tarifaIva?, categoria?, foto? }`;
  la foto viaja como data URL comprimido (JPG/PNG/WebP, máx. 350 KB, tipo
  real por bytes) y queda en `foto_ruta` del producto de la empresa.
- `POST /api/ruta/qr-deuna` — `{ imagen }` guarda/reemplaza el QR de cobro
  Deuna en `companies/{companyId}/config/qr_deuna`, enlazado al id de la
  empresa (es el QR al que pagan los clientes); solo lo lee el bootstrap de
  quien tiene membresía. Misma validación de imagen.
- `POST /api/ruta/gastos` — `{ concepto, monto, metodo? }`.
- `POST /api/ruta/consumo-merma` — `{ tipo: consumo|merma, motivo?, items[] }`;
  descuenta inventario/kardex y la carga del día.
- `POST /api/ruta/traspasos` — `{ destino_uid, items[] }`; el destino debe ser
  miembro de la empresa. Ajusta la carga de ambas personas atómicamente.
- `POST /api/ruta/cierre` — `{ fecha, efectivo_contado? }`; calcula ventas,
  cobros, gastos, efectivo esperado/diferencia y botellas restantes desde las
  operaciones y la carga del día, y guarda `ruta_cierres/{fecha}_{uid}`.

## Panel del admin

`admin.iatalenthub.com/ruta-api`, permiso `ruta:view` (solo superadmin):
KPIs del día, operaciones con filtros y detalle, duplicados bloqueados,
errores, carga del día, cierre y lista de endpoints. Sin datos de ejemplo.

El panel trae además el **probador de aceptación**: ejecuta en el servidor
del admin, autenticándose como el propio superadmin que lo pulsa (custom
token Firebase de su uid canjeado por ID token; nunca se muestra ni se
registra), el guion completo contra esta API —bootstrap, cliente con
ubicación, carga, venta parcial, duplicado bloqueado, abono, transacción
repetida, aislamiento, concurrencia y cierre— solo sobre empresas cuyo
nombre dice PRUEBA y confirmando el nombre exacto. Cada corrida queda en
`internal_audit_logs` (acción `ruta_probador`). El efectivo esperado del
cierre solo cuenta operaciones en efectivo.

El panel trae también el **sembrador de la demo de restaurante** (reunión de
enero 2027): crea si no existe la empresa exacta «Restaurante — DEMO» del
superadmin (plan Básico en el documento de la empresa; no cambia el plan ni
la empresa activa del dueño) o la reutiliza sin duplicados, con menú de
comida con fotos (generadas con el modelo de imagen de Muse el
2026-12-26, guardadas en ContabFlow como `foto_ruta` del producto), clientes ficticios
en locales del mercado —catálogo Salón sin Terraza y las mismas asociaciones
y pasillos de Johanna, sin número de mesa—, carga del día
y 4 deudas vivas por $28,50 sembradas por esta misma API con UUID fijos.
Repetir no duplica ni infla deudas. **Reinicio antes de la reunión:**
«Reiniciar y sembrar» borra solo las operaciones/facturas de siembra de la
empresa DEMO, restaura el stock inicial y vuelve a sembrar; las ventas de
ensayo hechas a mano quedan en el historial. Cada corrida queda en
`internal_audit_logs` (acción `ruta_demo`). En la PWA, esa empresa muestra
vocabulario «Locales» y la ficha visual de **Platos del día** (foto, precio,
botones 1/2/3/+; Cobrar lleva a Efectivo/Transferencia/Deuna/Fiado, con el
fiado exigiendo la ubicación del local), detección por nombre exacto,
provisional. Si la demo ya estaba sembrada con mesas, sembrar/reiniciar las
quita solo en la empresa DEMO y solo si no les queda saldo por cobrar.

El panel trae además el **usuario demo limitado** para esa reunión:
«Crear / restablecer usuario demo» crea o restablece
`demo-restaurante@iatalenthub.com` con correo verificado y membresía única
en «Restaurante — DEMO» como `accountant` (mínimo privilegio de esta API;
sin rol interno y sin MFA, así que no entra al admin ni ve otra empresa).
Exige sembrar primero la demo y confirmar el nombre exacto. La contraseña
se genera en servidor y se muestra una sola vez al superadmin: nunca se
guarda en claro ni en auditoría. Restablecer genera otra, invalida la
anterior y revoca sesiones y refresh tokens. Si el correo ya tuviera
accesos fuera de la demo, se detiene con 409 sin tocar nada. Cada corrida
queda en `internal_audit_logs` (acción `ruta_demo_usuario`).

## Pendiente Fase 4 / decisiones

Emisión del comprobante (factura electrónica o nota de venta), régimen/RUC de
la carpa, política si el SRI rechaza una venta ya entregada (el stock de ruta
no se devuelve automáticamente), precios DXN finales y rol limitado de Johanna.
