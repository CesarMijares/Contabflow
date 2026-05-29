'use client';

import Link from 'next/link';
import { ExternalLink, Eye, Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { InvoiceImagePreview } from './invoice-image-preview';

type Proveedor = {
  id: string;
  nombre: string;
};

type CompraHistorica = {
  id: string;
  proveedorNombre?: string;
  proveedorRuc?: string;
  fecha?: string;
  numeroDocumento?: string | null;
  total?: number;
  estado?: string;
  documentStatus?: string | null;
  facturaImagenPathname?: string | null;
  facturaImagenNombre?: string | null;
};

type PurchaseHistorySectionProps = {
  companyId?: string | null;
  proveedores: Proveedor[];
  compras: CompraHistorica[];
  busquedaFactura: string;
  historialProveedorId: string;
  historialEstado: string;
  historialFechaDesde: string;
  historialFechaHasta: string;
  historialMontoMin: string;
  historialMontoMax: string;
  getToken: () => Promise<string>;
  onBusquedaFacturaChange: (value: string) => void;
  onHistorialProveedorChange: (value: string) => void;
  onHistorialEstadoChange: (value: string) => void;
  onHistorialFechaDesdeChange: (value: string) => void;
  onHistorialFechaHastaChange: (value: string) => void;
  onHistorialMontoMinChange: (value: string) => void;
  onHistorialMontoMaxChange: (value: string) => void;
  onClearFilters: () => void;
  onViewDetail: (compra: CompraHistorica) => void;
};

const numberValue = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);

export function PurchaseHistorySection({
  companyId,
  proveedores,
  compras,
  busquedaFactura,
  historialProveedorId,
  historialEstado,
  historialFechaDesde,
  historialFechaHasta,
  historialMontoMin,
  historialMontoMax,
  getToken,
  onBusquedaFacturaChange,
  onHistorialProveedorChange,
  onHistorialEstadoChange,
  onHistorialFechaDesdeChange,
  onHistorialFechaHastaChange,
  onHistorialMontoMinChange,
  onHistorialMontoMaxChange,
  onClearFilters,
  onViewDetail,
}: PurchaseHistorySectionProps) {
  const providerFilterItems = [
    { value: 'todos', label: 'Todos los proveedores', keywords: 'todos proveedores' },
    ...proveedores.map((proveedor) => ({
      value: proveedor.id,
      label: proveedor.nombre,
      keywords: proveedor.nombre,
    })),
  ];

  return (
    <Card className="overflow-hidden border-blue-100">
      <CardHeader className="border-b border-blue-100 bg-blue-50/70">
        <CardTitle>Facturas registradas</CardTitle>
        <CardDescription>
          Por defecto se muestra el mes en curso. Usa la búsqueda para encontrar compras de meses anteriores.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 pt-6">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={busquedaFactura}
            onChange={(event) => onBusquedaFacturaChange(event.target.value)}
            placeholder="Buscar factura, proveedor, RUC o producto..."
            className="pl-9"
          />
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <div className="space-y-2">
            <Label>Proveedor</Label>
            <SearchableSelect
              items={providerFilterItems}
              value={historialProveedorId}
              onValueChange={onHistorialProveedorChange}
              placeholder="Todos los proveedores"
              searchPlaceholder="Buscar proveedor..."
              emptyMessage="No se encontraron proveedores."
            />
          </div>
          <div className="space-y-2">
            <Label>Estado</Label>
            <Select value={historialEstado} onValueChange={onHistorialEstadoChange}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos los estados</SelectItem>
                <SelectItem value="pendiente">Pendiente</SelectItem>
                <SelectItem value="pagada">Pagada</SelectItem>
                <SelectItem value="anulada">Anulada</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-2">
              <Label>Desde</Label>
              <Input
                type="date"
                value={historialFechaDesde}
                onChange={(event) => onHistorialFechaDesdeChange(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Hasta</Label>
              <Input
                type="date"
                value={historialFechaHasta}
                onChange={(event) => onHistorialFechaHastaChange(event.target.value)}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-2">
              <Label>Monto min.</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={historialMontoMin}
                onChange={(event) => onHistorialMontoMinChange(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Monto max.</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={historialMontoMax}
                onChange={(event) => onHistorialMontoMaxChange(event.target.value)}
              />
            </div>
          </div>
          <div className="flex items-end">
            <Button type="button" variant="outline" className="w-full rounded-[3px]" onClick={onClearFilters}>
              Limpiar filtros
            </Button>
          </div>
        </div>

        {compras.length === 0 ? (
          <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
            No hay compras para los filtros aplicados.
          </div>
        ) : (
          <div className="space-y-3">
            {compras.map((compra) => (
              <div key={compra.id} className="flex gap-3 rounded-md border p-3">
                <InvoiceImagePreview
                  companyId={companyId}
                  pathname={compra.facturaImagenPathname}
                  alt={`Factura ${compra.numeroDocumento ?? compra.id}`}
                  getToken={getToken}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">
                        {compra.numeroDocumento || 'Factura sin número'}
                      </p>
                      <p className="truncate text-sm text-muted-foreground">
                        {compra.proveedorNombre || 'Proveedor no registrado'}
                      </p>
                    </div>
                    <div className="flex flex-wrap justify-end gap-2">
                      {compra.documentStatus === 'Corregido' && (
                        <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100">
                          Corregida
                        </Badge>
                      )}
                      <Badge variant={compra.facturaImagenPathname ? 'default' : 'outline'}>
                        {compra.facturaImagenPathname ? 'Con imagen' : 'Sin imagen'}
                      </Badge>
                    </div>
                  </div>
                  <div className="mt-2 grid gap-1 text-xs text-muted-foreground sm:grid-cols-3">
                    <span>Fecha: {compra.fecha || 'sin fecha'}</span>
                    <span>Total: {formatCurrency(numberValue(compra.total))}</span>
                    <span>Estado: {compra.estado || 'sin estado'}</span>
                  </div>
                  {compra.facturaImagenNombre && (
                    <p className="mt-2 truncate text-xs text-muted-foreground">
                      Archivo: {compra.facturaImagenNombre}
                    </p>
                  )}
                  <div className="mt-3 flex justify-end">
                    <Button type="button" variant="outline" size="sm" className="rounded-[3px]" onClick={() => onViewDetail(compra)}>
                      <Eye className="mr-2 h-4 w-4" />
                      Ver detalle
                    </Button>
                    <Button asChild variant="outline" size="sm" className="ml-2 rounded-[3px]">
                      <Link href={`/compras/${compra.id}`}>
                        <ExternalLink className="mr-2 h-4 w-4" />
                        Ficha
                      </Link>
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
