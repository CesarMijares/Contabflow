'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Activity, Loader2, Mail, MessageCircle, Paperclip, Send, Ticket } from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { openHelp, searchArticles } from '@/lib/help-articles';
import {
  SUPPORT_MODULES,
  SUPPORT_PRIORITIES,
  getSupportPriorityLabel,
  proposePriority,
  supportContact,
  whatsappLink,
  whatsappMessage,
  type ImpactAnswers,
  type SupportPriority,
} from '@/lib/support';
import { SUPPORT_HOURS_LABEL, addBusinessMinutes, formatBusinessMinutes, formatSupportTime } from '@/lib/support-hours';

/** Soporte del cliente (ítem 55, prototipo p55 aprobado): canales, horario, tickets y conversación. */

type Attachment = { pathname: string; name: string };
type SupportEvent = { id: string; action: string; message: string; actorName?: string; createdAt?: string | null; attachments?: Attachment[] };
type SupportTicket = {
  id: string;
  number?: string;
  subject?: string;
  moduleLabel: string;
  description: string;
  status: string;
  priority?: SupportPriority | string;
  priorityConfirmed?: boolean;
  lastReplyBy?: string;
  createdAt?: string | null;
  responseStartedAt?: string | null;
  slaResponseDueAt?: string | null;
  attachments?: Attachment[];
  events?: SupportEvent[];
};

const STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  open: { label: 'Recibido', cls: 'bg-amber-100 text-amber-800' },
  in_progress: { label: 'En revisión', cls: 'bg-blue-100 text-blue-800' },
  replied: { label: 'Te respondimos', cls: 'bg-blue-100 text-blue-800' },
  resolved: { label: 'Resuelto', cls: 'bg-green-100 text-green-800' },
  closed: { label: 'Cerrado', cls: 'bg-slate-100 text-slate-600' },
};
const PRIORITY_STYLE: Record<string, string> = {
  critical: 'bg-red-100 text-red-800',
  high: 'bg-amber-100 text-amber-800',
  normal: 'bg-blue-100 text-blue-800',
  low: 'bg-slate-100 text-slate-600',
};
const PRIORITY_HINT: Record<SupportPriority, string> = {
  critical: 'no puedo facturar ni entrar',
  high: 'un proceso importante no funciona',
  normal: 'hay una forma de seguir',
  low: 'consulta o sugerencia',
};

function statusOf(t: SupportTicket) {
  if (['open', 'in_progress'].includes(t.status) && t.lastReplyBy === 'support') return STATUS_STYLE.replied;
  return STATUS_STYLE[t.status] ?? STATUS_STYLE.open;
}

const fecha = (iso?: string | null) => (iso ? formatSupportTime(new Date(iso)) : '—');

