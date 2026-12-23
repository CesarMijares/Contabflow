'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { useUbicaciones } from '@/hooks/use-ubicaciones';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MAX_BLOQUES, plantillaMayoristaTextil, type Asociacion } from '@/lib/ubicaciones';
import { cn } from '@/lib/utils';

/** Asociaciones, pasillos y bloques, en el orden en que se recorren (O-30). */

const nuevoId = () => Math.random().toString(36).slice(2, 12);
const mover = <T,>(lista: T[], i: number, d: number) => {
  const out = [...lista];
  [out[i], out[i + d]] = [out[i + d], out[i]];
  return out;
};
const contar = (n: number, uno: string) => `${n} ${n === 1 ? uno : `${uno}s`}`;

function BloquesSelect({ value, onChange, label, className }: { value: number | null; onChange: (n: number) => void; label: string; className?: string }) {
  return (
    <Select value={value === null ? '' : String(value)} onValueChange={(v) => onChange(Number(v))}>
      <SelectTrigger aria-label={label} className={className}>
        <SelectValue placeholder="Varios" />
      </SelectTrigger>
      <SelectContent>
        {Array.from({ length: MAX_BLOQUES + 1 }, (_, n) => (
          <SelectItem key={n} value={String(n)}>
            {n || '—'}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export default function UbicacionesPage() {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId ?? '';
  const { toast } = useToast();
  const { asociaciones, version, error, cargar } = useUbicaciones();
  const [lista, setLista] = useState<Asociacion[]>([]);
  const [elegida, setElegida] = useState('');
  const [cambios, setCambios] = useState(false);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!asociaciones) return;
    setLista(asociaciones);
    setElegida((id) => (asociaciones.some((a) => a.id === id) ? id : (asociaciones[0]?.id ?? '')));
    setCambios(false);
  }, [asociaciones]);

  useEffect(() => {
    if (!cambios) return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [cambios]);

  const editar = (l: Asociacion[]) => {
    setLista(l);
    setCambios(true);
  };
  const actual = lista.find((a) => a.id === elegida);
  const editarActual = (x: Partial<Asociacion>) => editar(lista.map((a) => (a.id === elegida ? { ...a, ...x } : a)));
  const agregarAsociacion = () => {
    const id = nuevoId();
    editar([...lista, { id, nombre: '', pasillos: [] }]);
    setElegida(id);
  };
  const quitarAsociacion = () => {
    const resto = lista.filter((a) => a.id !== elegida);
    editar(resto);
    setElegida(resto[0]?.id ?? '');
  };

  const guardar = async () => {
    if (!user) return;
    setGuardando(true);
    try {
      const res = await fetch('/api/ubicaciones', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ companyId, version, asociaciones: lista }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      toast({ title: 'Ubicaciones guardadas' });
      await cargar();
    } catch (e: any) {
      toast({ variant: 'destructive', title: 'No se guardó', description: e?.message || 'Inténtalo de nuevo.' });
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex min-h-16 shrink-0 flex-wrap items-center gap-3 border-b bg-card px-4 py-2 sm:px-6">
        <SidebarTrigger className="md:hidden" />
        <Button variant="ghost" size="icon" asChild>
          <Link href="/clientes" aria-label="Volver a clientes">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="font-headline text-xl font-semibold sm:text-2xl">Ubicaciones</h1>
          <p className="text-sm text-muted-foreground">Asociaciones y pasillos, en el orden en que los recorres</p>
        </div>
        <Button onClick={() => void guardar()} disabled={!cambios || guardando}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </Button>
      </header>

      <main className="min-w-0 flex-1 overflow-y-auto p-3 sm:p-6">
        <div className="mx-auto max-w-5xl">
          {error ? (
            <div className="flex flex-col items-center gap-3 py-12 text-center">
              <p>{error}</p>
              <Button variant="outline" onClick={() => void cargar()}>
                Reintentar
              </Button>
            </div>
          ) : !asociaciones ? (
            <Skeleton className="h-80 w-full" />
          ) : !lista.length ? (
            <Card>
              <CardContent className="flex flex-col items-center gap-4 p-8 text-center">
                <p className="font-medium">Aún no tienes ubicaciones</p>
                <p className="max-w-md text-sm text-muted-foreground">Sirven para saber dónde está cada cliente y cobrar siguiendo el recorrido.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button
                    onClick={() => {
                      const p = plantillaMayoristaTextil();
                      editar(p);
                      setElegida(p[0].id);
                    }}
                  >
                    Cargar Mayorista Textil de Ambato
                  </Button>
                  <Button variant="outline" onClick={agregarAsociacion}>
                    Empezar en blanco
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="grid items-start gap-5 md:grid-cols-[320px_minmax(0,1fr)]">
              <Card>
                <CardContent className="space-y-1 p-3">
                  {lista.map((a, i) => (
                    <div key={a.id} className={cn('flex items-center rounded-md', a.id === elegida && 'bg-blue-50')}>
                      <button type="button" aria-pressed={a.id === elegida} onClick={() => setElegida(a.id)} className="min-h-11 min-w-0 flex-1 px-3 py-1.5 text-left">
                        <span className="block truncate text-sm font-medium">{a.nombre || 'Sin nombre'}</span>
                        <span className="block text-xs text-muted-foreground">
                          {contar(a.pasillos.length, 'pasillo')}
                        </span>
                      </button>
                      <Button variant="ghost" size="icon" disabled={!i} aria-label={`Subir ${a.nombre}`} onClick={() => editar(mover(lista, i, -1))}>
                        <ArrowUp className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="icon" disabled={i === lista.length - 1} aria-label={`Bajar ${a.nombre}`} onClick={() => editar(mover(lista, i, 1))}>
                        <ArrowDown className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                  <Button variant="outline" className="mt-2 w-full" onClick={agregarAsociacion}>
                    <Plus className="mr-2 h-4 w-4" /> Agregar asociación
                  </Button>
                </CardContent>
              </Card>

              {actual ? (
                <Card>
                  <CardContent className="space-y-5 p-4 sm:p-6">
                    <div className="flex items-end gap-2">
                      <label className="min-w-0 flex-1 space-y-2 text-sm font-medium">
                        <span>Asociación</span>
                        <Input value={actual.nombre} maxLength={60} onChange={(e) => editarActual({ nombre: e.target.value })} />
                      </label>
                      <Button variant="ghost" size="icon" aria-label={`Quitar ${actual.nombre}`} onClick={quitarAsociacion}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-medium">Pasillos</p>
                        {actual.pasillos.length > 1 ? (
                          <div className="flex items-center gap-2 text-sm text-muted-foreground">
                            Bloques en todos
                            <BloquesSelect
                              label="Bloques en todos los pasillos"
                              className="w-24"
                              value={actual.pasillos.every((p) => p.bloques === actual.pasillos[0].bloques) ? actual.pasillos[0].bloques : null}
                              onChange={(n) => editarActual({ pasillos: actual.pasillos.map((p) => ({ ...p, bloques: n })) })}
                            />
                          </div>
                        ) : null}
                      </div>
                      {actual.pasillos.map((p, i) => (
                        <div key={p.id} className="flex items-center gap-1">
                          <span className="w-6 text-sm tabular-nums text-muted-foreground">{i + 1}</span>
                          <Input
                            aria-label={`Pasillo ${i + 1}`}
                            value={p.nombre}
                            maxLength={60}
                            autoFocus={!p.nombre}
                            onChange={(e) => editarActual({ pasillos: actual.pasillos.map((x) => (x.id === p.id ? { ...x, nombre: e.target.value } : x)) })}
                          />
                          <BloquesSelect
                            label={`Bloques de ${p.nombre}`}
                            className="w-16 shrink-0"
                            value={p.bloques}
                            onChange={(n) => editarActual({ pasillos: actual.pasillos.map((x) => (x.id === p.id ? { ...x, bloques: n } : x)) })}
                          />
                          <Button variant="ghost" size="icon" disabled={!i} aria-label={`Subir ${p.nombre}`} onClick={() => editarActual({ pasillos: mover(actual.pasillos, i, -1) })}>
                            <ArrowUp className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={i === actual.pasillos.length - 1}
                            aria-label={`Bajar ${p.nombre}`}
                            onClick={() => editarActual({ pasillos: mover(actual.pasillos, i, 1) })}
                          >
                            <ArrowDown className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="icon" aria-label={`Quitar ${p.nombre}`} onClick={() => editarActual({ pasillos: actual.pasillos.filter((x) => x.id !== p.id) })}>
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      ))}
                      <Button variant="outline" onClick={() => editarActual({ pasillos: [...actual.pasillos, { id: nuevoId(), nombre: '', bloques: actual.pasillos.at(-1)?.bloques ?? 0 }] })}>
                        <Plus className="mr-2 h-4 w-4" /> Agregar pasillo
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ) : null}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
