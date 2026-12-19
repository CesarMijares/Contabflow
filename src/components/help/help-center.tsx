'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HelpCircle, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/contexts/auth-context';
import { HELP_ARTICLES, HELP_CATEGORIES, HELP_EVENT, articleForPath, searchArticles, type HelpArticle, type HelpCategory } from '@/lib/help-articles';

/** Centro de ayuda (ítem 51, prototipo p51): buscador, categorías y lector de artículos. */

function Highlight({ text, query }: { text: string; query: string }) {
  const term = query.trim().split(/\s+/)[0];
  if (!term) return <>{text}</>;
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const i = norm(text).indexOf(norm(term));
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded bg-yellow-200 px-0.5">{text.slice(i, i + term.length)}</mark>
      {text.slice(i + term.length)}
    </>
  );
}

export function HelpBrowser({
  initialArticle,
  contextArticle,
  onNavigate,
  autoFocus,
}: {
  initialArticle?: string | null;
  contextArticle?: HelpArticle | null;
  onNavigate?: () => void;
  autoFocus?: boolean;
}) {
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const [categoria, setCategoria] = useState<HelpCategory | null>(null);
  const [abierto, setAbierto] = useState<string | null>(initialArticle ?? null);
  const [voto, setVoto] = useState<Record<string, boolean>>({});
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => setAbierto(initialArticle ?? null), [initialArticle]);
  useEffect(() => {
    if (autoFocus && !initialArticle) setTimeout(() => inputRef.current?.focus(), 250);
  }, [autoFocus, initialArticle]);

  const resultados = useMemo(() => searchArticles(query, categoria), [query, categoria]);
  const articulo = abierto ? HELP_ARTICLES.find((a) => a.id === abierto) ?? null : null;

  const votar = async (util: boolean) => {
    if (!articulo) return;
    setVoto((v) => ({ ...v, [articulo.id]: util }));
    if (!user) return;
    await fetch('/api/ayuda/feedback', {
      method: 'POST',
      headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ articleId: articulo.id, util }),
    }).catch(() => undefined);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-3 border-b p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setAbierto(null);
            }}
            placeholder="Busca: firma, nota de crédito, décimo, 103…"
            aria-label="Buscar en la ayuda"
            className="h-10 w-full rounded-lg border bg-background pl-9 pr-3 text-sm outline-none focus:border-[#1e61f0] focus:ring-2 focus:ring-blue-100"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[null, ...HELP_CATEGORIES].map((c) => (
            <button
              key={c ?? 'todos'}
              type="button"
              onClick={() => {
                setCategoria(c);
                setAbierto(null);
              }}
              className={`rounded-full border px-2.5 py-1 text-xs ${categoria === c ? 'border-slate-900 bg-slate-900 text-white' : 'bg-background text-slate-700 hover:bg-muted'}`}
            >
              {c ?? 'Todos'}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 space-y-2 overflow-auto p-4">
        {articulo ? (
          <div className="cf-in">
            <div className="flex items-center gap-2">
              <Button size="sm" variant="ghost" onClick={() => setAbierto(null)}>
                ← Volver
              </Button>
              <Badge variant="outline">{articulo.categoria}</Badge>
            </div>
            <h4 className="mt-2 text-base font-semibold">{articulo.titulo}</h4>
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700">
              {articulo.pasos.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ol>
            {articulo.consejo ? <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[13px] text-amber-900">💡 {articulo.consejo}</div> : null}
            <div className="mt-3 flex items-center gap-2 text-[13px] text-muted-foreground">
              ¿Te sirvió?
              <Button size="sm" variant={voto[articulo.id] === true ? 'default' : 'outline'} onClick={() => void votar(true)}>
                👍 Sí
              </Button>
              <Button size="sm" variant={voto[articulo.id] === false ? 'default' : 'outline'} onClick={() => void votar(false)}>
                👎 No
              </Button>
            </div>
            {voto[articulo.id] === false ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Gracias. Si te quedó una duda,{' '}
                <Link href="/soporte" className="font-semibold underline" onClick={onNavigate}>
                  escríbele a soporte
                </Link>
                .
              </p>
            ) : null}
            {articulo.ruta ? (
              <Button asChild className="mt-4 bg-[#1e61f0] hover:bg-[#1e61f0]/90">
                <Link href={articulo.ruta} onClick={onNavigate}>
                  Abrir {articulo.rutaNombre} →
                </Link>
              </Button>
            ) : null}
          </div>
        ) : (
          <>
            {contextArticle && !query && !categoria ? (
              <button
                type="button"
                onClick={() => setAbierto(contextArticle.id)}
                className="w-full rounded-xl border border-blue-200 bg-blue-50/60 p-3 text-left transition hover:border-blue-400"
              >
                <span className="text-[11px] font-bold uppercase tracking-wide text-blue-800">Ayuda de esta pantalla</span>
                <b className="block text-sm">{contextArticle.titulo}</b>
              </button>
            ) : null}
            {resultados.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setAbierto(a.id)}
                className="w-full rounded-xl border bg-background p-3 text-left transition hover:-translate-x-0.5 hover:border-blue-300"
              >
                <b className="block text-sm">
                  <Highlight text={a.titulo} query={query} />
                </b>
                <span className="text-xs text-muted-foreground">
                  {a.categoria} · {a.pasos.length} pasos
                </span>
              </button>
            ))}
            {!resultados.length ? <p className="py-6 text-center text-sm text-muted-foreground">Nada sobre «{query}». Prueba otra palabra o escribe a soporte.</p> : null}
          </>
        )}
      </div>

      <div className="flex items-center justify-between border-t p-3 text-[13px] text-muted-foreground">
        <span>¿No encuentras lo que buscas?</span>
        <Button asChild size="sm" variant="outline">
          <Link href="/soporte" onClick={onNavigate}>
            Escribir a soporte
          </Link>
        </Button>
      </div>
    </div>
  );
}