function Chips<T extends string | boolean>({ value, options, onChange }: { value: T | null; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={String(o.v)}
          type="button"
          onClick={() => onChange(o.v)}
          className={`rounded-full border px-3 py-1 text-xs ${value === o.v ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white hover:bg-slate-50'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export default function SoportePage() {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();
  const companyId = userProfile?.activeCompanyId || '';
  const contacto = supportContact();
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [empresa, setEmpresa] = useState<{ name?: string; ruc?: string }>({});
  const [isLoading, setIsLoading] = useState(true);
  const [vista, setVista] = useState<'lista' | 'nuevo'>('lista');
  const [sel, setSel] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [respuesta, setRespuesta] = useState('');
  const [adjRespuesta, setAdjRespuesta] = useState<Attachment[]>([]);
  const [form, setForm] = useState({ firstName: '', lastName: '', moduleKey: '', subject: '', description: '' });
  const [adjuntos, setAdjuntos] = useState<Attachment[]>([]);
  const [impacto, setImpacto] = useState<{ bloqueo: ImpactAnswers['bloqueo'] | null; plazo: boolean | null; todos: boolean | null }>({ bloqueo: null, plazo: null, todos: null });

  const auth = useCallback(async () => ({ Authorization: `Bearer ${await user!.getIdToken()}` }), [user]);

  const cargar = useCallback(async () => {
    if (!user || !companyId) {
      setTickets([]);
      setIsLoading(false);
      return;
    }
    try {
      setIsLoading(true);
      const [res, shell] = await Promise.all([
        fetch(`/api/support/tickets?companyId=${encodeURIComponent(companyId)}`, { headers: await auth() }),
        fetch(`/api/app-shell?companyId=${encodeURIComponent(companyId)}`, { headers: await auth() }),
      ]);
      const result = await res.json().catch(() => null);
      if (!res.ok) throw new Error(result?.error || 'No se pudieron cargar los tickets.');
      setTickets((result?.tickets ?? []) as SupportTicket[]);
      const s = await shell.json().catch(() => null);
      if (shell.ok) setEmpresa({ name: s?.company?.name, ruc: s?.company?.ruc });
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Soporte', description: error.message });
    } finally {
      setIsLoading(false);
    }
  }, [companyId, toast, user, auth]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const respuestaCompleta = impacto.bloqueo !== null && impacto.plazo !== null && impacto.todos !== null;
  const propuesta = respuestaCompleta ? proposePriority({ bloqueo: impacto.bloqueo!, plazo: impacto.plazo!, todos: impacto.todos! }) : null;
  const vencePropuesta = propuesta ? addBusinessMinutes(new Date(), SUPPORT_PRIORITIES[propuesta].responseMinutes) : null;
  const sugerencias = useMemo(() => (form.subject.trim().length >= 4 ? searchArticles(form.subject).slice(0, 3) : []), [form.subject]);
  const moduloLabel = SUPPORT_MODULES.find((m) => m.key === form.moduleKey)?.label;
  const linkWhatsapp = whatsappLink(contacto.whatsapp, whatsappMessage({ empresa: empresa.name, ruc: empresa.ruc, modulo: moduloLabel }));
  const elegido = tickets.find((t) => t.id === sel) ?? tickets[0] ?? null;

  const subir = async (file: File, destino: 'nuevo' | 'respuesta') => {
    setSubiendo(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('companyId', companyId);
      fd.append('scope', 'support-attachment');
      const res = await fetch('/api/blob/upload', { method: 'POST', headers: await auth(), body: fd });
      const r = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(r.error || 'No se pudo subir el archivo.');
      const adj = { pathname: String(r.pathname), name: file.name };
      if (destino === 'nuevo') setAdjuntos((a) => [...a, adj].slice(0, 5));
      else setAdjRespuesta((a) => [...a, adj].slice(0, 5));
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Adjunto', description: error.message });
    } finally {
      setSubiendo(false);
    }
  };

  const abrirAdjunto = async (a: Attachment) => {
    try {
      const res = await fetch(`/api/blob/file?companyId=${encodeURIComponent(companyId)}&pathname=${encodeURIComponent(a.pathname)}`, { headers: await auth() });
      if (!res.ok) throw new Error('No se pudo abrir el archivo.');
      window.open(URL.createObjectURL(await res.blob()), '_blank', 'noopener');
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Adjunto', description: error.message });
    }
  };

  const crear = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || !companyId || !respuestaCompleta) return;
    setEnviando(true);
    try {
      const res = await fetch('/api/support/tickets', {
        method: 'POST',
        headers: { ...(await auth()), 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, companyId, impact: impacto, attachments: adjuntos }),
      });
      const r = await res.json().catch(() => null);
      if (!res.ok) throw new Error(r?.error || 'No se pudo crear el ticket.');
      toast({ title: `Ticket ${r.number} enviado`, description: r.aviso });
      setForm({ firstName: form.firstName, lastName: form.lastName, moduleKey: '', subject: '', description: '' });
      setAdjuntos([]);
      setImpacto({ bloqueo: null, plazo: null, todos: null });
      setVista('lista');
      setSel(r.ticketId);
      await cargar();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se envió el ticket', description: error.message });
    } finally {
      setEnviando(false);
    }
  };

  const accion = async (action: 'reply' | 'resolve' | 'reopen' | 'rate', rating?: number) => {
    if (!elegido) return;
    setEnviando(true);
    try {
      const res = await fetch('/api/support/tickets', {
        method: 'PATCH',
        headers: { ...(await auth()), 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticketId: elegido.id, action, message: respuesta, attachments: adjRespuesta, rating }),
      });
      const r = await res.json().catch(() => null);
      if (!res.ok) throw new Error(r?.error || 'No se pudo enviar.');
      setRespuesta('');
      setAdjRespuesta([]);
      toast({ title: action === 'resolve' ? 'Marcado como resuelto' : action === 'rate' ? 'Gracias por tu calificación' : r?.reabierto ? 'Ticket reabierto' : 'Respuesta enviada' });
      await cargar();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Soporte', description: error.message });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex shrink-0 items-center justify-between border-b bg-card px-6 py-4">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div>
            <h1 className="font-headline text-2xl font-semibold">Soporte</h1>
            <p className="text-sm text-muted-foreground">{SUPPORT_HOURS_LABEL}.</p>
          </div>
        </div>
      </header>

      <main className="flex-1 space-y-6 overflow-y-auto p-6">
        <div className="mx-auto grid max-w-6xl gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border bg-card p-4">
            <p className="flex items-center gap-2 font-semibold"><Ticket className="h-4 w-4" /> Ticket</p>
            <p className="mb-3 mt-1 text-xs text-muted-foreground">Lo mejor para errores: queda registrado con su plazo de respuesta.</p>
            <Button size="sm" onClick={() => setVista('nuevo')}>Crear ticket</Button>
          </div>
          <div className="rounded-xl border bg-card p-4">
            <p className="flex items-center gap-2 font-semibold"><MessageCircle className="h-4 w-4" /> WhatsApp</p>
            <p className="mb-3 mt-1 text-xs text-muted-foreground">Para dudas rápidas. Se abre con tu empresa ya escrita.</p>
            {linkWhatsapp ? (
              <Button size="sm" asChild className="bg-green-600 hover:bg-green-700">
                <a href={linkWhatsapp} target="_blank" rel="noopener noreferrer">Escribir por WhatsApp</a>
              </Button>
            ) : (
              <p className="text-xs text-muted-foreground">Pronto disponible.</p>
            )}
          </div>
          <div className="rounded-xl border bg-card p-4">
            <p className="flex items-center gap-2 font-semibold"><Mail className="h-4 w-4" /> Correo</p>
            <p className="mb-3 mt-1 break-all text-xs text-muted-foreground">{contacto.email} · si no puedes entrar a la app.</p>
            <Button size="sm" variant="outline" onClick={() => void navigator.clipboard?.writeText(contacto.email).then(() => toast({ title: 'Correo copiado' }))}>Copiar correo</Button>
          </div>
          <div className="rounded-xl border bg-card p-4">
            <p className="flex items-center gap-2 font-semibold"><Activity className="h-4 w-4" /> Estado del servicio</p>
            <p className="mb-3 mt-1 text-xs text-muted-foreground">Revisa aquí antes de reportar una caída.</p>
            <Button size="sm" variant="outline" asChild>
              <a href="https://contabflow.betteruptime.com" target="_blank" rel="noopener noreferrer">Ver estado</a>
            </Button>
          </div>
        </div>

        {vista === 'nuevo' ? (
          <form onSubmit={crear} className="mx-auto grid max-w-6xl gap-6 rounded-2xl border bg-card p-5 lg:grid-cols-[1.1fr_1fr]">
            <div className="space-y-3">
              <h2 className="font-semibold">Nuevo ticket</h2>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs font-semibold text-slate-600">Nombre<Input value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} className="mt-1" /></label>
                <label className="text-xs font-semibold text-slate-600">Apellido<Input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} className="mt-1" /></label>
              </div>
              <label className="block text-xs font-semibold text-slate-600">
                ¿Dónde ocurre?
                <select value={form.moduleKey} onChange={(e) => setForm({ ...form, moduleKey: e.target.value })} className="mt-1 w-full rounded-md border px-3 py-2 text-sm font-normal">
                  <option value="">Elige el módulo…</option>
                  {SUPPORT_MODULES.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
                </select>
              </label>
              <label className="block text-xs font-semibold text-slate-600">Asunto<Input value={form.subject} maxLength={140} onChange={(e) => setForm({ ...form, subject: e.target.value })} className="mt-1" /></label>
              <label className="block text-xs font-semibold text-slate-600">¿Qué pasó y qué esperabas?<Textarea rows={4} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="mt-1" /></label>
              <div>
                <p className="text-xs font-semibold text-slate-600">Captura o archivo (opcional, hasta 5)</p>
                <label className="mt-1 flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed p-3 text-xs text-muted-foreground hover:bg-slate-50">
                  {subiendo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />} Imagen o PDF · máx. 5 MB
                  <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" className="hidden" onChange={(e) => e.target.files?.[0] && void subir(e.target.files[0], 'nuevo')} />
                </label>
                {adjuntos.map((a) => <p key={a.pathname} className="mt-1 font-mono text-xs text-muted-foreground">📎 {a.name}</p>)}
              </div>
              <h3 className="pt-2 text-sm font-semibold">Tres preguntas para ordenar tu caso</h3>
              <div className="rounded-lg border p-3 text-sm">
                1. ¿Puedes seguir trabajando?
                <Chips value={impacto.bloqueo} onChange={(v) => setImpacto({ ...impacto, bloqueo: v })} options={[{ v: 'normal', label: 'Sí, normal' }, { v: 'alternativa', label: 'Con una alternativa' }, { v: 'bloqueado', label: 'No, estoy bloqueado' }]} />
              </div>
              <div className="rounded-lg border p-3 text-sm">
                2. ¿Afecta a una declaración o factura con plazo hoy o mañana?
                <Chips value={impacto.plazo} onChange={(v) => setImpacto({ ...impacto, plazo: v })} options={[{ v: true, label: 'Sí' }, { v: false, label: 'No' }]} />
              </div>
              <div className="rounded-lg border p-3 text-sm">
                3. ¿Afecta a todos los usuarios de la empresa?
                <Chips value={impacto.todos} onChange={(v) => setImpacto({ ...impacto, todos: v })} options={[{ v: true, label: 'Sí' }, { v: false, label: 'Solo a mí' }]} />
              </div>
              {propuesta && vencePropuesta && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  Prioridad propuesta: <b>{getSupportPriorityLabel(propuesta)}</b> · primera respuesta antes de <b>{formatSupportTime(vencePropuesta)}</b>. Soporte puede ajustarla al revisar tu caso.
                </div>
              )}
              <div className="flex gap-2">
                <Button type="submit" disabled={enviando || subiendo || !respuestaCompleta}>
                  {enviando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />} Enviar ticket
                </Button>
                <Button type="button" variant="outline" onClick={() => setVista('lista')}>Cancelar</Button>
              </div>
            </div>
            <div className="space-y-3">
              <h2 className="font-semibold">Antes de enviar</h2>
              {sugerencias.length ? (
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
                  Artículos de ayuda que podrían resolverlo:
                  <ul className="mt-1 list-disc pl-5">
                    {sugerencias.map((a) => (
                      <li key={a.id}>
                        <button type="button" className="font-semibold underline" onClick={() => openHelp(a.id)}>{a.titulo}</button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Escribe el asunto y te sugerimos artículos de ayuda.</p>
              )}
              <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900">
                Se adjunta solo: tu empresa, el módulo y tu correo. No se envían montos ni claves.
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                Por seguridad, nunca te pediremos tu contraseña ni la clave de tu firma electrónica.
              </div>
            </div>
          </form>
        ) : (
          <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-[1.1fr_1fr]">
            <section className="rounded-2xl border bg-card p-5">
              <h2 className="mb-3 font-semibold">Tus tickets</h2>
              {isLoading ? (
                <Skeleton className="h-24 w-full" />
              ) : tickets.length === 0 ? (
                <p className="text-sm text-muted-foreground">Todavía no tienes tickets. Si algo falla, crea uno y te respondemos en el plazo de su prioridad.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-[11px] uppercase text-muted-foreground">
                    <tr><th className="p-2">N.º</th><th className="p-2">Asunto</th><th className="p-2">Estado</th><th className="p-2">Respuesta</th></tr>
                  </thead>
                  <tbody>
                    {tickets.map((t) => (
                      <tr key={t.id} onClick={() => setSel(t.id)} className={`cursor-pointer border-b border-slate-100 hover:bg-slate-50 ${elegido?.id === t.id ? 'bg-blue-50' : ''}`}>
                        <td className="p-2 font-mono text-xs text-muted-foreground">{t.number || t.id.slice(0, 6)}</td>
                        <td className="p-2">{t.subject || t.moduleLabel}</td>
                        <td className="p-2"><span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${statusOf(t).cls}`}>{statusOf(t).label}</span></td>
                        <td className="p-2 text-xs">
                          {t.responseStartedAt
                            ? `${fecha(t.responseStartedAt)} · ${new Date(t.responseStartedAt) <= new Date(t.slaResponseDueAt || 0) ? 'en plazo' : 'fuera de plazo'}`
                            : `antes de ${fecha(t.slaResponseDueAt)}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {elegido && (
                <div className="mt-5">
                  <h3 className="text-sm font-semibold">
                    {elegido.number || 'Ticket'} · {elegido.subject || elegido.moduleLabel}{' '}
                    <span className={`ml-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${PRIORITY_STYLE[String(elegido.priority)] ?? ''}`}>
                      {getSupportPriorityLabel(elegido.priority)}{elegido.priorityConfirmed ? '' : ' (propuesta)'}
                    </span>
                  </h3>
                  <ol className="ml-1.5 mt-3 border-l-2 border-slate-200 pl-4">
                    {(elegido.events ?? []).map((e) => (
                      <li key={e.id} className="relative py-1.5 text-sm">
                        <span className={`absolute -left-[21px] top-3 h-2.5 w-2.5 rounded-full ${e.action === 'support_reply' ? 'bg-blue-600' : 'bg-slate-400'}`} />
                        <b>{e.action === 'support_reply' ? `Soporte${e.actorName ? ` (${e.actorName})` : ''}` : e.action === 'priority_changed' ? 'Soporte' : 'Tú'}</b>
                        <span className="ml-2 text-xs text-muted-foreground">{fecha(e.createdAt)}</span>
                        <p className="whitespace-pre-wrap">{e.message}</p>
                        {(e.attachments ?? []).map((a) => (
                          <button key={a.pathname} type="button" onClick={() => void abrirAdjunto(a)} className="mr-2 font-mono text-xs text-blue-700 underline">📎 {a.name}</button>
                        ))}
                      </li>
                    ))}
                  </ol>
                  {!['closed'].includes(elegido.status) && (
                    <div className="mt-3 space-y-2">
                      <Textarea rows={2} value={respuesta} onChange={(e) => setRespuesta(e.target.value)} placeholder="Responder…" />
                      {adjRespuesta.map((a) => <p key={a.pathname} className="font-mono text-xs text-muted-foreground">📎 {a.name}</p>)}
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" onClick={() => void accion('reply')} disabled={enviando || respuesta.trim().length < 2}>Enviar</Button>
                        <label className="inline-flex cursor-pointer items-center rounded-md border px-3 text-sm hover:bg-slate-50">
                          <Paperclip className="mr-1 h-4 w-4" /> Adjuntar captura
                          <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" className="hidden" onChange={(e) => e.target.files?.[0] && void subir(e.target.files[0], 'respuesta')} />
                        </label>
                        {elegido.status !== 'resolved' && <Button size="sm" variant="outline" onClick={() => void accion('resolve')} disabled={enviando}>Está resuelto</Button>}
                        {elegido.status === 'resolved' && (
                          <>
                            <span className="inline-flex items-center gap-1 text-sm">
                              ¿Cómo te atendimos?
                              {[1, 2, 3, 4, 5].map((n) => (
                                <button key={n} type="button" aria-label={`${n} de 5`} className="text-lg leading-none text-amber-500 hover:scale-110" disabled={enviando} onClick={() => void accion('rate', n)}>★</button>
                              ))}
                            </span>
                            <Button size="sm" variant="outline" onClick={() => void accion('reopen')} disabled={enviando}>El problema volvió: reabrir</Button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            <section className="rounded-2xl border bg-card p-5">
              <h2 className="font-semibold">Horario y tiempos de respuesta</h2>
              <p className="mb-3 mt-1 text-sm text-muted-foreground">{SUPPORT_HOURS_LABEL}. Los plazos corren solo dentro de ese horario.</p>
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-[11px] uppercase text-muted-foreground">
                  <tr><th className="p-2">Prioridad</th><th className="p-2">Primera respuesta</th><th className="p-2">Solución objetivo</th></tr>
                </thead>
                <tbody>
                  {(['critical', 'high', 'normal', 'low'] as SupportPriority[]).map((p) => (
                    <tr key={p} className="border-b border-slate-100">
                      <td className="p-2">
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${PRIORITY_STYLE[p]}`}>{SUPPORT_PRIORITIES[p].label}</span>
                        <p className="font-mono text-[11px] text-muted-foreground">{PRIORITY_HINT[p]}</p>
                      </td>
                      <td className="p-2">{formatBusinessMinutes(SUPPORT_PRIORITIES[p].responseMinutes)}</td>
                      <td className="p-2">{formatBusinessMinutes(SUPPORT_PRIORITIES[p].resolutionMinutes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
                Ejemplo: un ticket «Alta» creado un viernes a las 17:00 vence el lunes a las 12:00 (media hora hábil del viernes y 3,5 horas del lunes).
              </p>
              <p className="mt-3 text-xs text-muted-foreground">
                ¿Problemas para entrar? Escríbenos a {contacto.email}. Más canales en <Link href="/contacto" className="underline">Contacto</Link>.
              </p>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
