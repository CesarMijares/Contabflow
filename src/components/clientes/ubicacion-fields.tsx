'use client';

import Link from 'next/link';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useUbicaciones } from '@/hooks/use-ubicaciones';
import type { Ubicacion } from '@/lib/ubicaciones';

const NINGUNA = 'ninguna';
const VACIA: Ubicacion = { asociacionId: '', pasilloId: '', bloque: null, local: '', referencia: '' };

/** Dónde está el cliente: asociación, pasillo y bloque de la lista; local y referencia a mano. */
export function UbicacionFields({ value, onChange }: { value: Ubicacion | null; onChange: (u: Ubicacion | null) => void }) {
  const { asociaciones, error } = useUbicaciones();
  const u = value ?? VACIA;
  const asociacion = asociaciones?.find((a) => a.id === u.asociacionId);
  const pasillo = asociacion?.pasillos.find((p) => p.id === u.pasilloId);
  const cambiar = (x: Partial<Ubicacion>) => onChange({ ...u, ...x });

  return (
    <fieldset className="space-y-4 rounded-lg border p-4 md:col-span-2">
      <legend className="px-1 text-sm font-medium">Ubicación en el mercado (opcional)</legend>
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : asociaciones && !asociaciones.length ? (
        <p className="text-sm text-muted-foreground">
          Aún no tienes asociaciones.{' '}
          <Link href="/clientes/ubicaciones" className="text-blue-700 underline">
            Crear ubicaciones
          </Link>
        </p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="ub-asociacion">Asociación</Label>
              <Select
                disabled={!asociaciones}
                value={u.asociacionId || NINGUNA}
                onValueChange={(id) => onChange(id === NINGUNA ? null : { ...u, asociacionId: id, pasilloId: '', bloque: null })}
              >
                <SelectTrigger id="ub-asociacion">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NINGUNA}>Fuera del mercado</SelectItem>
                  {(asociaciones ?? []).map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="ub-pasillo">Pasillo</Label>
              <Select key={u.asociacionId} disabled={!asociacion} value={u.pasilloId || undefined} onValueChange={(id) => cambiar({ pasilloId: id, bloque: null })}>
                <SelectTrigger id="ub-pasillo">
                  <SelectValue placeholder="Elige un pasillo" />
                </SelectTrigger>
                <SelectContent>
                  {(asociacion?.pasillos ?? []).map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="ub-bloque">Bloque</Label>
              <Select disabled={!pasillo?.bloques} value={u.bloque ? String(u.bloque) : NINGUNA} onValueChange={(b) => cambiar({ bloque: b === NINGUNA ? null : Number(b) })}>
                <SelectTrigger id="ub-bloque">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NINGUNA}>Sin bloque</SelectItem>
                  {Array.from({ length: pasillo?.bloques ?? 0 }, (_, i) => (
                    <SelectItem key={i} value={String(i + 1)}>
                      Bloque {i + 1}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {asociacion ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="ub-local">Local</Label>
                <Input id="ub-local" maxLength={30} placeholder="213" value={u.local} onChange={(e) => cambiar({ local: e.target.value })} />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="ub-referencia">Referencia</Label>
                <Input id="ub-referencia" maxLength={120} placeholder="Esquina, junto a la entrada" value={u.referencia} onChange={(e) => cambiar({ referencia: e.target.value })} />
              </div>
            </div>
          ) : null}
        </>
      )}
    </fieldset>
  );
}
