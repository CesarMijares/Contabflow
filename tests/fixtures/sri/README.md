# Esquemas del SRI para las pruebas

## rdep-2023.xsd

Esquema oficial del anexo RDEP («Esquema RDEP 2023.xsd» del SRI), copia **byte por byte** del archivo
descargado del sitio del SRI. Se usa para validar con `xmllint` cada XML que genera `src/lib/rdep-xml.ts`
(`tests/rdep-xml.test.ts`). No editarlo: ni formato, ni saltos de línea (por eso `.gitattributes` lo marca
como binario para Git).

- **Origen:** <https://www.sri.gob.ec/o/sri-portlet-biblioteca-alfresco-internet/descargar/62837cc4-2de7-472c-9108-9b61bce8a38e/Esquema%20RDEP%202023.xsd>
  (SRI › Anexos › RDEP). Descargado por el dueño del proyecto el 12 de diciembre de 2026.
- **SHA-256:** `9067640f71c4c14549c5376e0f5c357d01f69189b24346ff70408adbb5c68046`.
- **Si el SRI publica un esquema nuevo:** reemplazar este archivo, actualizar la huella aquí y en
  `tests/rdep-xml.test.ts`, y volver a correr las pruebas.
