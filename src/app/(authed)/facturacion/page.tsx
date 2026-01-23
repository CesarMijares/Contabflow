'use client';

import { useState } from 'react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import {
  Plus,
  Search,
  ChevronDown,
  Printer,
  Download,
  Send,
  MoreVertical,
  Trash2,
  FilePenLine,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardFooter
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

const facturas = [
  {
    id: 'F-001-001-000000123',
    cliente: 'Tech Solutions Inc.',
    fechaEmision: '2026-01-15',
    total: 1500.0,
    estado: 'Autorizado',
    estadoSRI: 'Autorizado',
  },
  {
    id: 'F-001-001-000000122',
    cliente: 'Innovate Corp.',
    fechaEmision: '2026-01-10',
    total: 850.5,
    estado: 'Pagado',
    estadoSRI: 'Autorizado',
  },
  {
    id: 'F-001-001-000000121',
    cliente: 'Global Services Ltd.',
    fechaEmision: '2026-01-05',
    total: 2300.0,
    estado: 'Pendiente de Pago',
    estadoSRI: 'Anulado',
  },
];

const formatCurrency = (value: number) => {
    return `$${value.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })}`;
};

export default function FacturacionPage() {
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [productos, setProductos] = useState([
    { id: 1, codigo: 'PROD-001', descripcion: 'Desarrollo de Software', cantidad: 10, precioUnitario: 120.00, descuento: 0, precioTotal: 1200.00 },
    { id: 2, codigo: 'SERV-002', descripcion: 'Soporte Técnico', cantidad: 5, precioUnitario: 50.00, descuento: 0, precioTotal: 250.00 },
  ]);

  const subtotal12 = productos.reduce((acc, p) => acc + p.precioTotal, 0);
  const subtotal0 = 0.00;
  const subtotalNoIva = 0.00;
  const totalDescuento = productos.reduce((acc, p) => acc + p.descuento, 0);
  const valorIva = subtotal12 * 0.12;
  const valorTotal = subtotal12 + subtotal0 + subtotalNoIva + valorIva - totalDescuento;

  return (
    <>
      <div className="flex h-full flex-col bg-background">
        <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
          <div className="flex items-center gap-4">
            <SidebarTrigger className="md:hidden" />
            <div className="flex flex-col">
              <h1 className="font-headline text-2xl font-semibold text-foreground">
                Facturación Electrónica
              </h1>
              <p className="text-sm text-muted-foreground">
                Emite y gestiona tus comprobantes de venta.
              </p>
            </div>
          </div>
          <Button onClick={() => setIsCreateModalOpen(true)} className="bg-[#1e61f0] hover:bg-[#1e61f0]/90 rounded-[3px]">
            <Plus className="mr-2 h-4 w-4" />
            Nueva Factura
          </Button>
        </header>

        <main className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-7xl space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Listado de Facturas</CardTitle>
                <div className="mt-4 flex flex-col items-center gap-4 md:flex-row">
                  <div className="relative w-full flex-grow">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                    <Input
                      placeholder="Buscar por número, cliente o RUC..."
                      className="w-full pl-10"
                    />
                  </div>
                  <div className="relative w-full md:max-w-xs">
                    <Button
                      variant="outline"
                      className="w-full justify-between text-muted-foreground"
                    >
                      Filtrar por estado
                      <ChevronDown className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Número</TableHead>
                        <TableHead>Cliente</TableHead>
                        <TableHead>Fecha Emisión</TableHead>
                        <TableHead>Total</TableHead>
                        <TableHead>Estado Pago</TableHead>
                        <TableHead>Estado SRI</TableHead>
                        <TableHead className="text-right">Acciones</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {facturas.map((factura) => (
                        <TableRow key={factura.id}>
                          <TableCell className="font-mono text-xs">{factura.id}</TableCell>
                          <TableCell className="font-medium">{factura.cliente}</TableCell>
                          <TableCell>{factura.fechaEmision}</TableCell>
                          <TableCell className="font-semibold">{formatCurrency(factura.total)}</TableCell>
                          <TableCell>
                            <Badge variant={
                                factura.estado === 'Pagado' ? 'default' :
                                factura.estado === 'Pendiente de Pago' ? 'secondary' : 'outline'
                            } className={
                                factura.estado === 'Pagado' ? 'bg-green-100 text-green-800' :
                                factura.estado === 'Pendiente de Pago' ? 'bg-yellow-100 text-yellow-800' : ''
                            }>
                              {factura.estado}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge variant={factura.estadoSRI === 'Autorizado' ? 'default' : 'destructive'}>
                              {factura.estadoSRI}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                             <Button variant="ghost" size="icon">
                                <MoreVertical className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </div>
        </main>
      </div>

      <Dialog open={isCreateModalOpen} onOpenChange={setIsCreateModalOpen}>
        <DialogContent className="max-w-6xl">
          <DialogHeader>
            <DialogTitle className="font-headline text-2xl">Crear Nueva Factura</DialogTitle>
            <DialogDescription>
              Completa los datos para emitir un nuevo comprobante electrónico.
            </DialogDescription>
          </DialogHeader>
          
          <div className="max-h-[80vh] overflow-y-auto p-1 pr-6">
            <div className="grid grid-cols-1 gap-8 md:grid-cols-5">
              {/* Columna Izquierda: Detalles y Totales */}
              <div className="md:col-span-3">
                <Card>
                    <CardHeader><CardTitle>Detalle de la Factura</CardTitle></CardHeader>
                    <CardContent>
                         <div className="overflow-x-auto rounded-md border">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Código</TableHead>
                                        <TableHead>Descripción</TableHead>
                                        <TableHead>Cant.</TableHead>
                                        <TableHead>P. Unit.</TableHead>
                                        <TableHead>Total</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {productos.map(p => (
                                         <TableRow key={p.id}>
                                            <TableCell className="font-mono text-xs">{p.codigo}</TableCell>
                                            <TableCell>{p.descripcion}</TableCell>
                                            <TableCell className="text-center">{p.cantidad}</TableCell>
                                            <TableCell className="text-right">{formatCurrency(p.precioUnitario)}</TableCell>
                                            <TableCell className="text-right font-medium">{formatCurrency(p.precioTotal)}</TableCell>
                                         </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                        <Button variant="link" className="mt-2 p-0"><Plus className="mr-2 h-4 w-4"/>Añadir línea</Button>
                    </CardContent>
                </Card>
                
                <Card className="mt-4">
                    <CardHeader><CardTitle>Información Adicional</CardTitle></CardHeader>
                    <CardContent className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <Label htmlFor="info-adicional-1-nombre">Campo Adicional 1</Label>
                            <Input id="info-adicional-1-nombre" placeholder="Nombre (Ej: Correo)" />
                            <Textarea id="info-adicional-1-valor" placeholder="Valor (Ej: info@cliente.com)" />
                        </div>
                         <div className="space-y-2">
                            <Label htmlFor="info-adicional-2-nombre">Campo Adicional 2</Label>
                            <Input id="info-adicional-2-nombre" placeholder="Nombre (Ej: Teléfono)" />
                            <Textarea id="info-adicional-2-valor" placeholder="Valor (Ej: 0991234567)" />
                        </div>
                    </CardContent>
                </Card>
              </div>

              {/* Columna Derecha: Emisor, Cliente, Totales */}
              <div className="space-y-4 md:col-span-2">
                <Card>
                    <CardHeader>
                        <CardTitle className="text-lg">Datos del Emisor</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm">
                        <p><strong>Razón Social:</strong> Mi Empresa Principal S.A.</p>
                        <p><strong>RUC:</strong> 0991234567001</p>
                        <p><strong>Dirección:</strong> Av. 9 de Octubre 100 y Malecón</p>
                        <p><strong>Obligado a llevar contabilidad:</strong> SÍ</p>
                        <Separator />
                        <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                            <div><Badge variant="secondary">Ambiente</Badge> <span className="font-semibold">Producción</span></div>
                            <div><Badge variant="secondary">Tipo Emisión</Badge> <span className="font-semibold">Normal</span></div>
                            <div className="col-span-2">
                                <p className="text-xs text-muted-foreground">Clave de Acceso</p>
                                <p className="font-mono text-xs break-all">1501202601099123456700120010010000001231234567816</p>
                            </div>
                        </div>
                    </CardContent>
                </Card>

                 <Card>
                    <CardHeader>
                        <CardTitle className="text-lg">Datos del Cliente</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="cliente-search">Buscar Cliente</Label>
                            <Select>
                                <SelectTrigger>
                                    <SelectValue placeholder="Seleccionar cliente existente..." />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="cli_1">Tech Solutions Inc. (0991234567001)</SelectItem>
                                    <SelectItem value="cli_2">Innovate Corp. (0998765432001)</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="cliente-ruc">Identificación (RUC/Cédula)</Label>
                            <Input id="cliente-ruc" placeholder="0991234567001" />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="cliente-nombre">Razón Social / Nombre</Label>
                            <Input id="cliente-nombre" placeholder="Tech Solutions Inc." />
                        </div>
                         <div className="space-y-2">
                            <Label htmlFor="cliente-direccion">Dirección</Label>
                            <Input id="cliente-direccion" placeholder="Av. 9 de Octubre 100 y Malecón" />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="cliente-email">Correo Electrónico</Label>
                            <Input id="cliente-email" type="email" placeholder="contact@techsolutions.com" />
                        </div>
                    </CardContent>
                </Card>

                 <Card>
                    <CardHeader>
                        <CardTitle className="text-lg">Forma de Pago</CardTitle>
                    </CardHeader>
                    <CardContent>
                         <Select defaultValue="con-utilizacion">
                            <SelectTrigger>
                                <SelectValue placeholder="Seleccionar forma de pago"/>
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="sin-utilizacion">SIN UTILIZACION DEL SISTEMA FINANCIERO</SelectItem>
                                <SelectItem value="con-utilizacion">CON UTILIZACION DEL SISTEMA FINANCIERO</SelectItem>
                                <SelectItem value="otros">OTROS CON UTILIZACION DE TERCEROS</SelectItem>
                            </SelectContent>
                        </Select>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="text-lg">Totales</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2 text-sm">
                        <div className="flex justify-between"><span>Subtotal 12%</span><span className="font-medium">{formatCurrency(subtotal12)}</span></div>
                        <div className="flex justify-between"><span>Subtotal 0%</span><span className="font-medium">{formatCurrency(subtotal0)}</span></div>
                        <div className="flex justify-between"><span>Subtotal No Objeto de IVA</span><span className="font-medium">{formatCurrency(subtotalNoIva)}</span></div>
                        <div className="flex justify-between"><span>Total Descuento</span><span className="font-medium text-red-500">{formatCurrency(totalDescuento)}</span></div>
                        <Separator/>
                        <div className="flex justify-between"><span>Valor IVA 12%</span><span className="font-medium">{formatCurrency(valorIva)}</span></div>
                        <div className="flex justify-between font-bold text-base"><span>VALOR TOTAL</span><span className="text-primary">{formatCurrency(valorTotal)}</span></div>
                    </CardContent>
                </Card>

              </div>
            </div>
          </div>

          <DialogFooter className="border-t pt-4">
            <Button variant="outline" onClick={() => setIsCreateModalOpen(false)}>Cancelar</Button>
            <Button className="bg-[#1e61f0] hover:bg-[#1e61f0]/90">
                <Send className="mr-2 h-4 w-4" /> Guardar y Enviar al SRI
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}