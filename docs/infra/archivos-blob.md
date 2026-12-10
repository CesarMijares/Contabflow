# Archivos en Vercel Blob

## Qué se guarda y dónde

| Uso (`scope`) | Ruta | Tipos aceptados | Máximo |
|---|---|---|---|
| `sales-invoice` | `company-assets/<empresa>/facturas-ventas/` | PNG, JPG, WebP, PDF | 10 MB |
| `purchase-invoice` | `company-assets/<empresa>/facturas-compras/` | PNG, JPG, WebP, PDF | 10 MB |
| `scanned-document` | `company-assets/<empresa>/documentos-escaneados/` | PNG, JPG, WebP, PDF | 10 MB |
| `product-image` | `company-assets/<empresa>/productos/` | PNG, JPG, WebP | 2 MB |
| `billing-proof` | `billing-proofs/<empresa>/` | PNG, JPG, WebP, PDF | 10 MB |

- El **certificado .p12** y el **logo** ya no van a Blob: se guardan cifrados en Firestore
  (`config/firma_certificado` y `config/logo_emisor`). Los archivos antiguos en
  `company-assets/<empresa>/certificado/` solo los lee el servidor al firmar.
- Todo es `access: 'private'`. El navegador nunca recibe una URL pública: lee por
  `/api/blob/file`, que exige sesión activa y pertenecer a la empresa.

## Reglas de seguridad (código: `src/lib/blob-files.ts`)

1. **El tipo real se detecta por los bytes**, no por la extensión ni el Content-Type del
   navegador. Un HTML con nombre `.png` se rechaza y la extensión se corrige a la real.
2. **Nombres seguros**: sin acentos ni símbolos, máximo 60 caracteres, con marca de tiempo
   y 8 caracteres aleatorios.
3. **Rutas por empresa**: lectura, borrado y reemplazo validan el prefijo de la empresa y
   rechazan segmentos `..`.
4. **El .p12 no se descarga ni se borra** por `/api/blob/file` ni `/api/blob/delete`,
   ni siquiera el dueño.
5. **Entrega segura**: solo imágenes y PDF se muestran en el navegador (`inline`); cualquier
   otro tipo guardado antes se entrega como binario descargable. Siempre con `nosniff`,
   CSP `sandbox` y `no-store`.
6. **Sesión revocada = sin archivos**: `/api/blob/*` exige la sesión activa
   (cabecera `x-contabflow-session-id`), igual que el resto de la API.

Pruebas: `tests/blob-files.test.ts` y `tests/e2e-tenants/archivos-blob.test.ts`.

## Almacenamiento propio por ambiente (paso del dueño)

Hoy el almacenamiento Blob puede estar compartido con otros proyectos. Así, cualquier
proyecto con su token podría leer o borrar archivos de ContabFlow, y todos comparten
el mismo cupo. Antes de lanzar:

1. En Vercel → **Storage** → **Create** → **Blob**, crea `contabflow-produccion`.
2. Conéctalo **solo** al proyecto `contabflow` y **solo** al ambiente **Production**.
   Vercel crea `BLOB_READ_WRITE_TOKEN` en ese ambiente.
3. Crea `contabflow-preview` y conéctalo solo a **Preview** (y Development, si lo usas).
4. En el almacenamiento antiguo, revisa en **Projects** qué otros proyectos lo usan.
   Desconecta ContabFlow de él.
5. Redespliega.

No hace falta migrar archivos: hoy todo lo guardado es de prueba. Los registros antiguos
que apunten al almacenamiento viejo mostrarán "archivo no encontrado"; el logo y el .p12
ya viven en Firestore.

> El plan Hobby de Vercel es para uso no comercial. Para cobrar a clientes, el proyecto
> debe estar en Vercel Pro (ítems 8 y 9).