/** Botón «?» flotante y panel lateral. Se abre también con openHelp(articuloId). */
export function HelpCenter() {
  const pathname = usePathname() ?? '';
  const [open, setOpen] = useState(false);
  const [articulo, setArticulo] = useState<string | null>(null);
  const contexto = useMemo(() => articleForPath(pathname), [pathname]);

  const cerrar = useCallback(() => setOpen(false), []);
  useEffect(() => {
    const onOpen = (e: Event) => {
      setArticulo((e as CustomEvent<{ articleId?: string }>).detail?.articleId ?? null);
      setOpen(true);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener(HELP_EVENT, onOpen);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener(HELP_EVENT, onOpen);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
  useEffect(() => setOpen(false), [pathname]);

  if (pathname.startsWith('/ayuda')) return null;

  return (
    <>
      <button
        type="button"
        aria-label="Centro de ayuda"
        title="Centro de ayuda"
        onClick={() => {
          setArticulo(null);
          setOpen((o) => !o);
        }}
        className="fixed bottom-5 right-5 z-40 grid h-12 w-12 place-items-center rounded-full bg-[#1e61f0] text-white shadow-[0_10px_26px_rgba(30,97,240,.45)] transition hover:scale-105 print:hidden"
      >
        <HelpCircle className="h-6 w-6" />
      </button>
      {open ? <div className="fixed inset-0 z-40 bg-slate-900/10 sm:hidden" onClick={cerrar} /> : null}
      <aside
        aria-label="Centro de ayuda"
        aria-hidden={!open}
        className={`fixed right-0 top-0 z-50 flex h-full w-full max-w-[420px] flex-col bg-background shadow-[-20px_0_40px_rgba(15,23,42,.15)] transition-transform duration-300 ${open ? 'translate-x-0' : 'pointer-events-none translate-x-full'}`}
      >
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h3 className="text-base font-semibold">Centro de ayuda</h3>
          <Button size="sm" variant="ghost" aria-label="Cerrar ayuda" onClick={cerrar}>
            <X className="h-4 w-4" />
          </Button>
        </div>
        {open ? <HelpBrowser initialArticle={articulo} contextArticle={contexto} onNavigate={cerrar} autoFocus /> : null}
      </aside>
    </>
  );
}
