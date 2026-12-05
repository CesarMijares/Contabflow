# Esquemas XSD del SRI (solo para pruebas)

- `factura_V1.1.0.xsd`, `NotaCredito_V1.1.0.xsd`, `NotaDebito_V1.0.0.xsd`,
  `ComprobanteRetencion_V2.0.0.xsd`, `GuiaRemision_V1.1.0.xsd`,
  `LiquidacionCompra_V1.1.0.xsd` y `xmldsig-core-schema.xsd` se tomaron del paquete npm
  `facturacion-electronica-ec@1.0.1` (licencia MIT), que los incluye como copia de
  los esquemas publicados por el SRI.
- Cambio local (en todos los que tienen el campo): en `contribuyenteRimpe` se agregó el valor
  `CONTRIBUYENTE NEGOCIO POPULAR - RÉGIMEN RIMPE`, que el SRI usa para negocios
  populares y no estaba en esa copia. Confirmar con una emisión real en el
  ambiente de pruebas (celcer) y actualizar estos archivos si el SRI publica una
  versión nueva.
- La validación local no reemplaza la recepción del SRI: también revisa reglas
  que el XSD no expresa (totales, clave de acceso, RUC habilitado, etc.).
