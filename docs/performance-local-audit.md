# Auditoria local de performance

Esta auditoria no depende del dominio final. Sirve para detectar archivos grandes, exceso de componentes cliente y riesgos antes de publicar.

## Comando de inventario

```powershell
npm run performance:inventory
```

Salida:

```text
reports/performance-inventory.json
```

El reporte incluye:

- Total de archivos revisados.
- Cantidad de client components.
- Top de archivos mas grandes.
- Top de client components mas grandes.
- Imports directos de Firebase cliente dentro de pantallas/componentes.

## Umbrales iniciales

Estos umbrales son de control interno, no bloquean el build:

- Client components muy grandes: revisar sobre 35 KB por archivo.
- Pantallas sobre 1.000 lineas: considerar dividir por secciones.
- Imports directos Firebase en UI: evitar salvo infraestructura autorizada.
- Modales grandes: probar 1366x768 y mobile.
- OCR/reportes/backup: vigilar duracion en Vercel.

## Rutas a medir manualmente

SaaS local:

```text
http://localhost:3000/dashboard
http://localhost:3000/compras
http://localhost:3000/facturacion
http://localhost:3000/tributos-sri
http://localhost:3000/settings
http://localhost:3000/scanner-diagnostico
```

Landing local:

```text
http://localhost:3000/
http://localhost:3000/precios
http://localhost:3000/contacto
```

Si ejecutas SaaS y landing al mismo tiempo, usa puertos distintos.

## Lighthouse local

Ejecutar desde Chrome DevTools:

1. Abrir la ruta.
2. DevTools > Lighthouse.
3. Modo mobile primero.
4. Categorias: Performance, Accessibility, Best Practices, SEO.
5. Guardar captura o HTML del reporte.

Objetivo landing:

- Performance >= 90.
- Accessibility >= 90.
- SEO >= 90.

Objetivo SaaS:

- Sin errores de consola en flujo principal.
- Sin layout shift visible.
- Formularios y modales sin desborde.
- Tiempo razonable al abrir compras, facturacion y tributos.

## Acciones correctivas comunes

- Dividir pantallas grandes en componentes.
- Mover calculos pesados a API.
- Reducir client components.
- Usar miniaturas para imagenes.
- Evitar cargar listas completas si no son necesarias.
- Agregar paginacion o filtros server-side cuando crezcan los datos.
