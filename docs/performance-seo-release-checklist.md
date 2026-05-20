# Performance, SEO y release web

Este bloque aplica antes de comprar dominio y se repite cuando exista dominio final.

## Performance SaaS

- [ ] Revisar rutas con mas JS cliente.
- [ ] Evitar `use client` innecesario en pantallas informativas.
- [ ] Validar modales grandes en 1366x768 y mobile.
- [ ] Probar OCR/upload con archivos limite.
- [ ] Probar reportes grandes con datos demo.
- [ ] Verificar que imagenes de producto usen miniatura y no original pesado.
- [ ] Revisar duracion de funciones OCR, backups, Form 104, Form 102.

## Performance landing

- [ ] Lighthouse Performance mayor o igual a 90.
- [ ] Lighthouse Accessibility mayor o igual a 90.
- [ ] Lighthouse SEO mayor o igual a 90.
- [ ] Imagen hero optimizada.
- [ ] Sin layout shift visible.
- [ ] Precios y CTA visibles en mobile.

## SEO landing

- [ ] `metadataBase` usa `NEXT_PUBLIC_SITE_URL`.
- [ ] `sitemap.ts` usa URL configurable.
- [ ] `robots.ts` habilita indexacion.
- [ ] OpenGraph completo.
- [ ] Paginas legales listas.
- [ ] Search Console pendiente hasta tener dominio final.

## Google indexacion

Pendiente hasta dominio final:

- Agregar dominio en Google Search Console.
- Verificar propiedad DNS.
- Enviar sitemap.
- Revisar cobertura.

## Release candidate

- [ ] Builds SaaS y landing sin errores.
- [ ] Typecheck SaaS y landing sin errores.
- [ ] Lint sin errores.
- [ ] Tests contables/API sin fallos.
- [ ] `npm run release:check` sin fallos.
- [ ] `npm run test:accounting` sin fallos.
- [ ] `npm run release:check:full` sin fallos antes de publicar fuera del sandbox.
- [ ] Firestore rules desplegadas.
- [ ] Vercel envs revisadas.
- [ ] Stripe/Datafast/manual billing probados.
- [ ] Scanner local probado.
- [ ] Backup/restore probado.
