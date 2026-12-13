# Esquemas del SRI para las pruebas

## rdep-2023.xsd

Esquema del anexo RDEP («Esquema RDEP 2023.xsd» del SRI), que se usa para validar con `xmllint` cada XML
que genera `src/lib/rdep-xml.ts` (`tests/rdep-xml.test.ts`).

- **Origen oficial:** <https://www.sri.gob.ec/o/sri-portlet-biblioteca-alfresco-internet/descargar/62837cc4-2de7-472c-9108-9b61bce8a38e/Esquema%20RDEP%202023.xsd>
  (SRI › Anexos y guías › RDEP).
- **Copia tomada de:** proyecto `cormaza/frappe_ec_hr`, archivo `ec_hr/payroll/schemas/rdep-2023.xsd`,
  commit `b5f66d1ae07de724aba01d276efcdbdece8f8344`, licencia MIT (aviso abajo).
- **SHA-256:** `5d09e36e34e9f4ae5f07ceaaf4479f7eb007e8ebc7db49a30af495be0b44c646`.
- **Verificación:** el 11 de diciembre de 2026 se comparó la lista y el orden de elementos con el archivo
  oficial del SRI: coinciden. Antes de la temporada de presentación, descargar el `.xsd` oficial y
  comparar byte por byte; si el SRI publica uno nuevo, reemplazarlo aquí y volver a correr las pruebas.

### Aviso de licencia de la copia

MIT License — Copyright (c) 2026 Ecuador HR Contributors.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation
the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of
the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
IN THE SOFTWARE.
