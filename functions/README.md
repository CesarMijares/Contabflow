# Firebase Functions

El entrypoint activo de Cloud Functions es `lib/index.js`.

El codigo fuente vive en `src/` y se compila con:

```bash
npm run build
```

No agregues `index.js` o `index.ts` en la raiz de `functions/`. Esos archivos compiten con el codigo compilado en `lib/` y pueden provocar que Firebase despliegue una implementacion obsoleta.
