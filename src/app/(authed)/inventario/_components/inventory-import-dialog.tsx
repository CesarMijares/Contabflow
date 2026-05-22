'use client'

import { RefreshCw, Upload, X } from 'lucide-react'
import { Button } from '@/components/ui/button'

type InventoryImportDialogProps = {
  open: boolean
  importFile: File | null
  importando: boolean
  onClose: () => void
  onImport: () => void | Promise<void>
  setImportFile: (file: File | null) => void
}

const IMPORT_FIELDS = [
  ['codigo_principal', 'Si', 'JAM-001'],
  ['nombre', 'Si', 'Flor de jamaica'],
  ['categoria', 'No', 'Insumos'],
  ['unidad_medida', 'No', 'gramos'],
  ['cantidad', 'No', '25'],
  ['precio_unitario', 'No', '5.00'],
  ['tarifa_iva', 'No', '15'],
  ['proveedor_ruc', 'No', '1790012345001'],
  ['proveedor_nombre', 'No', 'Proveedor Andino'],
]

export function InventoryImportDialog({
  open,
  importFile,
  importando,
  onClose,
  onImport,
  setImportFile,
}: InventoryImportDialogProps) {
  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4">
      <div className="flex max-h-[calc(100vh-16px)] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl sm:max-h-[90vh]">
        <div className="shrink-0 border-b border-gray-100 px-4 py-4 sm:px-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-gray-900">Carga masiva de productos y servicios</h2>
            <button onClick={onClose} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100">
              <X className="h-5 w-5" />
            </button>
          </div>
          <p className="mt-1 text-sm text-gray-500">
            Sube un Excel o XML. Si el proveedor no existe, se crea como proveedor activo con los datos del archivo.
          </p>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
            <p className="font-semibold">Formato esperado</p>
            <p className="mt-1">
              Columnas Excel o etiquetas XML: codigo_principal, codigo_auxiliar, nombre, categoria, unidad_medida,
              cantidad, precio_unitario, tarifa_iva, proveedor_ruc, proveedor_nombre, proveedor_email,
              proveedor_telefono, info_adicional.
            </p>
            <div className="mt-3 overflow-x-auto rounded-lg border border-blue-100 bg-white">
              <table className="w-full text-xs">
                <thead className="bg-blue-100 text-blue-900">
                  <tr>
                    <th className="px-3 py-2 text-left">Campo</th>
                    <th className="px-3 py-2 text-left">Obligatorio</th>
                    <th className="px-3 py-2 text-left">Ejemplo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-50">
                  {IMPORT_FIELDS.map(([campo, obligatorio, ejemplo]) => (
                    <tr key={campo}>
                      <td className="px-3 py-2 font-mono">{campo}</td>
                      <td className="px-3 py-2">{obligatorio}</td>
                      <td className="px-3 py-2">{ejemplo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
              Archivo Excel o XML
            </label>
            <input
              type="file"
              accept=".xlsx,.xls,.xml"
              onChange={event => setImportFile(event.target.files?.[0] || null)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm file:mr-4 file:rounded-md file:border-0 file:bg-green-600 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-white hover:file:bg-green-700"
            />
            {importFile && (
              <p className="mt-2 text-xs text-gray-500">
                Archivo seleccionado: <span className="font-medium">{importFile.name}</span>
              </p>
            )}
          </div>
        </div>

        <div className="shrink-0 border-t border-gray-100 px-4 py-4 sm:px-6">
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={onClose}>Cancelar</Button>
            <Button
              onClick={onImport}
              disabled={!importFile || importando}
              className="w-full bg-blue-600 text-white hover:bg-blue-700 sm:w-auto sm:min-w-[150px]"
            >
              {importando
                ? <><RefreshCw className="mr-2 h-4 w-4 animate-spin" />Importando...</>
                : <><Upload className="mr-2 h-4 w-4" />Importar</>}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
