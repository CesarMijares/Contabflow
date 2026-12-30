'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import type { User } from 'firebase/auth';
import {
  cargarBootstrap,
  cargarEmpresas,
  empresaGuardada,
  entrarCorreo,
  entrarGoogle,
  enviadorCola,
  guardarEmpresa,
  observarSesion,
  registrarSesion,
  salir,
  verificarDosPasos,
} from '@/lib/api';
import {
  bloquesDe,
  contarSinStock,
  fmt,
  pasillosDe,
  pidePlaca,
  productosVisibles,
  resumenVenta,
  stockDisponible,
  totalVenta,
  validarAbono,
} from '@/lib/calculos';
import { vocabulario, type Vocabulario } from '@/lib/vocabulario';
import {
  deudoresDelPasillo,
  interpretarVoz,
  requiereConfirmacion,
  resumenLlevo,
  tieneReconocimientoVoz,
  type ComandoVoz,
} from '@/lib/voz';
import {
  cantidadesRepetidas,
  clientesDelPasillo,
  decisionDeshacer,
  franjaLlevo,
  ordenarCobros,
  parsePosicionRecorrido,
  posicionInicial,
  type ItemVentaRapida,
  type PosicionRecorrido,
} from '@/lib/recorrido';
import {
  completarUbicacionOperacion,
  esperaReintentoMs,
  mostrarReintentar,
  necesitaUbicacion,
  nuevaOperacion,
  reintentarOperacion,
  sincronizarCola,
  textoEstadoCola,
  type UbicacionCola,
} from '@/lib/cola';
import { almacenColaIdb, guardarBootstrap, leerBootstrap } from '@/lib/idb';
import { compartirPdfResumen, lineasResumen } from '@/lib/resumen-dia';
import { PLANO_DATA_URL } from '@/lib/plano';
import { PUNTO_CARPA, puntoCliente, puntoDesdeGps, rutaCobro, type ParadaCobro, type PosicionUsuaria, type Punto } from '@/lib/mapa';
import type {
  Bootstrap,
  Cliente,
  Deudor,
  Empresa,
  MetodoPago,
  OperacionCola,
  Producto,
  TipoVenta,
} from '@/lib/tipos';

type Pestana = 'ruta' | 'vender' | 'cobrar' | 'hoy';
type Fase = 'cargando' | 'login' | 'mfa' | 'empresas' | 'app';

const COLORES = ['#e2762a', '#1fa463', '#3b82f6', '#a855f7', '#ec4899', '#eab308', '#14b8a6', '#f43f5e'];


/* Iconos de línea propios, grandes y legibles en la calle. */
function Icono({ d, extra }: { d: string; extra?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
      {extra && <path d={extra} />}
    </svg>
  );
}
const ICONOS: Record<Pestana, ReactElement> = {
  ruta: <Icono d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z" extra="M9 4v14M15 6v14" />,
  vender: <Icono d="M6 7h15l-1.5 9h-12z" extra="M6 7 5 3H2M9 20a1 1 0 1 0 0 .01M18 20a1 1 0 1 0 0 .01" />,
  cobrar: <Icono d="M3 7a2 2 0 0 1 2-2h13a1 1 0 0 1 1 1v2" extra="M3 7v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2H5a2 2 0 0 1-2-2ZM16.5 14h.01" />,
  hoy: <Icono d="M12 21a9 9 0 1 1 9-9" extra="M12 7v5l3 2" />,
};
const IconoBuscar = (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
    <circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" />
  </svg>
);

/* Hoja inferior: el formulario sube desde abajo, al alcance del pulgar. */
function Hoja({ titulo, onCerrar, children }: { titulo: string; onCerrar: () => void; children: ReactNode }) {
  return (
    <div className="velo" role="dialog" aria-modal="true" aria-label={titulo} onClick={onCerrar}>
      <div className="hoja" onClick={(e) => e.stopPropagation()}>
        <div className="asa" />
        <button className="cerrar" onClick={onCerrar} aria-label="Cerrar">×</button>
        <h2>{titulo}</h2>
        {children}
      </div>
    </div>
  );
}

function hoyEcuador(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(new Date());
}

/**
 * «Mostrar sin stock»: apagado por defecto para que la lista de productos
 * no sea gigantesca vendiendo con una mano. Se recuerda en el teléfono.
 * Solo afecta la vista de esta PWA; en ContabFlow el inventario se ve completo.
 */
function useMostrarSinStock(): [boolean, (v: boolean) => void] {
  const [mostrar, setMostrar] = useState(false);
  useEffect(() => {
    try {
      setMostrar(localStorage.getItem('ruta-mostrar-sin-stock') === '1');
    } catch { /* sin almacenamiento: queda apagado */ }
  }, []);
  const guardar = useCallback((v: boolean) => {
    setMostrar(v);
    try { localStorage.setItem('ruta-mostrar-sin-stock', v ? '1' : '0'); } catch { /* sigue en memoria */ }
  }, []);
  return [mostrar, guardar];
}

function InterruptorSinStock({
  mostrar,
  ocultos,
  onCambiar,
}: {
  mostrar: boolean;
  ocultos: number;
  onCambiar: (v: boolean) => void;
}) {
  if (ocultos === 0 && !mostrar) return null;
  return (
    <label className="campo" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
      <input
        type="checkbox"
        checked={mostrar}
        onChange={(e) => onCambiar(e.target.checked)}
        style={{ width: 28, height: 28, flexShrink: 0 }}
      />
      <span style={{ margin: 0 }}>
        Mostrar sin stock{ocultos > 0 ? ` (${ocultos} oculto${ocultos === 1 ? '' : 's'})` : ''}
      </span>
    </label>
  );
}

export default function PaginaRuta() {
  const [fase, setFase] = useState<Fase>('cargando');
  const [user, setUser] = useState<User | null>(null);
  const [empresas, setEmpresas] = useState<Empresa[]>([]);
  const [empresa, setEmpresa] = useState<Empresa | null>(null);
  const [datos, setDatos] = useState<Bootstrap | null>(null);
  const [datosDeCache, setDatosDeCache] = useState(false);
  const [cola, setCola] = useState<OperacionCola[]>([]);
  const [enLinea, setEnLinea] = useState(true);
  const [pestana, setPestana] = useState<Pestana>('vender');
  const [mensaje, setMensaje] = useState<{ tipo: 'ok' | 'error' | 'info'; texto: string } | null>(null);
  const [clienteSel, setClienteSel] = useState<Cliente | null>(null);
  const [clienteCobro, setClienteCobro] = useState<string>('');
  const [posicion, setPosicion] = useState<PosicionUsuaria>({ ...PUNTO_CARPA, fuente: 'manual' });
  const [saltados, setSaltados] = useState<ReadonlySet<string>>(new Set());
  /* Dónde está parada en el recorrido: se recuerda en el teléfono. */
  const [posRecorrido, setPosRecorrido] = useState<PosicionRecorrido | null>(null);
  useEffect(() => {
    try {
      const crudo = JSON.parse(localStorage.getItem('ruta-posicion-recorrido') ?? 'null');
      if (crudo && typeof crudo === 'object') setPosRecorrido(crudo as PosicionRecorrido);
    } catch { /* sin almacenamiento: primer pasillo */ }
  }, []);
  const guardarPosRecorrido = useCallback((pos: PosicionRecorrido) => {
    setPosRecorrido(pos);
    try { localStorage.setItem('ruta-posicion-recorrido', JSON.stringify(pos)); } catch { /* sigue en memoria */ }
  }, []);
  useEffect(() => {
    try {
      const pos = JSON.parse(localStorage.getItem('ruta-posicion') ?? 'null') as PosicionUsuaria | null;
      if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) setPosicion(pos);
      const sal = JSON.parse(localStorage.getItem(`ruta-saltados-${hoyEcuador()}`) ?? '[]') as string[];
      if (Array.isArray(sal)) setSaltados(new Set(sal));
    } catch { /* sin almacenamiento: posición de la carpa */ }
  }, []);
  const guardarPosicion = useCallback((pos: PosicionUsuaria) => {
    setPosicion(pos);
    try { localStorage.setItem('ruta-posicion', JSON.stringify(pos)); } catch { /* sigue en memoria */ }
  }, []);
  const guardarSaltados = useCallback((next: ReadonlySet<string>) => {
    setSaltados(next);
    try { localStorage.setItem(`ruta-saltados-${hoyEcuador()}`, JSON.stringify([...next])); } catch { /* sigue en memoria */ }
  }, []);
  const saltar = useCallback((clienteId: string) => {
    guardarSaltados(new Set([...saltados, clienteId]));
  }, [saltados, guardarSaltados]);
  const reactivar = useCallback((clienteId: string) => {
    const next = new Set(saltados); next.delete(clienteId); guardarSaltados(next);
  }, [saltados, guardarSaltados]);
  const sincronizando = useRef(false);
  const [sincronizandoUi, setSincronizandoUi] = useState(false);

  const avisar = useCallback((tipo: 'ok' | 'error' | 'info', texto: string) => {
    setMensaje({ tipo, texto });
  }, []);

  useEffect(() => {
    if (!mensaje) return;
    const t = setTimeout(() => setMensaje(null), mensaje.tipo === 'error' ? 7000 : 4500);
    return () => clearTimeout(t);
  }, [mensaje]);

  const refrescarCola = useCallback(async () => {
    setCola(await almacenColaIdb.listar().catch(() => []));
  }, []);

  const sincronizar = useCallback(async () => {
    if (!user || sincronizando.current || !navigator.onLine) return;
    sincronizando.current = true;
    setSincronizandoUi(true);
    try {
      const r = await sincronizarCola(almacenColaIdb, enviadorCola(user));
      await refrescarCola();
      if (r.enviadas > 0) {
        avisar('ok', `Se enviaron ${r.enviadas} operación(es) a ContabFlow.`);
        if (empresa) {
          const fresco = await cargarBootstrap(user, empresa.id).catch(() => null);
          if (fresco) {
            setDatos(fresco);
            setDatosDeCache(false);
            await guardarBootstrap(empresa.id, fresco).catch(() => undefined);
          }
        }
      } else if (r.fallidas > 0 && r.quedan > 0) {
        if (r.motivo === 'mfa') {
          avisar('error', 'Falta verificar el código de dos pasos; tu venta queda guardada y se manda sola al verificar.');
          setFase('mfa');
        } else if (r.motivo === 'sesion') {
          avisar('error', 'Tu sesión venció. Entra otra vez: lo pendiente queda guardado y se manda solo.');
          setFase('login');
        } else {
          avisar('info', 'Hay operaciones por enviar; se reintentan solas en unos segundos.');
        }
      }
    } finally {
      sincronizando.current = false;
      setSincronizandoUi(false);
      void refrescarCola();
    }
  }, [user, empresa, refrescarCola]);

  const sincronizarRef = useRef(sincronizar);
  sincronizarRef.current = sincronizar;

  const encolar = useCallback(
    async (ruta: string, cuerpo: Record<string, unknown>, etiqueta: string) => {
      if (!empresa) return null;
      const op = nuevaOperacion({ companyId: empresa.id, ruta, cuerpo, etiqueta });
      await almacenColaIdb.guardar(op);
      await refrescarCola();
      avisar(
        navigator.onLine ? 'ok' : 'info',
        navigator.onLine ? `${etiqueta} — enviando a ContabFlow…` : `${etiqueta} — guardado sin señal, se enviará solo.`,
      );
      void sincronizar();
      return op;
    },
    [empresa, refrescarCola, sincronizar],
  );

  /**
   * Deshacer seguro: si la venta sigue en la cola se retira de ahí (nunca
   * llegó a ContabFlow); si ya sincronizó se encola el reverso al servidor
   * con UUID nuevo. La pantalla revierte su descuento local al instante.
   */
  const deshacerVenta = useCallback(
    async (uuid: string, etiqueta: string) => {
      const enCola = (await almacenColaIdb.listar().catch(() => [])).some((o) => o.uuid === uuid);
      if (decisionDeshacer(enCola) === 'retirar-de-cola') {
        await almacenColaIdb.borrar(uuid);
        await refrescarCola();
        avisar('ok', `Deshecho: ${etiqueta} no se envió a ContabFlow.`);
      } else {
        await encolar('/api/ruta/ventas/anular', { fecha: hoyEcuador(), venta_uuid: uuid }, `Anulación · ${etiqueta}`);
        avisar('ok', `Deshecho: se pidió anular ${etiqueta} en ContabFlow.`);
      }
    },
    [encolar, refrescarCola, avisar],
  );

  const abrirEmpresa = useCallback(
    async (u: User, emp: Empresa) => {
      setEmpresa(emp);
      guardarEmpresa(emp.id);
      setFase('app');
      try {
        const fresco = await cargarBootstrap(u, emp.id);
        setDatos(fresco);
        setDatosDeCache(false);
        await guardarBootstrap(emp.id, fresco).catch(() => undefined);
      } catch (e) {
        if ((e as { code?: string }).code === 'MFA_REQUIRED') {
          setFase('mfa');
          return;
        }
        const cache = await leerBootstrap(emp.id).catch(() => null);
        if (cache) {
          setDatos(cache.data);
          setDatosDeCache(true);
          avisar('info', 'Sin conexión: mostrando los datos guardados en el teléfono.');
        } else {
          avisar('error', e instanceof Error ? e.message : 'No se pudo cargar la ruta.');
        }
      }
    },
    [],
  );

  const trasEntrar = useCallback(
    async (u: User) => {
      setUser(u);
      try {
        await registrarSesion(u);
        const lista = await cargarEmpresas(u);
        setEmpresas(lista);
        const guardada = lista.find((e) => e.id === empresaGuardada());
        if (guardada) await abrirEmpresa(u, guardada);
        else if (lista.length === 1) await abrirEmpresa(u, lista[0]);
        else setFase('empresas');
      } catch (e) {
        if ((e as { code?: string }).code === 'MFA_REQUIRED') setFase('mfa');
        else {
          avisar('error', e instanceof Error ? e.message : 'No se pudo entrar.');
          setFase('login');
        }
      }
    },
    [abrirEmpresa],
  );

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
    setEnLinea(navigator.onLine);
    const alCambiarRed = () => {
      setEnLinea(navigator.onLine);
      if (navigator.onLine) void sincronizarRef.current();
    };
    const alVolverPrimerPlano = () => {
      if (document.visibilityState === 'visible') {
        setEnLinea(navigator.onLine);
        void refrescarCola();
        if (navigator.onLine) void sincronizarRef.current();
      }
    };
    window.addEventListener('online', alCambiarRed);
    window.addEventListener('offline', alCambiarRed);
    document.addEventListener('visibilitychange', alVolverPrimerPlano);
    window.addEventListener('focus', alVolverPrimerPlano);
    void refrescarCola();
    const dejar = observarSesion((u) => {
      if (u) void trasEntrar(u);
      else {
        setUser(null);
        setFase('login');
      }
    });
    return () => {
      dejar();
      window.removeEventListener('online', alCambiarRed);
      window.removeEventListener('offline', alCambiarRed);
      document.removeEventListener('visibilitychange', alVolverPrimerPlano);
      window.removeEventListener('focus', alVolverPrimerPlano);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (fase === 'app' && enLinea) void sincronizar();
  }, [fase, enLinea, sincronizar]);

  const pendientesSync = cola.filter((o) => o.estado !== 'error');
  useEffect(() => {
    if (fase !== 'app' || !enLinea || pendientesSync.length === 0 || sincronizandoUi) return;
    const intentos = Math.min(...pendientesSync.map((o) => o.intentos));
    const t = setTimeout(() => void sincronizarRef.current(), esperaReintentoMs(intentos));
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fase, enLinea, cola, sincronizandoUi]);

  if (fase === 'cargando') {
    return (
      <main className="login">
        <h1>{vocabulario(empresa?.nombre).titulo}</h1>
        <p className="muted">Cargando…</p>
      </main>
    );
  }

  if (fase === 'login') {
    return (
      <Login
        mensaje={mensaje}
        onEntrar={async (correo, clave) => {
          const u = await entrarCorreo(correo, clave);
          await trasEntrar(u);
        }}
        onGoogle={async () => {
          const u = await entrarGoogle();
          await trasEntrar(u);
        }}
      />
    );
  }

  if (fase === 'mfa' && user) {
    return (
      <DosPasos
        onVerificar={async (codigo) => {
          await verificarDosPasos(user, codigo);
          await trasEntrar(user);
        }}
        onSalir={() => void salir(user)}
      />
    );
  }

  if (fase === 'empresas') {
    return (
      <main className="login">
        <h1>¿Con qué empresa vendes hoy?</h1>
        {empresas.length === 0 ? (
          <p className="muted">
            Tu usuario no tiene empresas en ContabFlow. Pide a César que te agregue a la empresa de la
            carpa.
          </p>
        ) : (
          empresas.map((e) => (
            <button key={e.id} className="btn suave" onClick={() => user && void abrirEmpresa(user, e)}>
              {e.nombre}
              {e.plan ? ` · plan ${e.plan}` : ''}
            </button>
          ))
        )}
        <button className="btn" onClick={() => void salir(user)}>
          Salir
        </button>
      </main>
    );
  }

  const porEnviar = cola.filter((o) => o.estado !== 'error').length;
  const conError = cola.filter((o) => o.estado === 'error').length;

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-fila">
          <div className="crece">
            <h1>{vocabulario(empresa?.nombre).titulo}</h1>
            <div className="empresa">{empresa?.nombre}</div>
          </div>
          <div className="estado-red">
            {datosDeCache && <span className="pill">Datos guardados</span>}
            {conError > 0 && (
              <button className="pill error" onClick={() => setPestana('hoy')}>
                {conError} con error
              </button>
            )}
            {porEnviar > 0 && (
              <button
                className="pill cola"
                onClick={() => (enLinea ? void sincronizar() : setPestana('hoy'))}
                aria-label={enLinea ? 'Enviar ahora lo pendiente' : 'Ver lo pendiente de enviar'}
              >
                {sincronizandoUi ? 'Sincronizando…' : `${porEnviar} por enviar`}
              </button>
            )}
            <span className={`pill ${enLinea ? 'ok' : 'sin'}`}>{enLinea ? '● Con señal' : '● Sin señal'}</span>
          </div>
        </div>
      </header>

      {mensaje && (
        <div className={`aviso-caja aviso-flotante ${mensaje.tipo}`} role="status" onClick={() => setMensaje(null)}>
          {mensaje.texto}
        </div>
      )}

      {!datos ? (
        <div className="tarjeta">
          <p className="muted">
            Todavía no hay datos de la ruta en este teléfono. Conéctate una vez para descargar clientes,
            productos y el catálogo del mercado.
          </p>
          <button
            className="btn primario"
            onClick={() => user && empresa && void abrirEmpresa(user, empresa)}
          >
            Reintentar descarga
          </button>
        </div>
      ) : pestana === 'ruta' ? (
        <TabRuta
          vocab={vocabulario(empresa?.nombre)}
          datos={datos}
          onCliente={(c) => setClienteSel(c)}
          clienteSel={clienteSel}
          onVender={(c) => {
            setClienteSel(c);
            setPestana('vender');
          }}
          onCobrar={(c) => { setClienteCobro(c.id); setPestana('cobrar'); }}
          encolar={encolar}
          posicion={posicion}
          onPosicion={guardarPosicion}
          saltados={saltados}
          onSaltar={saltar}
          avisar={avisar}
        />
      ) : pestana === 'vender' ? (
        <TabVender
          datos={datos}
          clienteInicial={clienteSel}
          encolar={encolar}
          esRestaurante={vocabulario(empresa?.nombre).esRestaurante}
          onDatos={(fn) => setDatos((d) => (d ? fn(d) : d))}
          avisar={avisar}
          posRecorrido={posRecorrido}
          onPosRecorrido={guardarPosRecorrido}
          onDeshacerVenta={deshacerVenta}
          onIrCobrar={() => setPestana('cobrar')}
        />
      ) : pestana === 'cobrar' ? (
        <TabCobrar
          datos={datos}
          encolar={encolar}
          clienteInicialId={clienteCobro}
          posicion={posicion}
          saltados={saltados}
          onSaltar={saltar}
          onReactivar={reactivar}
          onCobrado={(punto) => { if (punto) guardarPosicion({ ...punto, fuente: 'manual' }); }}
          onDatos={(fn) => setDatos((d) => (d ? fn(d) : d))}
          avisar={avisar}
          posRecorrido={posRecorrido}
          onPosRecorrido={guardarPosRecorrido}
          onVerMapa={() => setPestana('ruta')}
          onVenderCliente={(c) => { setClienteSel(c); setPestana('vender'); }}
        />
      ) : (
        <TabHoy
          datos={datos}
          cola={cola}
          enLinea={enLinea}
          sincronizando={sincronizandoUi}
          encolar={encolar}
          onDatos={(fn) => setDatos((d) => (d ? fn(d) : d))}
          onReintentar={async (uuid) => {
            await reintentarOperacion(almacenColaIdb, uuid);
            await refrescarCola();
            void sincronizar();
          }}
          onCompletarUbicacion={async (uuid, ubicacion) => {
            await completarUbicacionOperacion(almacenColaIdb, uuid, ubicacion);
            await refrescarCola();
            void sincronizar();
          }}
          onCambiarEmpresa={() => setFase('empresas')}
          onSalir={() => void salir(user)}
        />
      )}

      <nav className="nav" aria-label={vocabulario(empresa?.nombre).titulo}>
        {(
          [
            ['vender', 'Vender'],
            ['cobrar', 'Cobrar'],
            ['hoy', 'Hoy'],
            ['ruta', vocabulario(empresa?.nombre).esRestaurante ? vocabulario(empresa?.nombre).pestanaRuta : 'Mapa'],
          ] as Array<[Pestana, string]>
        ).map(([id, etiqueta]) => (
          <button
            key={id}
            className={`${pestana === id ? 'activo' : ''} ${id === 'vender' ? 'central' : ''}`}
            onClick={() => setPestana(id)}
            aria-current={pestana === id ? 'page' : undefined}
            aria-label={etiqueta}
          >
            {id === 'vender' ? <span className="circulo">{ICONOS[id]}</span> : ICONOS[id]}
            <span>{etiqueta}</span>
            {id === 'hoy' && cola.length > 0 && <span className="badge">{cola.length}</span>}
          </button>
        ))}
      </nav>
    </div>
  );
}

function Login({
  mensaje,
  onEntrar,
  onGoogle,
}: {
  mensaje: { tipo: string; texto: string } | null;
  onEntrar: (correo: string, clave: string) => Promise<void>;
  onGoogle: () => Promise<void>;
}) {
  const [correo, setCorreo] = useState('');
  const [clave, setClave] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const intentar = async (fn: () => Promise<void>) => {
    setOcupado(true);
    setError(null);
    try {
      await fn();
    } catch {
      setError('No se pudo entrar. Revisa el correo y la contraseña.');
    } finally {
      setOcupado(false);
    }
  };

  return (
    <main className="login">
      <div className="logo">{ICONOS.vender}</div>
      <h1>Ruta Mayorista</h1>
      <p className="muted">Mercado Mayorista Textil de Ambato · conectado a ContabFlow</p>
      {mensaje && <div className="aviso-caja error">{mensaje.texto}</div>}
      {error && <div className="aviso-caja error">{error}</div>}
      <label className="campo">
        <span>Correo</span>
        <input
          type="email"
          autoComplete="username"
          value={correo}
          onChange={(e) => setCorreo(e.target.value)}
          placeholder="tu@correo.com" inputMode="email" enterKeyHint="next"
        />
      </label>
      <label className="campo">
        <span>Contraseña</span>
        <input
          type="password"
          autoComplete="current-password"
          value={clave}
          onChange={(e) => setClave(e.target.value)}
        />
      </label>
      <button
        className="btn primario"
        disabled={ocupado || !correo || !clave}
        onClick={() => void intentar(() => onEntrar(correo, clave))}
      >
        Entrar
      </button>
      <button className="btn suave" disabled={ocupado} onClick={() => void intentar(onGoogle)}>
        Entrar con Google
      </button>
    </main>
  );
}

function DosPasos({
  onVerificar,
  onSalir,
}: {
  onVerificar: (codigo: string) => Promise<void>;
  onSalir: () => void;
}) {
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  return (
    <main className="login">
      <h1>Verificación en dos pasos</h1>
      <p className="muted">Escribe el código de 6 dígitos de tu app autenticadora, o un código de recuperación.</p>
      {error && <div className="aviso-caja error">{error}</div>}
      <label className="campo">
        <span>Código</span>
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          value={codigo}
          onChange={(e) => setCodigo(e.target.value)}
          placeholder="123456"
        />
      </label>
      <button
        className="btn primario"
        disabled={ocupado || codigo.trim().length < 6}
        onClick={() => {
          setOcupado(true);
          setError(null);
          onVerificar(codigo).catch((e: Error) => {
            setError(e.message);
            setOcupado(false);
          });
        }}
      >
        Verificar y entrar
      </button>
      <button className="btn" onClick={onSalir}>
        Salir
      </button>
    </main>
  );
}

type Encolar = (ruta: string, cuerpo: Record<string, unknown>, etiqueta: string) => Promise<OperacionCola | null>;

function TabRuta({
  vocab,
  datos,
  clienteSel,
  onCliente,
  onVender,
  onCobrar,
  encolar,
  posicion,
  onPosicion,
  saltados,
  onSaltar,
  avisar,
}: {
  vocab: Vocabulario;
  datos: Bootstrap;
  clienteSel: Cliente | null;
  onCliente: (c: Cliente | null) => void;
  onVender: (c: Cliente) => void;
  onCobrar: (c: Cliente) => void;
  encolar: Encolar;
  posicion: PosicionUsuaria;
  onPosicion: (p: PosicionUsuaria) => void;
  saltados: ReadonlySet<string>;
  onSaltar: (clienteId: string) => void;
  avisar: (tipo: 'ok' | 'error' | 'info', texto: string) => void;
}) {
  const asociaciones = datos.ubicaciones.asociaciones;
  const [busqueda, setBusqueda] = useState('');
  const [asoId, setAsoId] = useState('');
  const [pasId, setPasId] = useState('');
  const [nuevo, setNuevo] = useState(false);
  const [verPlano, setVerPlano] = useState(true);
  const paradas = useMemo(
    () => rutaCobro({ deudores: datos.deudores, catalogo: asociaciones, posicion, saltados }),
    [datos.deudores, asociaciones, posicion, saltados],
  );
  const siguiente = paradas[0] ?? null;
  const clienteDe = (id: string) => datos.clientes.find((c) => c.id === id) ?? null;

  const clientes = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return datos.clientes.filter((c) => {
      if (asoId && c.ubicacion?.asociacionId !== asoId) return false;
      if (pasId && c.ubicacion?.pasilloId !== pasId) return false;
      if (!q) return true;
      return (
        c.nombre.toLowerCase().includes(q) ||
        c.ubicacionTexto.toLowerCase().includes(q) ||
        (c.ubicacion?.local ?? '').toLowerCase().includes(q)
      );
    });
  }, [datos.clientes, busqueda, asoId, pasId]);

  return (
    <>
      <section className="tarjeta">
        <label className="campo buscador" style={{ marginTop: 0 }}>
          <span className="icono-buscar">{IconoBuscar}</span>
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder={vocab.buscar}
            aria-label="Buscar por nombre, asociación, pasaje o local"
            inputMode="search"
            enterKeyHint="search"
          />
        </label>
        <div className="chips" role="tablist" aria-label="Filtrar por asociación">
          <button
            className={`chip ${!asoId ? 'activo' : ''}`}
            onClick={() => {
              setAsoId('');
              setPasId('');
            }}
          >
            Todas
          </button>
          {asociaciones.map((a, i) => (
            <button
              key={a.id}
              className={`chip ${asoId === a.id ? 'activo' : ''}`}
              style={asoId === a.id ? undefined : { borderColor: COLORES[i % COLORES.length] }}
              onClick={() => {
                setAsoId(asoId === a.id ? '' : a.id);
                setPasId('');
              }}
            >
              {a.nombre}
            </button>
          ))}
        </div>
        {asoId && (
          <div className="chips" aria-label="Filtrar por pasillo">
            <button className={`chip ${!pasId ? 'activo' : ''}`} onClick={() => setPasId('')}>
              Todos los pasillos
            </button>
            {pasillosDe(asociaciones, asoId).map((pas) => (
              <button
                key={pas.id}
                className={`chip ${pasId === pas.id ? 'activo' : ''}`}
                onClick={() => setPasId(pasId === pas.id ? '' : pas.id)}
              >
                {pas.nombre}
              </button>
            ))}
          </div>
        )}

        <h2 style={{ marginTop: 8 }}>
          {vocab.lista}{clientes.length > 0 ? ` (${clientes.length})` : ''}
        </h2>
        {clientes.length === 0 ? (
          <p className="muted">
            {busqueda || asoId
              ? 'Ningún cliente coincide con ese filtro. Prueba con otro nombre o local.'
              : 'No hay clientes aquí todavía. Registra el primero con el botón de abajo.'}
          </p>
        ) : (
          clientes.map((c) => (
            <div key={c.id} className="cliente-bloque">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <button
                  className="crece"
                  style={{ background: 'none', border: 0, color: 'inherit', textAlign: 'left', padding: 0, minHeight: 52 }}
                  onClick={() => onCliente(clienteSel?.id === c.id ? null : c)}
                  aria-label={`Ver ficha de ${c.nombre}`}
                >
                  <div className="nombre">{c.nombre}</div>
                  <div className="detalle">{c.ubicacionTexto || 'Sin ubicación'}</div>
                </button>
                {c.saldo > 0 && <span className="saldo">Debe {fmt(c.saldo)}</span>}
              </div>
              <div className="acciones-cliente">
                <button className="vender" onClick={() => onVender(c)}>
                  Venderle
                </button>
                {c.saldo > 0 && (
                  <button className="cobrar" onClick={() => onCobrar(c)}>
                    Cobrarle
                  </button>
                )}
              </div>
            </div>
          ))
        )}

        <button className="btn suave" style={{ marginTop: 14 }} onClick={() => setNuevo(true)}>
          {vocab.registrar}
        </button>
      </section>

      <button className="btn-plano" onClick={() => setVerPlano(!verPlano)} aria-expanded={verPlano}>
        {ICONOS.ruta} {verPlano ? vocab.ocultarPlano : vocab.verPlano}
      </button>
      {verPlano && (
        <section className="tarjeta mapa-tarjeta">
          <h2>Mapa de cobro</h2>
          {siguiente ? (
            <div className="siguiente-cobro">
              <div className="crece">
                <div className="etiqueta-siguiente">Siguiente cobro · parada 1 de {paradas.length}</div>
                <div className="nombre">{siguiente.deudor.clienteNombre} · {fmt(siguiente.deudor.saldo)}</div>
                <div className="detalle">
                  {siguiente.deudor.ubicacionTexto || 'Sin ubicación'} · {siguiente.textoDistancia}
                </div>
              </div>
              <div className="acciones-siguiente">
                <button
                  className="btn primario"
                  onClick={() => {
                    const c = clienteDe(siguiente.deudor.clienteId);
                    if (c) onCobrar(c);
                  }}
                >
                  Cobrarle
                </button>
                <button className="btn suave" onClick={() => onSaltar(siguiente.deudor.clienteId)}>
                  Saltar
                </button>
              </div>
            </div>
          ) : (
            <p className="muted">Nadie debe nada por cobrar en la ruta. Todo cobrado.</p>
          )}
          <PlanoInteractivo
            datos={datos}
            paradas={paradas}
            posicion={posicion}
            onPosicion={onPosicion}
            onCliente={onCliente}
            avisar={avisar}
          />
          <div className="leyenda">
            <span><span className="punto marcador-leyenda siguiente" />Siguiente cobro</span>
            <span><span className="punto marcador-leyenda deudor" />Debe (con monto)</span>
            <span><span className="punto marcador-leyenda cliente" />Cliente sin deuda</span>
            <span><span className="punto marcador-leyenda yo" />Estoy aquí</span>
          </div>
          <p className="muted">
            La línea une los cobros en el orden sugerido desde tu posición. Los marcadores van por
            pasillo, no al local exacto: el plano es un croquis sin escala. Toca un marcador para ver
            la ficha del cliente.
          </p>
        </section>
      )}

      {clienteSel && (
        <Hoja titulo={clienteSel.nombre} onCerrar={() => onCliente(null)}>
          <p className="muted" style={{ fontSize: 17 }}>
            {clienteSel.ubicacionTexto || 'Sin ubicación'}
            {clienteSel.telefono ? ` · ${clienteSel.telefono}` : ''}
          </p>
          <p style={{ fontSize: 19, fontWeight: 800 }}>
            {clienteSel.saldo > 0 ? `Debe ${fmt(clienteSel.saldo)}` : 'Sin deuda'}
          </p>
          <div className="fila">
            <button className="btn primario" onClick={() => onVender(clienteSel)}>
              Venderle
            </button>
            {clienteSel.saldo > 0 && (
              <button className="btn aviso" onClick={() => onCobrar(clienteSel)}>
                Cobrarle
              </button>
            )}
          </div>
        </Hoja>
      )}

      {nuevo && (
        <Hoja titulo="Cliente nuevo" onCerrar={() => setNuevo(false)}>
          <FormularioCliente
            datos={datos}
            asociacionInicial={asoId}
            pasilloInicial={pasId}
            onGuardar={async (cuerpo, etiqueta) => {
              await encolar('/api/ruta/clientes', cuerpo, etiqueta);
              setNuevo(false);
            }}
          />
        </Hoja>
      )}
    </>
  );
}

function PlanoInteractivo({
  datos,
  paradas,
  posicion,
  onPosicion,
  onCliente,
  avisar,
}: {
  datos: Bootstrap;
  paradas: ParadaCobro[];
  posicion: PosicionUsuaria;
  onPosicion: (p: PosicionUsuaria) => void;
  onCliente: (c: Cliente | null) => void;
  avisar: (tipo: 'ok' | 'error' | 'info', texto: string) => void;
}) {
  const [escala, setEscala] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [marcando, setMarcando] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const punteros = useRef(new Map<number, { x: number; y: number }>());
  const gesto = useRef<{ dist: number; escala: number; x: number; y: number; px: number; py: number; movido: boolean } | null>(null);

  const catalogo = datos.ubicaciones.asociaciones;
  const ordenPorCliente = new Map(paradas.map((p) => [p.deudor.clienteId, p.orden]));
  const marcadores = datos.clientes
    .map((c) => ({ cliente: c, punto: puntoCliente(c, catalogo) }))
    .filter((m): m is { cliente: Cliente; punto: Punto } => Boolean(m.punto));
  const linea = [posicion, ...paradas.filter((p) => p.punto).map((p) => p.punto as Punto)]
    .map((p) => `${p.x},${(p.y * 1600) / 823}`)
    .join(' ');

  const limitar = useCallback((e: number, x: number, y: number) => {
    const w = caja.current?.clientWidth ?? 320;
    const h = caja.current?.clientHeight ?? 420;
    const altoPlano = (w * 1600) / 823;
    const esc = Math.min(4, Math.max(0.55, e));
    return {
      escala: esc,
      x: Math.min(0, Math.max(w - w * esc, x)),
      y: Math.min(0, Math.max(h - altoPlano * esc, y)),
    };
  }, []);

  const aplicar = (e: number, x: number, y: number) => {
    const r = limitar(e, x, y);
    setEscala(r.escala);
    setPos({ x: r.x, y: r.y });
  };

  const centrarEn = (punto: Punto, esc: number) => {
    const w = caja.current?.clientWidth ?? 320;
    const h = caja.current?.clientHeight ?? 420;
    const altoPlano = (w * 1600) / 823;
    aplicar(esc, w / 2 - (punto.x / 100) * w * esc, h / 2 - (punto.y / 100) * altoPlano * esc);
  };

  const usarGps = () => {
    if (!('geolocation' in navigator)) {
      avisar('info', 'Este teléfono no dio GPS. Toca «Estoy aquí» y marca tu sitio en el plano.');
      return;
    }
    avisar('info', 'Buscando tu posición… dentro del mercado el GPS puede fallar; si marca mal, corrígela con «Estoy aquí».');
    navigator.geolocation.getCurrentPosition(
      (g) => {
        const punto = puntoDesdeGps(g.coords.latitude, g.coords.longitude);
        onPosicion({ ...punto, fuente: 'gps', precisionM: Math.round(g.coords.accuracy) });
        centrarEn(punto, Math.max(escala, 1.6));
        avisar('ok', `Posición GPS marcada (precisión aprox. ${Math.round(g.coords.accuracy)} m). Si no coincide, toca «Estoy aquí» y ajústala.`);
      },
      () => avisar('info', 'Sin permiso o sin señal GPS. No pasa nada: toca «Estoy aquí» y marca tu sitio en el plano.'),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 },
    );
  };

  const tamMarcador = Math.max(26, 46 / escala);

  return (
    <div>
      <div className="mapa-controles">
        <button className={`chip ${marcando ? 'activo' : ''}`} onClick={() => setMarcando(!marcando)} aria-pressed={marcando}>
          {marcando ? 'Toca el plano: ¿dónde estás?' : '📍 Estoy aquí'}
        </button>
        <button className="chip" onClick={usarGps}>Usar mi GPS</button>
        <button className="chip" onClick={() => centrarEn(posicion, Math.max(escala, 1.8))}>Centrar en mí</button>
        <button className="chip" onClick={() => aplicar(0.62, 0, 0)}>Ver ruta completa</button>
      </div>
      <div
        ref={caja}
        className={`plano-caja ${marcando ? 'marcando' : ''}`}
        role="application"
        aria-label="Plano interactivo del mercado con marcadores de cobro"
        onPointerDown={(ev) => {
          (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
          punteros.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
          const pts = [...punteros.current.values()];
          gesto.current = {
            dist: pts.length === 2 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0,
            escala,
            x: pos.x,
            y: pos.y,
            px: ev.clientX,
            py: ev.clientY,
            movido: false,
          };
        }}
        onPointerMove={(ev) => {
          if (!punteros.current.has(ev.pointerId)) return;
          punteros.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
          const g = gesto.current;
          if (!g) return;
          const pts = [...punteros.current.values()];
          if (pts.length === 2 && g.dist > 0) {
            const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            g.movido = true;
            aplicar(g.escala * (dist / g.dist), g.x, g.y);
          } else if (pts.length === 1) {
            const dx = ev.clientX - g.px;
            const dy = ev.clientY - g.py;
            if (Math.hypot(dx, dy) > 6) g.movido = true;
            if (g.movido) aplicar(g.escala, g.x + dx, g.y + dy);
          }
        }}
        onPointerUp={(ev) => {
          const g = gesto.current;
          punteros.current.delete(ev.pointerId);
          if (marcando && g && !g.movido && caja.current) {
            const r = caja.current.getBoundingClientRect();
            const w = r.width;
            const altoPlano = (w * 1600) / 823;
            const x = (((ev.clientX - r.left - pos.x) / escala) / w) * 100;
            const y = (((ev.clientY - r.top - pos.y) / escala) / altoPlano) * 100;
            if (x >= 0 && x <= 100 && y >= 0 && y <= 100) {
              onPosicion({ x, y, fuente: 'manual' });
              setMarcando(false);
              avisar('ok', 'Posición marcada. La ruta de cobro se recalculó desde ahí.');
            }
          }
          if (punteros.current.size === 0) gesto.current = null;
        }}
        onPointerCancel={(ev) => {
          punteros.current.delete(ev.pointerId);
          if (punteros.current.size === 0) gesto.current = null;
        }}
        onWheel={(ev) => aplicar(escala * (ev.deltaY < 0 ? 1.15 : 0.87), pos.x, pos.y)}
        onDoubleClick={() => aplicar(0.62, 0, 0)}
      >
        <div
          className="plano-lienzo"
          style={{ transform: `translate(${pos.x}px, ${pos.y}px) scale(${escala})` }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={PLANO_DATA_URL} alt="Plano del Mercado Mayorista Textil de Ambato" draggable={false} />
          <svg className="ruta-linea" viewBox="0 0 100 194.4" preserveAspectRatio="none" aria-hidden="true">
            <polyline points={linea} fill="none" stroke="#0b7a43" strokeWidth={0.9 / escala} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={`${1.6 / escala} ${1.1 / escala}`} />
          </svg>
          {marcadores.map(({ cliente, punto }) => {
            const orden = ordenPorCliente.get(cliente.id);
            const esSiguiente = orden === 1;
            const debe = cliente.saldo > 0;
            return (
              <button
                key={cliente.id}
                className={`marcador ${esSiguiente ? 'siguiente' : debe ? 'deudor' : 'cliente'}`}
                style={{
                  left: `${punto.x}%`,
                  top: `${punto.y}%`,
                  width: esSiguiente ? tamMarcador * 1.35 : tamMarcador,
                  height: esSiguiente ? tamMarcador * 1.35 : tamMarcador,
                  fontSize: Math.max(11, (esSiguiente ? 19 : 13) / escala),
                }}
                onClick={(ev) => {
                  ev.stopPropagation();
                  if (!marcando) onCliente(cliente);
                }}
                aria-label={
                  debe
                    ? `${esSiguiente ? 'Siguiente cobro, ' : `Parada ${orden ?? ''}, `}${cliente.nombre}, debe ${fmt(cliente.saldo)}, ${cliente.ubicacionTexto}`
                    : `${cliente.nombre}, sin deuda, ${cliente.ubicacionTexto}`
                }
              >
                {debe ? (orden ?? '$') : '•'}
                {debe && !esSiguiente && (
                  <span className="marcador-monto" style={{ fontSize: Math.max(9, 11 / escala) }}>{fmt(cliente.saldo)}</span>
                )}
                {esSiguiente && (
                  <span className="marcador-monto" style={{ fontSize: Math.max(10, 12 / escala) }}>{fmt(cliente.saldo)}</span>
                )}
              </button>
            );
          })}
          <div
            className="marcador yo"
            style={{ left: `${posicion.x}%`, top: `${posicion.y}%`, width: tamMarcador, height: tamMarcador, fontSize: Math.max(12, 16 / escala) }}
            aria-label="Tu posición en el plano"
            role="img"
          >
            ◎
          </div>
        </div>
      </div>
      <p className="muted" style={{ marginTop: 8 }}>
        {posicion.fuente === 'gps'
          ? `Tu posición viene del GPS${posicion.precisionM ? ` (precisión aprox. ${posicion.precisionM} m)` : ''}; dentro del mercado puede desviarse, ajústala con «Estoy aquí».`
          : 'Tu posición está marcada a mano en el plano. Muévela con «Estoy aquí» cuando avances.'}{' '}
        Arrastra para moverte, pellizca para acercar.
      </p>
    </div>
  );
}

function FormularioCliente({
  datos,
  asociacionInicial,
  pasilloInicial,
  onGuardar,
}: {
  datos: Bootstrap;
  asociacionInicial: string;
  pasilloInicial: string;
  onGuardar: (cuerpo: Record<string, unknown>, etiqueta: string) => Promise<void>;
}) {
  const asociaciones = datos.ubicaciones.asociaciones;
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [asoId, setAsoId] = useState(asociacionInicial);
  const [pasId, setPasId] = useState(pasilloInicial);
  const [bloque, setBloque] = useState('');
  const [local, setLocal] = useState('');
  const [referencia, setReferencia] = useState('');
  const bloques = bloquesDe(asociaciones, asoId, pasId);
  const placa = pidePlaca(asociaciones, asoId, pasId);
  const valido = nombre.trim() && asoId && pasId && (bloques === 0 || bloque);

  return (
    <div>
      <label className="campo">
        <span>Nombre</span>
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre del local o la persona" />
      </label>
      <label className="campo">
        <span>Teléfono (opcional)</span>
        <input type="tel" inputMode="tel" autoComplete="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
      </label>
      <label className="campo">
        <span>Asociación</span>
        <select
          value={asoId}
          onChange={(e) => {
            setAsoId(e.target.value);
            setPasId('');
            setBloque('');
          }}
        >
          <option value="">Elige la asociación…</option>
          {asociaciones.map((a) => (
            <option key={a.id} value={a.id}>
              {a.nombre}
            </option>
          ))}
        </select>
      </label>
      <label className="campo">
        <span>Pasillo / pasaje</span>
        <select
          value={pasId}
          disabled={!asoId}
          onChange={(e) => {
            setPasId(e.target.value);
            setBloque('');
          }}
        >
          <option value="">Elige el pasillo…</option>
          {pasillosDe(asociaciones, asoId).map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre}
            </option>
          ))}
        </select>
      </label>
      {bloques > 0 && (
        <label className="campo">
          <span>Bloque</span>
          <select value={bloque} onChange={(e) => setBloque(e.target.value)}>
            <option value="">Elige el bloque…</option>
            {Array.from({ length: bloques }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                Bloque {i + 1}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="campo">
        <span>{placa ? 'N.º de placa del local (si se ve; este pasaje aún no está numerado en el plano)' : 'N.º de local (si se ve)'}</span>
        <input inputMode="numeric" enterKeyHint="done" value={local} onChange={(e) => setLocal(e.target.value)} placeholder="Ej.: 118" />
      </label>
      <label className="campo">
        <span>Referencia (opcional)</span>
        <input value={referencia} onChange={(e) => setReferencia(e.target.value)} placeholder="Ej.: junto a la entrada" />
      </label>
      <button
        className="btn primario"
        disabled={!valido}
        onClick={() =>
          void onGuardar(
            {
              nombre: nombre.trim(),
              telefono: telefono.trim() || undefined,
              ubicacion: {
                asociacionId: asoId,
                pasilloId: pasId,
                bloque: bloques > 0 ? Number(bloque) : null,
                local: local.trim(),
                referencia: referencia.trim(),
              },
            },
            `Cliente nuevo ${nombre.trim()}`,
          )
        }
      >
        Guardar cliente
      </button>
    </div>
  );
}

type Avisar = (tipo: 'ok' | 'error' | 'info', texto: string) => void;

/**
 * Foto del teléfono lista para guardar en ContabFlow: se comprime en el
 * propio teléfono (máx. 800 px, JPEG) para que pese poco, entre en la cola
 * offline y se vea sin señal desde la caché. El QR se conserva en PNG para
 * que siga escaneable. El servidor valida tipo real y tamaño otra vez.
 */
async function imagenArchivo(file: File, esQr: boolean): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new Error('La imagen debe ser JPG, PNG o WebP.');
  }
  const original = await new Promise<string>((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => resolve(String(lector.result));
    lector.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    lector.readAsDataURL(file);
  });
  if (file.size <= 300 * 1024) return original;
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    i.src = original;
  });
  const max = esQr ? 1000 : 800;
  const escala = Math.min(1, max / Math.max(img.width, img.height));
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.max(1, Math.round(img.width * escala));
  lienzo.height = Math.max(1, Math.round(img.height * escala));
  const ctx = lienzo.getContext('2d');
  if (!ctx) return original;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, lienzo.width, lienzo.height);
  ctx.drawImage(img, 0, 0, lienzo.width, lienzo.height);
  return esQr ? lienzo.toDataURL('image/png') : lienzo.toDataURL('image/jpeg', 0.82);
}

function QrDeuna({
  datos,
  encolar,
  onDatos,
  avisar,
}: {
  datos: Bootstrap;
  encolar: Encolar;
  onDatos: (fn: (d: Bootstrap) => Bootstrap) => void;
  avisar: Avisar;
}) {
  const subir = async (file: File | undefined) => {
    if (!file) return;
    try {
      const imagen = await imagenArchivo(file, true);
      await encolar('/api/ruta/qr-deuna', { fecha: hoyEcuador(), imagen }, 'QR de Deuna de la empresa');
      onDatos((d) => ({ ...d, qrDeuna: imagen }));
    } catch (e) {
      avisar('error', e instanceof Error ? e.message : 'No se pudo subir el QR.');
    }
  };
  return (
    <div className="qr-caja">
      {datos.qrDeuna ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={datos.qrDeuna} alt="Código QR de Deuna para cobrar" />
          <p className="muted">Que el cliente escanee este QR y confirma el pago antes de entregar.</p>
        </>
      ) : (
        <p className="muted">Todavía no hay QR de Deuna guardado para esta empresa. Súbelo una vez y queda en ContabFlow.</p>
      )}
      <label className="subir-foto">
        {datos.qrDeuna ? 'Reemplazar QR de Deuna' : 'Subir código QR de Deuna'}
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => void subir(e.target.files?.[0])} />
      </label>
    </div>
  );
}

type FormaPago = 'efectivo' | 'transferencia' | 'deuna' | 'fiado';

/* Control por voz aprobado por César (2026-12-29): botón Hablar enorme,
   pantalla «Escuchando…» con la frase en vivo, consultas directas y
   registro solo tras la tarjeta «Entendí esto» con Registrar/Cancelar.
   Reconocimiento en español del navegador, gratis en el teléfono; sin
   soporte, mensaje claro y la app sigue usable con toques. */
type ReconocimientoVoz = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function decirVoz(texto: string) {
  try {
    const sintesis = window.speechSynthesis;
    if (!sintesis) return;
    const u = new SpeechSynthesisUtterance(texto);
    u.lang = 'es-EC';
    sintesis.speak(u);
  } catch { /* la respuesta hablada es opcional */ }
}

function ControlVoz({
  datos,
  posicion,
  onConfirmar,
  onDirecto,
  onVenderCliente,
  onCobrarCliente,
  onEmpezarCobrar,
}: {
  datos: Bootstrap;
  posicion: PosicionRecorrido;
  onConfirmar: (comando: ComandoVoz) => void;
  onDirecto: (comando: ComandoVoz) => void;
  onVenderCliente: (cliente: Cliente) => void;
  onCobrarCliente: (clienteId: string) => void;
  onEmpezarCobrar: () => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [escuchando, setEscuchando] = useState(false);
  const [frase, setFrase] = useState('');
  const [comando, setComando] = useState<ComandoVoz | null>(null);
  const [error, setError] = useState('');
  const reconocimiento = useRef<ReconocimientoVoz | null>(null);

  const cerrar = () => {
    reconocimiento.current?.stop();
    setAbierto(false);
    setEscuchando(false);
    setComando(null);
    setFrase('');
    setError('');
  };

  const procesar = (texto: string) => {
    const asociaciones = datos.ubicaciones.asociaciones.filter((a) => a.id !== 'demo-salon');
    const resultado = interpretarVoz(texto, {
      productos: datos.productos,
      clientes: datos.clientes,
      deudores: datos.deudores,
      asociaciones,
      posicion,
    });
    if (resultado.tipo === 'cancelar') { cerrar(); return; }
    if (resultado.tipo === 'corregir') { escuchar(); return; }
    if (
      resultado.tipo === 'pasillo' || resultado.tipo === 'siguiente-local' ||
      resultado.tipo === 'repetir' || resultado.tipo === 'deshacer' ||
      resultado.tipo === 'no-esta' || resultado.tipo === 'saltar' ||
      resultado.tipo === 'siguiente-cobro'
    ) {
      onDirecto(resultado);
      cerrar();
      return;
    }
    setComando(resultado);
  };

  const escuchar = () => {
    setAbierto(true);
    setComando(null);
    setError('');
    setFrase('');
    if (!tieneReconocimientoVoz(window)) {
      setError('Este teléfono no trae reconocimiento de voz en el navegador. La app sigue igual con toques: vender en 3, cobrar en 1.');
      return;
    }
    const w = window as unknown as Record<string, unknown>;
    const Constructor = (w.SpeechRecognition ?? w.webkitSpeechRecognition) as new () => ReconocimientoVoz;
    const rec = new Constructor();
    reconocimiento.current = rec;
    rec.lang = 'es-EC';
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      let texto = '';
      let final = false;
      for (let i = 0; i < e.results.length; i++) {
        texto += e.results[i][0]?.transcript ?? '';
        if (e.results[i].isFinal) final = true;
      }
      setFrase(texto);
      if (final && texto.trim()) {
        setEscuchando(false);
        procesar(texto);
      }
    };
    rec.onerror = (e) => {
      setEscuchando(false);
      setError(
        e.error === 'not-allowed'
          ? 'Falta el permiso de micrófono. Actívalo para esta app y vuelve a tocar Hablar.'
          : e.error === 'no-speech'
            ? 'No se escuchó nada. Acércate el teléfono y toca Hablar otra vez.'
            : 'No se pudo escuchar. Revisa la señal o sigue con toques.',
      );
    };
    rec.onend = () => setEscuchando(false);
    try {
      rec.start();
      setEscuchando(true);
    } catch {
      setError('No se pudo abrir el micrófono. Sigue con toques.');
    }
  };

  const elegirOpcion = (opcion: ComandoVoz) => {
    if (opcion.tipo === 'buscar-cliente' || opcion.tipo === 'cuanto-debe' || requiereConfirmacion(opcion)) {
      setComando(opcion);
    } else {
      onDirecto(opcion);
      cerrar();
    }
  };

  const clienteConsulta =
    comando && (comando.tipo === 'buscar-cliente' || comando.tipo === 'cuanto-debe')
      ? datos.clientes.find((c) => c.id === comando.clienteId) ?? null
      : null;
  const deudorConsulta = clienteConsulta
    ? datos.deudores.find((d) => d.clienteId === clienteConsulta.id) ?? null
    : null;
  const listaDeudores =
    comando?.tipo === 'consulta-deudores'
      ? deudoresDelPasillo(datos.deudores, comando.asociacionId, comando.pasilloId)
      : [];
  const asoConsulta =
    comando?.tipo === 'consulta-deudores'
      ? datos.ubicaciones.asociaciones.find((a) => a.id === comando.asociacionId)
      : null;
  const pasConsulta = asoConsulta?.pasillos.find(
    (p) => comando?.tipo === 'consulta-deudores' && p.id === comando.pasilloId,
  );

  return (
    <>
      <button className="btn-hablar" onClick={escuchar} aria-label="Hablar: control por voz">
        <span className="btn-hablar-circulo" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
        </span>
        Hablar
      </button>
      {abierto && (
        <div className="voz-velo" role="dialog" aria-modal="true" aria-label="Control por voz">
          <div className="voz-panel">
            {error && (
              <>
                <div className="voz-titulo">Control por voz</div>
                <p className="voz-frase">{error}</p>
                <button className="btn primario voz-btn" onClick={cerrar}>Seguir con toques</button>
              </>
            )}
            {!error && escuchando && (
              <>
                <div className="voz-micro pulsante" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="9" y="3" width="6" height="11" rx="3" />
                    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                  </svg>
                </div>
                <div className="voz-titulo">Escuchando…</div>
                <p className="voz-frase">{frase ? `«${frase}»` : 'Di por ejemplo: «Dos jamaicas con dulce fiado a las mochilas»'}</p>
                <p className="muted voz-ejemplos">«Una sábila cobrado» · «Cobró doña Carmen» · «¿Quiénes me deben en este pasillo?»</p>
                <button className="btn suave voz-btn" onClick={cerrar}>Cancelar</button>
              </>
            )}
            {!error && !escuchando && comando?.tipo === 'ambiguo' && (
              <>
                <div className="voz-titulo">{comando.pregunta}</div>
                {comando.opciones.map((opcion) => (
                  <button key={opcion.etiqueta} className="btn primario voz-btn" onClick={() => elegirOpcion(opcion.comando)}>
                    {opcion.etiqueta}
                  </button>
                ))}
                <button className="btn suave voz-btn" onClick={cerrar}>Cancelar</button>
              </>
            )}
            {!error && !escuchando && comando?.tipo === 'venta' && (
              <>
                <div className="voz-titulo">Entendí esto</div>
                <article className="voz-tarjeta">
                  <div className="nombre grande-cobro">
                    {comando.items.map((i) => `${i.cantidad} ${i.nombre}`).join(' · ')}
                  </div>
                  <div className="detalle">
                    {comando.accion === 'fiado' ? 'Fiado' : comando.accion === 'deuna' ? 'Deuna' : comando.accion === 'transferencia' ? 'Transferencia' : 'Cobrado'}
                    {' · '}{comando.clienteNombre}
                  </div>
                  <div className="monto-cobro">{fmt(comando.total)}</div>
                  {comando.requiereTransaccion && (
                    <div className="detalle">Al registrar se abre la hoja de pago para escribir el número de transacción.</div>
                  )}
                </article>
                <button className="btn primario voz-btn" onClick={() => { onConfirmar(comando); decirVoz('Registrado'); cerrar(); }}>
                  Registrar
                </button>
                <button className="btn suave voz-btn" onClick={escuchar}>Corregir hablando</button>
                <button className="btn suave voz-btn" onClick={cerrar}>Cancelar</button>
              </>
            )}
            {!error && !escuchando && comando?.tipo === 'cobro' && (
              <>
                <div className="voz-titulo">Entendí esto</div>
                <article className="voz-tarjeta">
                  <div className="nombre grande-cobro">Cobro a {comando.clienteNombre}</div>
                  <div className="detalle">Debe {fmt(comando.saldo)}{comando.monto === null ? ' · paga todo' : ' · pago parcial'}</div>
                  <div className="monto-cobro">{fmt(comando.monto ?? comando.saldo)}</div>
                </article>
                <button className="btn primario voz-btn" onClick={() => { onConfirmar(comando); decirVoz('Registrado'); cerrar(); }}>
                  Registrar
                </button>
                <button className="btn suave voz-btn" onClick={escuchar}>Corregir hablando</button>
                <button className="btn suave voz-btn" onClick={cerrar}>Cancelar</button>
              </>
            )}
            {!error && !escuchando && comando?.tipo === 'consulta-deudores' && (
              <>
                <div className="voz-titulo">Te deben en {asoConsulta?.nombre} · {pasConsulta?.nombre}</div>
                <p className="voz-frase">
                  {listaDeudores.length} cliente{listaDeudores.length === 1 ? '' : 's'} · total por cobrar{' '}
                  {fmt(listaDeudores.reduce((s, d) => s + d.saldo, 0))}
                  {comando.todosBloques ? ' · todos los bloques' : ''}
                </p>
                <div className="voz-lista">
                  {listaDeudores.length === 0 && <p className="muted">Nadie debe en este pasillo. Todo cobrado.</p>}
                  {listaDeudores.map((d) => (
                    <div key={d.clienteId} className="deudor">
                      <div className="crece">
                        <div className="nombre">{d.clienteNombre}</div>
                        <div className="detalle">{d.ubicacionTexto || 'Sin ubicación'}</div>
                      </div>
                      <span className="saldo">{fmt(d.saldo)}</span>
                      <button className="btn-saltar" onClick={() => { onCobrarCliente(d.clienteId); cerrar(); }}>
                        Cobrar
                      </button>
                    </div>
                  ))}
                </div>
                {listaDeudores.length > 0 && (
                  <button className="btn primario voz-btn" onClick={() => { onEmpezarCobrar(); cerrar(); }}>
                    Empezar a cobrar
                  </button>
                )}
                <button className="btn suave voz-btn" onClick={cerrar}>Cerrar</button>
              </>
            )}
            {!error && !escuchando && clienteConsulta && (
              <>
                <div className="voz-titulo">{clienteConsulta.nombre}</div>
                <article className="voz-tarjeta">
                  <div className="detalle">{clienteConsulta.ubicacionTexto || 'Sin ubicación del local'}</div>
                  <div className="monto-cobro">{fmt(deudorConsulta?.saldo ?? clienteConsulta.saldo)}</div>
                  <div className="detalle">
                    {(deudorConsulta?.saldo ?? clienteConsulta.saldo) > 0 ? 'Eso te debe.' : 'No te debe nada.'}
                  </div>
                  {deudorConsulta?.facturas.map((f) => (
                    <div key={f.facturaId} className="detalle-fiado">
                      {f.detalle ? `${f.detalle} · ` : ''}fiado{f.fecha ? ` ${f.fecha}` : ''} · saldo {fmt(f.saldo)}
                    </div>
                  ))}
                </article>
                <button className="btn primario voz-btn" onClick={() => { onVenderCliente(clienteConsulta); cerrar(); }}>
                  Venderle
                </button>
                {(deudorConsulta?.saldo ?? 0) > 0 && (
                  <button className="btn aviso voz-btn" onClick={() => { onCobrarCliente(clienteConsulta.id); cerrar(); }}>
                    Cobrarle
                  </button>
                )}
                <button className="btn suave voz-btn" onClick={cerrar}>Cerrar</button>
              </>
            )}
            {!error && !escuchando && comando?.tipo === 'cuanto-llevo' && (
              <>
                <div className="voz-titulo">Lo que llevas</div>
                <p className="voz-frase">{resumenLlevo(datos.cargaDia.items)}</p>
                <button className="btn primario voz-btn" onClick={cerrar}>Cerrar</button>
              </>
            )}
            {!error && !escuchando && comando?.tipo === 'cuanto-deben' && (
              <>
                <div className="voz-titulo">Total por cobrar</div>
                <div className="monto-cobro">{fmt(datos.deudores.reduce((s, d) => s + d.saldo, 0))}</div>
                <p className="voz-frase">{datos.deudores.length} cliente{datos.deudores.length === 1 ? '' : 's'} con deuda en el mercado.</p>
                <button className="btn primario voz-btn" onClick={() => { onEmpezarCobrar(); cerrar(); }}>
                  Empezar a cobrar
                </button>
                <button className="btn suave voz-btn" onClick={cerrar}>Cerrar</button>
              </>
            )}
            {!error && !escuchando && comando?.tipo === 'no-entendido' && (
              <>
                <div className="voz-titulo">No entendí eso</div>
                <p className="voz-frase">
                  {frase ? `Escuché «${frase}». ` : ''}Prueba: «Dos jamaicas con dulce fiado a las mochilas»,
                  «Una sábila cobrado», «Cobró doña Carmen» o «Búscame distribuidora Lourdes».
                  Si es fiado, di también el cliente.
                </p>
                <button className="btn primario voz-btn" onClick={escuchar}>Hablar otra vez</button>
                <button className="btn suave voz-btn" onClick={cerrar}>Seguir con toques</button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function TabVender({
  datos,
  clienteInicial,
  encolar,
  esRestaurante,
  onDatos,
  avisar,
  posRecorrido,
  onPosRecorrido,
  onDeshacerVenta,
  onIrCobrar,
}: {
  datos: Bootstrap;
  clienteInicial: Cliente | null;
  encolar: Encolar;
  esRestaurante: boolean;
  onDatos: (fn: (d: Bootstrap) => Bootstrap) => void;
  avisar: Avisar;
  posRecorrido: PosicionRecorrido | null;
  onPosRecorrido: (pos: PosicionRecorrido) => void;
  onDeshacerVenta: (uuid: string, etiqueta: string) => Promise<void>;
  onIrCobrar: () => void;
}) {
  const [cantidades, setCantidades] = useState<Record<string, number>>({});
  const [clienteId, setClienteId] = useState<string>(clienteInicial?.id ?? '');
  useEffect(() => {
    if (clienteInicial) setClienteId(clienteInicial.id);
  }, [clienteInicial]);
  const [busqueda, setBusqueda] = useState('');
  const [busquedaPlato, setBusquedaPlato] = useState('');
  const [busquedaLocal, setBusquedaLocal] = useState('');
  const [pagando, setPagando] = useState(false);
  const [forma, setForma] = useState<FormaPago>('efectivo');
  const [entrega, setEntrega] = useState('');
  const [pagaParte, setPagaParte] = useState(false);
  const [banco, setBanco] = useState('');
  const [transaccion, setTransaccion] = useState('');
  const [nuevoCliente, setNuevoCliente] = useState(false);
  const [ncNombre, setNcNombre] = useState('');
  const [ncAso, setNcAso] = useState('');
  const [ncPas, setNcPas] = useState('');
  const [ncBloque, setNcBloque] = useState('');
  const [ncLocal, setNcLocal] = useState('');
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [mostrarSinStock, setMostrarSinStock] = useMostrarSinStock();
  /* Recorrido: pasillo donde está → producto → Cobrado/Fiado. */
  const [vista, setVista] = useState<'pasillo' | 'producto'>('pasillo');
  const [esPaso, setEsPaso] = useState(false);
  const [pendienteNuevo, setPendienteNuevo] = useState<{ id: string; nombre: string; local: string; fuera?: boolean; referencia?: string } | null>(null);
  const [nuevoAbierto, setNuevoAbierto] = useState(false);
  const [nuevoNombre, setNuevoNombre] = useState('');
  const [nuevoLocal, setNuevoLocal] = useState('');
  const [nuevoFuera, setNuevoFuera] = useState(false);
  const [nuevoReferencia, setNuevoReferencia] = useState('');
  const [fueraVuelta, setFueraVuelta] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    try {
      const sal = JSON.parse(localStorage.getItem(`ruta-vuelta-${hoyEcuador()}`) ?? '[]') as string[];
      if (Array.isArray(sal)) setFueraVuelta(new Set(sal));
    } catch { /* sin almacenamiento: vuelta en memoria */ }
  }, []);
  const guardarFueraVuelta = useCallback((next: ReadonlySet<string>) => {
    setFueraVuelta(next);
    try { localStorage.setItem(`ruta-vuelta-${hoyEcuador()}`, JSON.stringify([...next])); } catch { /* memoria */ }
  }, []);
  type RegistroVenta = {
    uuid: string;
    etiqueta: string;
    tipo: TipoVenta;
    total: number;
    deuda: number;
    clienteId: string;
    clienteNombre: string;
    nuevoClienteId: string;
    items: ItemVentaRapida[];
    cantidades: Record<string, number>;
  };
  const [ultimoRegistro, setUltimoRegistro] = useState<RegistroVenta | null>(null);
  const [ultimaVenta, setUltimaVenta] = useState<RegistroVenta | null>(null);
  useEffect(() => {
    if (!ultimoRegistro) return;
    const t = setTimeout(() => setUltimoRegistro(null), 15000);
    return () => clearTimeout(t);
  }, [ultimoRegistro]);
  const toqueX = useRef<number | null>(null);

  const asociaciones = datos.ubicaciones.asociaciones.filter((a) => a.id !== 'demo-salon');
  const posicion = posicionInicial(parsePosicionRecorrido(posRecorrido, asociaciones), asociaciones);
  const asoActual = asociaciones.find((a) => a.id === posicion.asociacionId);
  const pasActual = asoActual?.pasillos.find((p) => p.id === posicion.pasilloId);
  const locales = clientesDelPasillo(datos.clientes, posicion, fueraVuelta);
  const siguiente = locales[0] ?? null;
  const llevo = franjaLlevo(datos.cargaDia.items);

  const lineas = datos.productos
    .map((p) => ({ productoId: p.id, nombre: p.nombre, precio: p.precio, cantidad: cantidades[p.id] ?? 0, tarifaIva: p.tarifaIva }))
    .filter((l) => l.cantidad > 0);
  const total = totalVenta(lineas);
  const tipo: TipoVenta = forma === 'fiado' ? 'fiado' : pagaParte ? 'parcial' : 'contado';
  const metodo: MetodoPago = forma === 'fiado' ? 'efectivo' : forma;
  const resumen = resumenVenta({
    lineas,
    tipo,
    metodo,
    clienteId: clienteId || (nuevoCliente || pendienteNuevo ? 'nuevo' : null),
    entrega: Number(entrega.replace(',', '.')) || 0,
  });
  const cliente = datos.clientes.find((c) => c.id === clienteId) ?? null;
  const nombreCliente = pendienteNuevo?.nombre ?? cliente?.nombre ?? '';
  const filtrados = datos.clientes.filter((c) =>
    `${c.nombre} ${c.ubicacionTexto}`.toLowerCase().includes(busqueda.trim().toLowerCase()),
  );
  const localesBuscados = busquedaLocal.trim()
    ? datos.clientes.filter((c) =>
        `${c.nombre} ${c.ubicacionTexto}`.toLowerCase().includes(busquedaLocal.trim().toLowerCase()),
      ).slice(0, 8)
    : [];
  const visibles = productosVisibles(datos.productos, {
    mostrarSinStock,
    cargaDia: datos.cargaDia.items,
    cantidades,
  });
  const ocultosSinStock = contarSinStock(datos.productos, datos.cargaDia.items);
  const platos = visibles.filter((p) =>
    p.nombre.toLowerCase().includes(busquedaPlato.trim().toLowerCase()),
  );
  const asociacionesFiado = asociaciones;
  const bloquesNc = bloquesDe(datos.ubicaciones.asociaciones, ncAso, ncPas);
  const nuevoValido = Boolean(
    ncNombre.trim() && ncAso && ncPas && (bloquesNc === 0 || ncBloque),
  );
  const necesitaCliente = resumen.deuda > 0;
  const clienteConUbicacion = Boolean(
    cliente?.ubicacion?.asociacionId && cliente?.ubicacion?.pasilloId,
  );
  const errorPago =
    lineas.length === 0
      ? 'Elige al menos un plato.'
      : necesitaCliente && nuevoCliente && !nuevoValido
        ? 'El fiado necesita nombre y ubicación del local (asociación y pasillo).'
        : necesitaCliente && !nuevoCliente && !pendienteNuevo && !cliente
          ? 'El fiado necesita un cliente del local: búscalo o créalo con su ubicación.'
          : necesitaCliente && esRestaurante && !nuevoCliente && cliente && !clienteConUbicacion
            ? `${cliente.nombre} no tiene ubicación del local guardada. Elige otro cliente o créalo con su asociación y pasillo.`
            : forma !== 'efectivo' && forma !== 'fiado' && resumen.pagado > 0 && !transaccion.trim()
              ? 'Escribe el número de transacción.'
              : forma === 'transferencia' && resumen.pagado > 0 && !banco.trim()
                ? 'Escribe el banco.'
                : resumen.error;

  const fijarCantidad = (id: string, n: number) =>
    setCantidades((c) => ({ ...c, [id]: Math.max(0, n) }));

  const abrirLocal = (c: Cliente) => {
    setClienteId(c.id);
    setPendienteNuevo(null);
    setEsPaso(false);
    setBusquedaLocal('');
    setVista('producto');
  };

  const registrarVenta = async (args: {
    tipoVenta: TipoVenta;
    metodoPago: MetodoPago;
    pagado: number;
    deuda: number;
    bancoPago?: string;
    numeroTx?: string;
    /* Venta confirmada por voz: cantidades y cliente ya entendidos. */
    directa?: { cantidades: Record<string, number>; clienteId: string | null };
  }) => {
    const cantidadesUso = args.directa?.cantidades ?? cantidades;
    const lineasUso = datos.productos
      .map((prod) => ({ productoId: prod.id, nombre: prod.nombre, precio: prod.precio, cantidad: cantidadesUso[prod.id] ?? 0, tarifaIva: prod.tarifaIva }))
      .filter((l) => l.cantidad > 0);
    const totalUso = totalVenta(lineasUso);
    const clienteUso = args.directa
      ? datos.clientes.find((c) => c.id === args.directa?.clienteId) ?? null
      : cliente;
    if (lineasUso.length === 0) return;
    /* Cliente nuevo del recorrido: solo nombre, ubicación puesta por el
       pasillo donde está parada y número de local opcional si se ve. */
    const nuevoRecorrido = pendienteNuevo
      ? {
          id: pendienteNuevo.id,
          nombre: pendienteNuevo.nombre,
          ubicacion: pendienteNuevo.fuera
            ? { asociacionId: '', pasilloId: '', bloque: null, local: '', referencia: (pendienteNuevo.referencia ?? '').trim(), fueraMayorista: true }
            : {
                asociacionId: posicion.asociacionId,
                pasilloId: posicion.pasilloId,
                bloque: null,
                local: pendienteNuevo.local.trim(),
                referencia: '',
              },
        }
      : null;
    const nuevoHoja = nuevoCliente
      ? {
          id: crypto.randomUUID(),
          nombre: ncNombre.trim(),
          ubicacion: {
            asociacionId: ncAso,
            pasilloId: ncPas,
            bloque: bloquesNc > 0 ? Number(ncBloque) : null,
            local: ncLocal.trim(),
            referencia: '',
          },
        }
      : null;
    const nuevo = nuevoRecorrido ?? nuevoHoja;
    /* Cliente existente sin ubicación + fiado: se completa con el pasillo
       actual en la misma operación, sin formulario. */
    const completarUbicacion =
      !nuevo && clienteUso && !(clienteUso.ubicacion?.asociacionId && clienteUso.ubicacion?.pasilloId) && args.deuda > 0 && !esRestaurante
        ? {
            id: clienteUso.id,
            nombre: clienteUso.nombre,
            ubicacion: {
              asociacionId: posicion.asociacionId,
              pasilloId: posicion.pasilloId,
              bloque: null,
              local: '',
              referencia: '',
            },
          }
        : null;
    const conUbicacion = nuevo ?? completarUbicacion;
    const idCliente = nuevo?.id ?? clienteUso?.id ?? (args.directa ? '' : clienteId);
    const etiquetaCliente = nuevo?.nombre ?? clienteUso?.nombre ?? 'cliente de paso';
    const etiqueta = `Venta ${fmt(totalUso)} · ${etiquetaCliente}`;
    const op = await encolar(
      '/api/ruta/ventas',
      {
        fecha: hoyEcuador(),
        cliente_id: idCliente || undefined,
        ...(conUbicacion
          ? { cliente_nuevo: { nombre: conUbicacion.nombre, ubicacion: conUbicacion.ubicacion } }
          : {}),
        tipo: args.tipoVenta,
        pagado: args.tipoVenta === 'fiado' ? 0 : args.pagado,
        metodo_pago: args.metodoPago,
        banco: args.bancoPago || undefined,
        numero_transaccion: args.numeroTx || undefined,
        items: lineasUso.map((l) => ({
          productoId: l.productoId,
          cantidad: l.cantidad,
          precioUnitario: l.precio,
          tarifaIva: l.tarifaIva,
        })),
      },
      etiqueta,
    );
    const aso = datos.ubicaciones.asociaciones.find((a) => a.id === conUbicacion?.ubicacion.asociacionId);
    const pas = aso?.pasillos.find((p) => p.id === conUbicacion?.ubicacion.pasilloId);
    const cantidadesVenta = { ...cantidadesUso };
    onDatos((d) => ({
      ...d,
      /* Descuento local: si un producto llega a 0 sale de la lista al volver,
         también con la venta en cola offline. El servidor manda al sincronizar. */
      productos: d.productos.map((p) => {
        const vendido = cantidadesVenta[p.id] ?? 0;
        return vendido > 0 ? { ...p, stock: Math.max(0, p.stock - vendido) } : p;
      }),
      cargaDia: {
        ...d.cargaDia,
        items: d.cargaDia.items.map((i) => {
          const vendido = cantidadesVenta[i.productoId] ?? 0;
          return vendido > 0
            ? { ...i, vendido: i.vendido + vendido, restante: Math.max(0, i.restante - vendido) }
            : i;
        }),
      },
      clientes: nuevo
        ? [
            ...d.clientes,
            {
              id: nuevo.id,
              nombre: nuevo.nombre,
              identificacion: '',
              email: '',
              telefono: '',
              direccion: '',
              ubicacion: nuevo.ubicacion,
              ubicacionTexto: [aso?.nombre, pas?.nombre, nuevo.ubicacion.local ? `Local ${nuevo.ubicacion.local}` : ''].filter(Boolean).join(' · '),
              saldo: args.deuda,
            },
          ]
        : d.clientes.map((c) =>
            c.id === idCliente && args.deuda > 0 ? { ...c, saldo: Math.round((c.saldo + args.deuda) * 100) / 100 } : c,
          ),
    }));
    const registro: RegistroVenta = {
      uuid: op?.uuid ?? '',
      etiqueta,
      tipo: args.tipoVenta,
      total: totalUso,
      deuda: args.deuda,
      clienteId: idCliente,
      clienteNombre: etiquetaCliente,
      nuevoClienteId: nuevo?.id ?? '',
      items: lineasUso.map((l) => ({ productoId: l.productoId, nombre: l.nombre, cantidad: l.cantidad })),
      cantidades: cantidadesVenta,
    };
    setUltimoRegistro(registro);
    setUltimaVenta(registro);
    if (idCliente) guardarFueraVuelta(new Set([...fueraVuelta, idCliente]));
    setCantidades({});
    setEntrega('');
    setTransaccion('');
    setPagaParte(false);
    setNuevoCliente(false);
    setNcNombre('');
    setNcLocal('');
    setPendienteNuevo(null);
    setPagando(false);
    setVista('pasillo');
  };

  const registrar = () =>
    registrarVenta({
      tipoVenta: tipo,
      metodoPago: metodo,
      pagado: resumen.pagado,
      deuda: resumen.deuda,
      bancoPago: forma === 'deuna' ? 'Deuna' : banco.trim(),
      numeroTx: forma === 'transferencia' || forma === 'deuna' ? transaccion.trim() : '',
    });

  /* Toque 3: Cobrado o Fiado, sin pantalla de confirmación. */
  const registrarRapido = (tipoVenta: 'contado' | 'fiado') =>
    registrarVenta({
      tipoVenta,
      metodoPago: 'efectivo',
      pagado: tipoVenta === 'contado' ? total : 0,
      deuda: tipoVenta === 'fiado' ? total : 0,
    });

  const deshacer = async (registro: RegistroVenta) => {
    if (registro.uuid) await onDeshacerVenta(registro.uuid, registro.etiqueta);
    onDatos((d) => ({
      ...d,
      productos: d.productos.map((p) => {
        const vendido = registro.cantidades[p.id] ?? 0;
        return vendido > 0 ? { ...p, stock: p.stock + vendido } : p;
      }),
      cargaDia: {
        ...d.cargaDia,
        items: d.cargaDia.items.map((i) => {
          const vendido = registro.cantidades[i.productoId] ?? 0;
          return vendido > 0
            ? { ...i, vendido: Math.max(0, i.vendido - vendido), restante: i.restante + vendido }
            : i;
        }),
      },
      clientes: d.clientes
        .filter((c) => c.id !== registro.nuevoClienteId)
        .map((c) =>
          c.id === registro.clienteId && registro.deuda > 0
            ? { ...c, saldo: Math.max(0, Math.round((c.saldo - registro.deuda) * 100) / 100) }
            : c,
        ),
    }));
    if (registro.clienteId) {
      const next = new Set(fueraVuelta);
      next.delete(registro.clienteId);
      guardarFueraVuelta(next);
    }
    setUltimoRegistro(null);
  };

  const repetirUltima = () => {
    if (!ultimaVenta) return;
    setCantidades(cantidadesRepetidas(ultimaVenta.items));
    if (siguiente && siguiente.id !== ultimaVenta.clienteId) {
      setClienteId(siguiente.id);
      setPendienteNuevo(null);
      setEsPaso(false);
    } else if (ultimaVenta.clienteId) {
      setClienteId(ultimaVenta.clienteId);
      setEsPaso(false);
    } else {
      setEsPaso(true);
    }
    setVista('producto');
  };

  /* Control por voz: confirmar registra; consultar y recorrer es directo. */
  const registrarAbonoVoz = async (clienteIdVoz: string, monto: number | null) => {
    const deudor = datos.deudores.find((d) => d.clienteId === clienteIdVoz);
    if (!deudor || deudor.saldo <= 0) { avisar('error', 'Ese cliente no tiene deuda por cobrar.'); return; }
    let restante = Math.min(monto ?? deudor.saldo, deudor.saldo);
    const cobrado = restante;
    for (const f of deudor.facturas) {
      if (restante <= 0) break;
      const abono = Math.min(f.saldo, restante);
      await encolar('/api/ruta/abonos',
        { fecha: hoyEcuador(), factura_id: f.facturaId, monto: abono, metodo: 'efectivo' },
        `Abono ${fmt(abono)} · ${deudor.clienteNombre}`);
      restante = Math.round((restante - abono) * 100) / 100;
    }
    onDatos((d) => ({
      ...d,
      clientes: d.clientes.map((c) => c.id === clienteIdVoz
        ? { ...c, saldo: Math.max(0, Math.round((c.saldo - cobrado) * 100) / 100) } : c),
      deudores: d.deudores.map((x) => x.clienteId === clienteIdVoz
        ? { ...x, saldo: Math.max(0, Math.round((x.saldo - cobrado) * 100) / 100),
            facturas: x.facturas.map((f) => ({ ...f, saldo: Math.max(0, Math.round((f.saldo - cobrado) * 100) / 100) })).filter((f) => f.saldo > 0) }
        : x).filter((x) => x.saldo > 0),
    }));
    avisar('ok', `Cobrado ${fmt(cobrado)} a ${deudor.clienteNombre}.`);
  };

  const confirmarVoz = (comando: ComandoVoz) => {
    if (comando.tipo === 'cobro') { void registrarAbonoVoz(comando.clienteId, comando.monto); return; }
    if (comando.tipo !== 'venta') return;
    const cantidadesVoz: Record<string, number> = {};
    for (const i of comando.items) cantidadesVoz[i.productoId] = i.cantidad;
    if (comando.requiereTransaccion) {
      /* Deuna/transferencia: falta el número, se completa en la hoja de pago. */
      setCantidades(cantidadesVoz);
      setClienteId(comando.clienteId ?? '');
      setEsPaso(comando.esPaso);
      setPendienteNuevo(null);
      setForma(comando.accion === 'deuna' ? 'deuna' : 'transferencia');
      setVista('producto');
      setPagando(true);
      return;
    }
    void registrarVenta({
      tipoVenta: comando.accion === 'fiado' ? 'fiado' : 'contado',
      metodoPago: 'efectivo',
      pagado: comando.accion === 'fiado' ? 0 : comando.total,
      deuda: comando.accion === 'fiado' ? comando.total : 0,
      directa: { cantidades: cantidadesVoz, clienteId: comando.clienteId },
    });
  };

  const directoVoz = (comando: ComandoVoz) => {
    if (comando.tipo === 'pasillo') onPosRecorrido({ asociacionId: comando.asociacionId, pasilloId: comando.pasilloId });
    else if (comando.tipo === 'siguiente-local' && siguiente) abrirLocal(siguiente);
    else if (comando.tipo === 'repetir') repetirUltima();
    else if (comando.tipo === 'deshacer' && ultimoRegistro) void deshacer(ultimoRegistro);
    else if ((comando.tipo === 'saltar' || comando.tipo === 'no-esta') && siguiente) {
      guardarFueraVuelta(new Set([...fueraVuelta, siguiente.id]));
    } else if (comando.tipo === 'siguiente-cobro') onIrCobrar();
  };

  const controlVoz = !esRestaurante && (
    <ControlVoz
      datos={datos}
      posicion={posicion}
      onConfirmar={confirmarVoz}
      onDirecto={directoVoz}
      onVenderCliente={abrirLocal}
      onCobrarCliente={() => onIrCobrar()}
      onEmpezarCobrar={onIrCobrar}
    />
  );

  const avisoRegistro = ultimoRegistro && (
    <div className="aviso-registro" role="status">
      <div className="crece">
        <div className="titulo-registro">
          {ultimoRegistro.tipo === 'fiado' ? 'Fiado registrado' : 'Cobrado registrado'} ·{' '}
          {ultimoRegistro.clienteNombre} {fmt(ultimoRegistro.total)}
        </div>
        <div className="detalle">Ya quedó anotado; sigue con el siguiente local.</div>
      </div>
      <button className="btn-deshacer" onClick={() => void deshacer(ultimoRegistro)}>
        Deshacer
      </button>
    </div>
  );

  const seccionPago = (
    <>
      <div className="resumen-pago">
        <span>Total</span>
        <span className="valor">{fmt(total)}</span>
      </div>
      <div className="formas-pago" role="group" aria-label="Forma de pago">
        {(
          [
            ['efectivo', 'Efectivo'],
            ['transferencia', 'Transferencia'],
            ['deuna', 'Deuna'],
            ['fiado', 'Fiado'],
          ] as Array<[FormaPago, string]>
        ).map(([id, etiqueta]) => (
          <button key={id} className={forma === id ? 'activo' : ''} onClick={() => setForma(id)}>
            {etiqueta}
          </button>
        ))}
      </div>

      {forma === 'deuna' && (
        <QrDeuna datos={datos} encolar={encolar} onDatos={onDatos} avisar={avisar} />
      )}
      {forma === 'transferencia' && (
        <label className="campo">
          <span>Banco</span>
          <input value={banco} onChange={(e) => setBanco(e.target.value)} placeholder="Ej.: Banco Guayaquil" />
        </label>
      )}
      {(forma === 'transferencia' || forma === 'deuna') && (
        <>
          <label className="campo">
            <span>Número de transacción</span>
            <input inputMode="numeric" value={transaccion} onChange={(e) => setTransaccion(e.target.value)} />
          </label>
          <p className="muted">Queda «por verificar» hasta conciliar en ContabFlow. Un número repetido se bloquea.</p>
        </>
      )}
      {forma === 'efectivo' && !pagaParte && (
        <label className="campo">
          <span>Con cuánto paga ($)</span>
          <input
            inputMode="decimal"
            enterKeyHint="done"
            value={entrega}
            onChange={(e) => setEntrega(e.target.value)}
            placeholder="0,00"
            style={{ fontSize: 22, fontWeight: 800 }}
          />
        </label>
      )}
      {forma !== 'fiado' && (
        <label className="campo" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <input
            type="checkbox"
            checked={pagaParte}
            onChange={(e) => setPagaParte(e.target.checked)}
            style={{ width: 28, height: 28, flexShrink: 0 }}
          />
          <span style={{ margin: 0 }}>Paga una parte ahora y el resto queda fiado al local</span>
        </label>
      )}
      {pagaParte && forma !== 'fiado' && (
        <label className="campo">
          <span>Cuánto paga ahora ($)</span>
          <input
            inputMode="decimal"
            enterKeyHint="done"
            value={entrega}
            onChange={(e) => setEntrega(e.target.value)}
            placeholder="0,00"
            style={{ fontSize: 22, fontWeight: 800 }}
          />
        </label>
      )}
      {resumen.vuelto > 0 && (
        <div className="resumen-pago">
          <span>Vuelto</span>
          <span className="valor">{fmt(resumen.vuelto)}</span>
        </div>
      )}
      {resumen.deuda > 0 && lineas.length > 0 && (
        <div className="resumen-pago">
          <span>Queda debiendo</span>
          <span className="valor">{fmt(resumen.deuda)}</span>
        </div>
      )}

      {necesitaCliente && (
        <>
          <h3>¿A qué local se le fía?</h3>
          <p className="muted">
            Se deja fiado en el local, igual que en la ruta: sin asociación y pasillo no se
            registra. El número de local es opcional, solo si se ve.
          </p>
          {!nuevoCliente && (
            <>
              <label className="campo buscador">
                <span className="icono-buscar">{IconoBuscar}</span>
                <input
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Buscar por nombre o local…"
                  aria-label="Buscar cliente del local"
                  inputMode="search"
                  enterKeyHint="search"
                />
              </label>
              {busqueda.trim() &&
                filtrados.slice(0, 8).map((c) => (
                  <div key={c.id} className="cliente-fila">
                    <button
                      className="crece"
                      style={{ background: 'none', border: 0, color: 'inherit', textAlign: 'left', padding: 0, minHeight: 52 }}
                      onClick={() => {
                        setClienteId(c.id);
                        setBusqueda('');
                      }}
                    >
                      <div className="nombre">{c.nombre}</div>
                      <div className="detalle">{c.ubicacionTexto || 'Sin ubicación del local'}</div>
                    </button>
                    {c.saldo > 0 && <span className="saldo">Debe {fmt(c.saldo)}</span>}
                  </div>
                ))}
              {cliente && (
                <p className="muted">
                  Fiado a <strong>{cliente.nombre}</strong>
                  {cliente.ubicacionTexto ? ` · ${cliente.ubicacionTexto}` : ' · sin ubicación del local'}
                  {cliente.saldo > 0 ? ` · ya debe ${fmt(cliente.saldo)}` : ''}
                </p>
              )}
              <button className="btn suave" onClick={() => setNuevoCliente(true)}>
                + Cliente nuevo del local
              </button>
            </>
          )}
          {nuevoCliente && (
            <>
              <label className="campo">
                <span>Nombre</span>
                <input value={ncNombre} onChange={(e) => setNcNombre(e.target.value)} placeholder="Nombre del local o la persona" />
              </label>
              <label className="campo">
                <span>Asociación</span>
                <select
                  value={ncAso}
                  onChange={(e) => {
                    setNcAso(e.target.value);
                    setNcPas('');
                    setNcBloque('');
                  }}
                >
                  <option value="">Elige la asociación…</option>
                  {asociacionesFiado.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.nombre}
                    </option>
                  ))}
                </select>
              </label>
              <label className="campo">
                <span>Pasillo / pasaje</span>
                <select
                  value={ncPas}
                  disabled={!ncAso}
                  onChange={(e) => {
                    setNcPas(e.target.value);
                    setNcBloque('');
                  }}
                >
                  <option value="">Elige el pasillo…</option>
                  {pasillosDe(datos.ubicaciones.asociaciones, ncAso).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
                </select>
              </label>
              {bloquesNc > 0 && (
                <label className="campo">
                  <span>Bloque</span>
                  <select value={ncBloque} onChange={(e) => setNcBloque(e.target.value)}>
                    <option value="">Elige el bloque…</option>
                    {Array.from({ length: bloquesNc }, (_, i) => (
                      <option key={i + 1} value={i + 1}>
                        Bloque {i + 1}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="campo">
                <span>
                  {pidePlaca(datos.ubicaciones.asociaciones, ncAso, ncPas)
                    ? 'N.º de placa del local (si se ve; este pasaje aún no está numerado en el plano)'
                    : 'N.º de local (si se ve)'}
                </span>
                <input inputMode="numeric" enterKeyHint="done" value={ncLocal} onChange={(e) => setNcLocal(e.target.value)} placeholder="Ej.: 118" />
              </label>
              <button className="btn suave" onClick={() => setNuevoCliente(false)}>
                Mejor buscar un cliente que ya existe
              </button>
            </>
          )}
        </>
      )}

      {errorPago && lineas.length > 0 && <div className="aviso-caja error">{errorPago}</div>}
      <button className="btn primario" disabled={Boolean(errorPago)} onClick={() => void registrar()}>
        {forma === 'fiado' ? `Dejar fiado ${fmt(total)}` : `Registrar venta ${fmt(total)}`}
      </button>
    </>
  );

  if (!esRestaurante && vista === 'pasillo') {
    return (
      <>
        <section className="tarjeta recorrido">
          <div className="franja-llevo" aria-label="Lo que llevas en tu carga">
            <span className="llevo-titulo">Llevo:</span>
            {llevo.length === 0 ? (
              <span>sin carga registrada hoy</span>
            ) : (
              llevo.map((i) => (
                <span key={i.nombre} className="llevo-item">{i.nombre} <strong>{i.restante}</strong></span>
              ))
            )}
          </div>
          <h2 className="donde-estoy">¿Dónde estoy?</h2>
          <div className="chips" role="tablist" aria-label="Asociación donde estás">
            {asociaciones.map((a) => (
              <button
                key={a.id}
                className={`chip ${posicion.asociacionId === a.id ? 'activo' : ''}`}
                aria-pressed={posicion.asociacionId === a.id}
                onClick={() => onPosRecorrido({ asociacionId: a.id, pasilloId: a.pasillos[0]?.id ?? '' })}
              >
                {a.nombre}
              </button>
            ))}
          </div>
          <div className="pastillas-pasillo" aria-label="Pasillo donde estás">
            {(asoActual?.pasillos ?? []).map((pas) => (
              <button
                key={pas.id}
                className={`pastilla ${posicion.pasilloId === pas.id ? 'activo' : ''}`}
                aria-pressed={posicion.pasilloId === pas.id}
                onClick={() => onPosRecorrido({ asociacionId: posicion.asociacionId, pasilloId: pas.id })}
              >
                {posicion.pasilloId === pas.id ? '✓ ' : ''}{pas.nombre}
              </button>
            ))}
          </div>

          {avisoRegistro}
          {ultimaVenta && (
            <button className="btn repetir" onClick={repetirUltima}>
              Repetir última venta
              <span>Para el local de al lado · {ultimaVenta.items.map((i) => `${i.cantidad} ${i.nombre}`).join(' · ')} · {fmt(ultimaVenta.total)}</span>
            </button>
          )}

          <div className="recorrido-cabecera">
            <span>En tu recorrido · {pasActual?.nombre ?? ''}</span>
            <span>{locales.length} local{locales.length === 1 ? '' : 'es'}</span>
          </div>
          {locales.length === 0 ? (
            <p className="muted">
              No quedan locales por visitar en este pasillo. Cambia de pasillo arriba, registra un
              cliente nuevo o vende a un cliente de paso.
            </p>
          ) : (
            locales.map((c, idx) => (
              <article
                key={c.id}
                className={`tarjeta-local ${idx === 0 ? 'siguiente' : ''}`}
                onTouchStart={(e) => { toqueX.current = e.touches[0].clientX; }}
                onTouchEnd={(e) => {
                  const inicio = toqueX.current;
                  toqueX.current = null;
                  if (inicio !== null && e.changedTouches[0].clientX - inicio < -70) {
                    guardarFueraVuelta(new Set([...fueraVuelta, c.id]));
                  }
                }}
              >
                {idx === 0 && <span className="etiqueta-siguiente-local">SIGUIENTE</span>}
                <span className="orden-local" aria-hidden="true">{idx + 1}</span>
                <div className="crece">
                  <div className="nombre">{c.nombre}</div>
                  {c.saldo > 0 && <div className="debe-rojo">debe {fmt(c.saldo)}</div>}
                  <div className="detalle">{c.ubicacionTexto || `${asoActual?.nombre ?? ''} · ${pasActual?.nombre ?? ''}`}</div>
                </div>
                <div className="acciones-local">
                  <button className="btn-vender-local" onClick={() => abrirLocal(c)} aria-label={`Vender a ${c.nombre}`}>
                    Vender →
                  </button>
                  <button
                    className="btn-saltar"
                    onClick={() => guardarFueraVuelta(new Set([...fueraVuelta, c.id]))}
                    aria-label={`Saltar a ${c.nombre} en esta vuelta`}
                  >
                    Saltar
                  </button>
                </div>
              </article>
            ))
          )}

          <button
            className="btn cliente-paso"
            onClick={() => {
              setEsPaso(true);
              setClienteId('');
              setPendienteNuevo(null);
              setVista('producto');
            }}
          >
            Cliente de paso
            <span>Vender en 2 toques · sin nombre ni formulario</span>
          </button>
          <button className="btn suave" onClick={() => setNuevoAbierto(true)}>
            + Cliente nuevo en este pasillo
          </button>

          <label className="campo buscador">
            <span className="icono-buscar">{IconoBuscar}</span>
            <input
              value={busquedaLocal}
              onChange={(e) => setBusquedaLocal(e.target.value)}
              placeholder="Buscar un local de otro pasillo…"
              aria-label="Buscar un local de otro pasillo"
              inputMode="search"
              enterKeyHint="search"
            />
          </label>
          {localesBuscados.map((c) => (
            <div key={c.id} className="cliente-fila">
              <button
                className="crece"
                style={{ background: 'none', border: 0, color: 'inherit', textAlign: 'left', padding: 0, minHeight: 52 }}
                onClick={() => abrirLocal(c)}
              >
                <div className="nombre">{c.nombre}</div>
                <div className="detalle">{c.ubicacionTexto || 'Sin ubicación'}</div>
              </button>
              {c.saldo > 0 && <span className="saldo">Debe {fmt(c.saldo)}</span>}
            </div>
          ))}

          {datos.deudores.length > 0 && (
            <button className="btn aviso" onClick={onIrCobrar}>
              Segunda vuelta: cobrar ({datos.deudores.length})
            </button>
          )}
        </section>

        {controlVoz}
        {nuevoAbierto && (
          <Hoja titulo="Cliente nuevo en este pasillo" onCerrar={() => setNuevoAbierto(false)}>
            <p className="muted">
              Ubicación ya puesta: {asoActual?.nombre} · {pasActual?.nombre}. Solo falta el nombre.
            </p>
            <label className="campo">
              <span>Nombre del local o la persona</span>
              <input
                value={nuevoNombre}
                onChange={(e) => setNuevoNombre(e.target.value)}
                placeholder="Ej.: Las mochilas"
                autoFocus
              />
            </label>
            <div className="segmentos" role="group" aria-label="Dónde es la venta">
              <button className={!nuevoFuera ? 'activo' : ''} onClick={() => setNuevoFuera(false)}>Dentro del mayorista</button>
              <button className={nuevoFuera ? 'activo' : ''} onClick={() => setNuevoFuera(true)}>Fuera del mayorista</button>
            </div>
            {nuevoFuera ? (
              <label className="campo">
                <span>Referencia para cobrar (barrio, calle o negocio)</span>
                <input value={nuevoReferencia} onChange={(e) => setNuevoReferencia(e.target.value)} placeholder="Ej.: tienda de la esquina" />
              </label>
            ) : (
            <label className="campo">
              <span>N.º de local (si se ve)</span>
              <input
                inputMode="numeric"
                enterKeyHint="done"
                value={nuevoLocal}
                onChange={(e) => setNuevoLocal(e.target.value)}
                placeholder="Opcional"
              />
            </label>
            )}
            <button
              className="btn primario"
              disabled={!nuevoNombre.trim() || (nuevoFuera && !nuevoReferencia.trim())}
              onClick={() => {
                setPendienteNuevo({ id: crypto.randomUUID(), nombre: nuevoNombre.trim(), local: nuevoLocal, fuera: nuevoFuera, referencia: nuevoReferencia });
                setClienteId('');
                setEsPaso(false);
                setNuevoAbierto(false);
                setNuevoNombre('');
                setNuevoLocal('');
                setVista('producto');
              }}
            >
              Venderle
            </button>
          </Hoja>
        )}
      </>
    );
  }

  if (!esRestaurante && vista === 'producto') {
    const puedeFiado = Boolean(nombreCliente);
    return (
      <>
        <section className="tarjeta con-barra recorrido">
          <button className="btn-volver" onClick={() => setVista('pasillo')}>
            ← {asoActual?.nombre} · {pasActual?.nombre}
          </button>
          <div className="venta-local-cabecera">
            <div className="nombre">{esPaso ? 'Cliente de paso' : nombreCliente || 'Venta'}</div>
            <div className="detalle">
              {esPaso
                ? 'Sin nombre ni formulario: producto y Cobrado.'
                : `${asoActual?.nombre ?? ''} · ${pasActual?.nombre ?? ''} · ya quedó puesto, no tienes que escribir nada.`}
            </div>
            {cliente && cliente.saldo > 0 && <div className="debe-rojo">ya debe {fmt(cliente.saldo)}</div>}
          </div>
          <InterruptorSinStock mostrar={mostrarSinStock} ocultos={ocultosSinStock} onCambiar={setMostrarSinStock} />
          {datos.productos.length === 0 ? (
            <p className="muted">No hay productos cargados en ContabFlow para esta empresa.</p>
          ) : visibles.length === 0 ? (
            <p className="muted">No queda ningún producto con stock. Activa «Mostrar sin stock» para ver el inventario completo.</p>
          ) : (
            visibles.map((prod) => {
              const n = cantidades[prod.id] ?? 0;
              const llevoN = stockDisponible(prod, datos.cargaDia.items);
              return (
                <article key={prod.id} className={`tarjeta-producto ${n > 0 ? 'elegido' : ''}`}>
                  <button
                    className="producto-tocar crece"
                    onClick={() => fijarCantidad(prod.id, n === 0 ? 1 : n)}
                    aria-label={`Elegir ${prod.nombre}`}
                  >
                    {prod.foto ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className="producto-foto" src={prod.foto} alt="" loading="lazy" />
                    ) : (
                      <span className="producto-inicial" aria-hidden="true">
                        {prod.nombre.trim().charAt(0).toUpperCase() || 'P'}
                      </span>
                    )}
                    <span className="crece">
                      <span className="nombre">{prod.nombre}</span>
                      <span className="detalle">{fmt(prod.precio)} c/u · llevo {llevoN}</span>
                    </span>
                    {n > 0 && <span className="producto-total">{fmt(prod.precio * n)}</span>}
                  </button>
                  <div className="cantidades-rapidas" role="group" aria-label={`Cantidad de ${prod.nombre}`}>
                    {[1, 2, 3].map((k) => (
                      <button
                        key={k}
                        className={n === k ? 'activo' : ''}
                        aria-label={`${k} × ${prod.nombre}`}
                        aria-pressed={n === k}
                        onClick={() => fijarCantidad(prod.id, n === k ? 0 : k)}
                      >
                        {k}
                      </button>
                    ))}
                    <button aria-label={`Uno más de ${prod.nombre}`} onClick={() => fijarCantidad(prod.id, n + 1)}>
                      +
                    </button>
                    {n > 0 && (
                      <button className="menos" aria-label={`Quitar uno de ${prod.nombre}`} onClick={() => fijarCantidad(prod.id, n - 1)}>
                        −
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
          {lineas.length === 0 && <p className="muted">Toca un producto: cantidad 1 por defecto.</p>}
          <button className="btn-otra-forma" disabled={lineas.length === 0} onClick={() => setPagando(true)}>
            Otra forma de pago: Deuna, transferencia o paga una parte
          </button>
        </section>
        <div className="barra-accion barra-cobrado-fiado">
          <div className="resumen">
            <div className="etiqueta">Total</div>
            <div className="valor">{fmt(total)}</div>
          </div>
          <button className="btn primario" disabled={lineas.length === 0} onClick={() => void registrarRapido('contado')}>
            ✓ Cobrado
          </button>
          <button
            className="btn aviso"
            disabled={lineas.length === 0 || !puedeFiado}
            onClick={() => void registrarRapido('fiado')}
            aria-label={puedeFiado ? `Dejar fiado ${fmt(total)}` : 'El fiado necesita un local identificado'}
          >
            Fiado
          </button>
        </div>
        {controlVoz}
        {pagando && (
          <Hoja titulo="Cobrar" onCerrar={() => setPagando(false)}>
            {seccionPago}
          </Hoja>
        )}
      </>
    );
  }

  return (
    <>
      <section className="tarjeta con-barra">
        {avisoRegistro}
        {ultimaVenta && (
          <button className="btn repetir" onClick={repetirUltima}>
            Repetir última venta
            <span>{ultimaVenta.items.map((i) => `${i.cantidad} ${i.nombre}`).join(' · ')} · {fmt(ultimaVenta.total)}</span>
          </button>
        )}
        <div className="platos-cabecera">
          <h2>Platos del día · Salón</h2>
          <button className="btn-plato-nuevo" onClick={() => setMenuAbierto(true)}>
            + Plato nuevo
          </button>
        </div>
        <label className="campo buscador">
          <span className="icono-buscar">{IconoBuscar}</span>
          <input
            value={busquedaPlato}
            onChange={(e) => setBusquedaPlato(e.target.value)}
            placeholder="Buscar plato…"
            aria-label="Buscar plato"
            inputMode="search"
            enterKeyHint="search"
          />
        </label>
        <InterruptorSinStock mostrar={mostrarSinStock} ocultos={ocultosSinStock} onCambiar={setMostrarSinStock} />
        {platos.length === 0 ? (
          <p className="muted">
            {datos.productos.length === 0
              ? 'Todavía no hay platos. Toca «+ Plato nuevo» para cargar el primero con su foto y precio.'
              : visibles.length === 0
                ? 'No queda ningún plato con stock. Activa «Mostrar sin stock» para verlos todos.'
                : 'Ningún plato coincide con la búsqueda.'}
          </p>
        ) : (
          <div className="platos">
            {platos.map((prod) => {
              const n = cantidades[prod.id] ?? 0;
              return (
                <article key={prod.id} className={`plato ${n > 0 ? 'elegido' : ''}`}>
                  <div className="foto">
                    {prod.foto ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={prod.foto} alt={prod.nombre} loading="lazy" />
                    ) : (
                      <div className="sin-foto" aria-hidden="true">
                        {prod.nombre.trim().charAt(0).toUpperCase() || 'P'}
                      </div>
                    )}
                    {n > 0 && <span className="elegido-pill">✓ {n} elegido{n > 1 ? 's' : ''}</span>}
                  </div>
                  <div className="cuerpo">
                    <div className="nombre">{prod.nombre}</div>
                    <div className="precio">{fmt(prod.precio)}</div>
                    <div className="detalle">quedan {prod.stock}</div>
                    <div className="cantidades" role="group" aria-label={`Cantidad de ${prod.nombre}`}>
                      {[1, 2, 3].map((k) => (
                        <button
                          key={k}
                          className={n === k ? 'activo' : ''}
                          aria-label={`${k} × ${prod.nombre}`}
                          aria-pressed={n === k}
                          onClick={() => fijarCantidad(prod.id, n === k ? 0 : k)}
                        >
                          {k}
                        </button>
                      ))}
                      <button
                        aria-label={`Uno más de ${prod.nombre}`}
                        onClick={() => fijarCantidad(prod.id, n + 1)}
                      >
                        +
                      </button>
                      {n > 0 && (
                        <button
                          className="menos"
                          aria-label={`Quitar uno de ${prod.nombre}`}
                          onClick={() => fijarCantidad(prod.id, n - 1)}
                        >
                          −
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <div className="barra-accion">
        <div className="resumen">
          <div className="etiqueta">
            Total{lineas.length > 0 ? ` · ${lineas.reduce((s, l) => s + l.cantidad, 0)} plato(s)` : ''}
          </div>
          <div className="valor">{fmt(total)}</div>
        </div>
        <button className="btn primario" disabled={lineas.length === 0} onClick={() => setPagando(true)}>
          Cobrar
        </button>
      </div>

      {pagando && (
        <Hoja titulo="Cobrar" onCerrar={() => setPagando(false)}>
          {seccionPago}
        </Hoja>
      )}
      {menuAbierto && (
        <FormularioMenu
          encolar={encolar}
          onDatos={onDatos}
          avisar={avisar}
          onCerrar={() => setMenuAbierto(false)}
        />
      )}
    </>
  );
}

function FormularioMenu({
  encolar,
  onDatos,
  avisar,
  onCerrar,
}: {
  encolar: Encolar;
  onDatos: (fn: (d: Bootstrap) => Bootstrap) => void;
  avisar: Avisar;
  onCerrar: () => void;
}) {
  const [nombre, setNombre] = useState('');
  const [precio, setPrecio] = useState('');
  const [stock, setStock] = useState('50');
  const [foto, setFoto] = useState('');
  const precioNum = Number(precio.replace(',', '.')) || 0;
  const valido = Boolean(nombre.trim() && precioNum > 0);

  const elegirFoto = async (file: File | undefined) => {
    if (!file) return;
    try {
      setFoto(await imagenArchivo(file, false));
    } catch (e) {
      avisar('error', e instanceof Error ? e.message : 'No se pudo leer la foto.');
    }
  };

  const guardar = async () => {
    const productoId = crypto.randomUUID();
    const stockNum = Math.max(0, Math.round(Number(stock) || 0));
    await encolar(
      '/api/ruta/productos',
      {
        fecha: hoyEcuador(),
        producto_id: productoId,
        nombre: nombre.trim(),
        precio: precioNum,
        stock: stockNum,
        tarifaIva: 15,
        categoria: 'Menú',
        foto: foto || undefined,
      },
      `Plato nuevo ${nombre.trim()} ${fmt(precioNum)}`,
    );
    const nuevo: Producto = {
      id: productoId,
      codigo: '',
      nombre: nombre.trim(),
      precio: precioNum,
      stock: stockNum,
      unidad: 'unidad',
      tarifaIva: 15,
      tipo: 'producto',
      foto: foto || null,
    };
    onDatos((d) => ({ ...d, productos: [...d.productos, nuevo].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')) }));
    onCerrar();
  };

  return (
    <Hoja titulo="Plato nuevo del menú" onCerrar={onCerrar}>
      <label className="campo">
        <span>Nombre del plato</span>
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej.: Seco de chivo" />
      </label>
      {foto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="foto-previa" src={foto} alt="Foto del plato" />
      ) : null}
      <label className="subir-foto">
        {foto ? 'Cambiar foto del plato' : 'Subir foto del plato'}
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => void elegirFoto(e.target.files?.[0])} />
      </label>
      <label className="campo">
        <span>Precio ($)</span>
        <input
          inputMode="decimal"
          enterKeyHint="done"
          value={precio}
          onChange={(e) => setPrecio(e.target.value)}
          placeholder="0,00"
          style={{ fontSize: 22, fontWeight: 800 }}
        />
      </label>
      <label className="campo">
        <span>Cuántos hay hoy (stock)</span>
        <input inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value)} />
      </label>
      <button className="btn primario" disabled={!valido} onClick={() => void guardar()}>
        Guardar plato
      </button>
      <p className="muted">Queda guardado en ContabFlow y aparece de inmediato en Platos del día.</p>
    </Hoja>
  );
}

function TabCobrar({
  datos,
  encolar,
  clienteInicialId,
  posicion,
  saltados,
  onSaltar,
  onReactivar,
  onCobrado,
  onDatos,
  avisar,
  posRecorrido,
  onPosRecorrido,
  onVerMapa,
  onVenderCliente,
}: {
  datos: Bootstrap;
  encolar: Encolar;
  clienteInicialId: string;
  posicion: PosicionUsuaria;
  saltados: ReadonlySet<string>;
  onSaltar: (clienteId: string) => void;
  onReactivar: (clienteId: string) => void;
  onCobrado: (punto: Punto | null) => void;
  onDatos: (fn: (d: Bootstrap) => Bootstrap) => void;
  avisar: Avisar;
  posRecorrido: PosicionRecorrido | null;
  onPosRecorrido: (pos: PosicionRecorrido) => void;
  onVerMapa: () => void;
  onVenderCliente: (cliente: Cliente) => void;
}) {
  const [deudor, setDeudor] = useState<Deudor | null>(null);
  const [facturaId, setFacturaId] = useState('');
  const [monto, setMonto] = useState('');
  const [metodo, setMetodo] = useState<MetodoPago>('efectivo');
  const [banco, setBanco] = useState('');
  const [transaccion, setTransaccion] = useState('');
  const [cobrando, setCobrando] = useState(false);

  const abrir = useCallback((d: Deudor) => {
    setDeudor(d);
    setFacturaId(d.facturas[0]?.facturaId ?? '');
    setMonto(String(d.facturas[0]?.saldo ?? ''));
    setMetodo('efectivo');
    setTransaccion('');
  }, []);

  /* Al llegar desde «Cobrarle» en el mapa, abrir directo a ese cliente. */
  useEffect(() => {
    if (!clienteInicialId) return;
    const d = datos.deudores.find((x) => x.clienteId === clienteInicialId);
    if (d) abrir(d);
    // Solo al cambiar el cliente pedido, no en cada refresco de datos.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clienteInicialId]);

  const factura = deudor?.facturas.find((f) => f.facturaId === facturaId) ?? deudor?.facturas[0] ?? null;
  const montoNum = Number(monto.replace(',', '.')) || 0;
  const error = factura
    ? validarAbono({
        saldo: factura.saldo,
        monto: montoNum,
        metodo,
        banco: metodo === 'deuna' ? 'Deuna' : banco,
        numeroTransaccion: transaccion,
      })
    : null;
  const totalPorCobrar = datos.deudores.reduce((sum, d) => sum + d.saldo, 0);
  const asociaciones = datos.ubicaciones.asociaciones.filter((a) => a.id !== 'demo-salon');
  const pos = posicionInicial(parsePosicionRecorrido(posRecorrido, asociaciones), asociaciones);
  const asoActual = asociaciones.find((a) => a.id === pos.asociacionId);
  const pasActual = asoActual?.pasillos.find((p) => p.id === pos.pasilloId);
  /* Segunda vuelta: primero el pasillo donde está; el mapa es solo apoyo. */
  const { ordenados, quedanEnPasillo } = ordenarCobros(datos.deudores, pos, saltados);
  const siguienteCobro = ordenados[0] ?? null;
  const resto = ordenados.slice(1);
  const saltadosHoy = datos.deudores.filter((d) => saltados.has(d.clienteId) && d.saldo > 0);
  const paradas = useMemo(
    () => rutaCobro({ deudores: datos.deudores, catalogo: datos.ubicaciones.asociaciones, posicion, saltados }),
    [datos.deudores, datos.ubicaciones.asociaciones, posicion, saltados],
  );

  const descontarLocal = (clienteId: string, montoCobrado: number, facturaCobradaId?: string) => {
    onDatos((d) => ({
      ...d,
      clientes: d.clientes.map((c) =>
        c.id === clienteId
          ? { ...c, saldo: Math.max(0, Math.round((c.saldo - montoCobrado) * 100) / 100) }
          : c,
      ),
      deudores: d.deudores
        .map((x) => {
          if (x.clienteId !== clienteId) return x;
          const facturas = x.facturas
            .map((f) =>
              !facturaCobradaId || f.facturaId === facturaCobradaId
                ? { ...f, saldo: Math.max(0, Math.round((f.saldo - montoCobrado) * 100) / 100) }
                : f,
            )
            .filter((f) => f.saldo > 0);
          return {
            ...x,
            saldo: Math.max(0, Math.round((x.saldo - montoCobrado) * 100) / 100),
            facturas,
          };
        })
        .filter((x) => x.saldo > 0),
    }));
  };

  /* Cobro en 1 toque: todo el saldo en efectivo y pasa solo al siguiente. */
  const cobrarTodo = async (d: Deudor) => {
    if (cobrando || d.facturas.length === 0) return;
    setCobrando(true);
    try {
      for (const f of d.facturas) {
        await encolar(
          '/api/ruta/abonos',
          { fecha: hoyEcuador(), factura_id: f.facturaId, monto: f.saldo, metodo: 'efectivo' },
          `Abono ${fmt(f.saldo)} · ${d.clienteNombre}`,
        );
      }
      descontarLocal(d.clienteId, d.saldo);
      onCobrado(paradas.find((p) => p.deudor.clienteId === d.clienteId)?.punto ?? null);
      avisar('ok', `Cobrado ${fmt(d.saldo)} a ${d.clienteNombre}. Siguiente cobro listo.`);
    } finally {
      setCobrando(false);
    }
  };

  return (
    <section className="tarjeta recorrido">
      <div className="cobrar-cabecera">
        <div className="crece">
          <h2>Cobrar</h2>
          <div className="detalle">Segunda vuelta · cobro en 1 toque</div>
        </div>
        <span className="pill ok">{pasActual?.nombre ?? 'Pasillo'}</span>
      </div>
      <div className="chips" aria-label="Pasillo donde estás cobrando">
        {(asoActual?.pasillos ?? []).map((pas) => (
          <button
            key={pas.id}
            className={`chip ${pos.pasilloId === pas.id ? 'activo' : ''}`}
            aria-pressed={pos.pasilloId === pas.id}
            onClick={() => onPosRecorrido({ asociacionId: pos.asociacionId, pasilloId: pas.id })}
          >
            {pas.nombre}
          </button>
        ))}
      </div>

      {datos.deudores.length === 0 ? (
        <p className="muted">Nadie debe nada. Todo cobrado.</p>
      ) : !siguienteCobro ? (
        <p className="muted">
          No quedan cobros en esta vuelta: los demás están saltados por hoy. Reactívalos abajo si
          vuelves a pasar.
        </p>
      ) : (
        <>
          <div className="quedan-cobros" role="status">
            <span>
              Quedan {quedanEnPasillo} cobro{quedanEnPasillo === 1 ? '' : 's'} en este pasillo
              {ordenados.length > quedanEnPasillo
                ? ` · ${ordenados.length - quedanEnPasillo} más en el mercado`
                : ''}
            </span>
            <span className="puntos-progreso" aria-hidden="true">
              {Array.from({ length: Math.min(6, Math.max(1, quedanEnPasillo)) }, (_, i) => (
                <span key={i} className={i === 0 ? 'punto-progreso activo' : 'punto-progreso'} />
              ))}
            </span>
          </div>

          <article className="tarjeta-siguiente-cobro">
            <span className="etiqueta-siguiente-local">SIGUIENTE COBRO</span>
            <div className="nombre grande-cobro">{siguienteCobro.clienteNombre}</div>
            <div className="detalle">
              {siguienteCobro.ubicacionTexto || `${asoActual?.nombre ?? ''} · ${pasActual?.nombre ?? ''}`}
            </div>
            <div className="monto-cobro">{fmt(siguienteCobro.saldo)}</div>
            <div className="detalle-fiado">
              {siguienteCobro.facturas.map((f) => (
                <div key={f.facturaId}>
                  {f.detalle ? `${f.detalle} · ` : ''}fiado{f.fecha ? ` ${f.fecha}` : ''}
                  {siguienteCobro.facturas.length > 1 ? ` · saldo ${fmt(f.saldo)}` : ''}
                </div>
              ))}
            </div>
          </article>

          <button className="btn primario btn-cobro" disabled={cobrando} onClick={() => void cobrarTodo(siguienteCobro)}>
            ✓ Cobró
          </button>
          <button className="btn btn-no-esta" onClick={() => onSaltar(siguienteCobro.clienteId)}>
            No está
          </button>
          <button className="btn suave" onClick={() => onSaltar(siguienteCobro.clienteId)}>
            Saltar →
          </button>
          <button className="btn-otra-forma" onClick={() => abrir(siguienteCobro)}>
            Pago parcial o Deuna / transferencia
          </button>

          {resto.length > 0 && (
            <>
              <h3>Después en la vuelta · total por cobrar {fmt(totalPorCobrar)}</h3>
              {resto.map((d) => (
                <div key={d.clienteId} className="deudor">
                  <button
                    className="crece"
                    style={{ background: 'none', border: 0, color: 'inherit', textAlign: 'left', padding: 0, minHeight: 56 }}
                    onClick={() => abrir(d)}
                    aria-label={`Cobrar a ${d.clienteNombre}, debe ${fmt(d.saldo)}`}
                  >
                    <div className="nombre">{d.clienteNombre}</div>
                    <div className="detalle">{d.ubicacionTexto || 'Sin ubicación'}</div>
                  </button>
                  <span className="saldo">{fmt(d.saldo)}</span>
                  <button className="btn-saltar" onClick={() => onSaltar(d.clienteId)} aria-label={`Saltar a ${d.clienteNombre} por hoy`}>
                    Saltar
                  </button>
                </div>
              ))}
            </>
          )}
        </>
      )}

      {saltadosHoy.length > 0 && (
        <>
          <h3 style={{ margin: '16px 0 4px' }}>Saltados hoy</h3>
          {saltadosHoy.map((d) => (
            <div key={d.clienteId} className="deudor saltado">
              <div className="crece">
                <div className="nombre">{d.clienteNombre}</div>
                <div className="detalle">{d.ubicacionTexto || 'Sin ubicación'} · debe {fmt(d.saldo)}</div>
              </div>
              <button className="btn-saltar" onClick={() => onReactivar(d.clienteId)}>
                Volver a la ruta
              </button>
            </div>
          ))}
        </>
      )}

      <ControlVoz
        datos={datos}
        posicion={pos}
        onConfirmar={(comando) => {
          if (comando.tipo === 'cobro') {
            const d = datos.deudores.find((x) => x.clienteId === comando.clienteId);
            if (!d) { avisar('error', 'Ese cliente no tiene deuda por cobrar.'); return; }
            if (comando.monto === null || comando.monto >= d.saldo) { void cobrarTodo(d); return; }
            void (async () => {
              let restante = comando.monto ?? 0;
              for (const f of d.facturas) {
                if (restante <= 0) break;
                const abono = Math.min(f.saldo, restante);
                await encolar('/api/ruta/abonos',
                  { fecha: hoyEcuador(), factura_id: f.facturaId, monto: abono, metodo: 'efectivo' },
                  `Abono ${fmt(abono)} · ${d.clienteNombre}`);
                restante = Math.round((restante - abono) * 100) / 100;
              }
              descontarLocal(d.clienteId, comando.monto ?? 0);
              avisar('ok', `Cobrado ${fmt(comando.monto ?? 0)} a ${d.clienteNombre}.`);
            })();
          } else if (comando.tipo === 'venta') {
            avisar('info', 'Para vender por voz ve a la pestaña Vender y toca Hablar.');
          }
        }}
        onDirecto={(comando) => {
          if (comando.tipo === 'pasillo') onPosRecorrido({ asociacionId: comando.asociacionId, pasilloId: comando.pasilloId });
          else if ((comando.tipo === 'no-esta' || comando.tipo === 'saltar' || comando.tipo === 'siguiente-cobro') && siguienteCobro) {
            onSaltar(siguienteCobro.clienteId);
          }
        }}
        onVenderCliente={onVenderCliente}
        onCobrarCliente={(id) => {
          const d = datos.deudores.find((x) => x.clienteId === id);
          if (d) abrir(d);
        }}
        onEmpezarCobrar={() => undefined}
      />
      <button className="btn-plano" onClick={onVerMapa}>
        {ICONOS.ruta} Ver mapa de apoyo
      </button>

      {deudor && factura && (
        <Hoja titulo={`Cobrar a ${deudor.clienteNombre}`} onCerrar={() => setDeudor(null)}>
          <p className="muted">
            {deudor.ubicacionTexto || 'Sin ubicación'} · debe en total {fmt(deudor.saldo)}
          </p>
          {deudor.facturas.length > 1 && (
            <label className="campo">
              <span>¿De qué venta es el abono?</span>
              <select
                value={factura.facturaId}
                onChange={(e) => {
                  setFacturaId(e.target.value);
                  const f = deudor.facturas.find((x) => x.facturaId === e.target.value);
                  if (f) setMonto(String(f.saldo));
                }}
              >
                {deudor.facturas.map((f) => (
                  <option key={f.facturaId} value={f.facturaId}>
                    {f.numero ? `N.º ${f.numero}` : 'Venta de ruta'} · saldo {fmt(f.saldo)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="campo">
            <span>Monto del abono ($) · saldo {fmt(factura.saldo)}</span>
            <input
              inputMode="decimal"
              enterKeyHint="done"
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
              style={{ fontSize: 26, fontWeight: 900, minHeight: 68 }}
            />
          </label>
          <div className="chips" style={{ margin: '0 0 6px', padding: 0 }}>
            <button className={`chip ${montoNum === factura.saldo ? 'activo' : ''}`} onClick={() => setMonto(String(factura.saldo))}>
              Todo: {fmt(factura.saldo)}
            </button>
            <button className="chip" onClick={() => setMonto(String(Math.round((factura.saldo / 2) * 100) / 100))}>
              La mitad: {fmt(factura.saldo / 2)}
            </button>
          </div>
          <div className="segmentos" role="group" aria-label="Método de pago">
            {(
              [
                ['efectivo', 'Efectivo'],
                ['transferencia', 'Transferencia'],
                ['deuna', 'Deuna'],
              ] as Array<[MetodoPago, string]>
            ).map(([id, etiqueta]) => (
              <button key={id} className={metodo === id ? 'activo' : ''} onClick={() => setMetodo(id)}>
                {etiqueta}
              </button>
            ))}
          </div>
          {metodo === 'deuna' && (
            <QrDeuna datos={datos} encolar={encolar} onDatos={onDatos} avisar={avisar} />
          )}
          {metodo === 'transferencia' && (
            <label className="campo">
              <span>Banco</span>
              <input value={banco} onChange={(e) => setBanco(e.target.value)} placeholder="Ej.: Banco Guayaquil" />
            </label>
          )}
          {metodo !== 'efectivo' && (
            <>
              <label className="campo">
                <span>Número de transacción</span>
                <input inputMode="numeric" value={transaccion} onChange={(e) => setTransaccion(e.target.value)} />
              </label>
              <p className="muted">Queda «por verificar» hasta conciliar en ContabFlow. Un número repetido se bloquea.</p>
            </>
          )}
          {error && monto.trim() !== '' && <div className="aviso-caja error">{error}</div>}
          <button
            className="btn primario"
            disabled={Boolean(error)}
            onClick={async () => {
              await encolar(
                '/api/ruta/abonos',
                {
                  fecha: hoyEcuador(),
                  factura_id: factura.facturaId,
                  monto: montoNum,
                  metodo,
                  banco: metodo === 'deuna' ? 'Deuna' : banco.trim() || undefined,
                  numero_transaccion: metodo === 'efectivo' ? undefined : transaccion.trim(),
                },
                `Abono ${fmt(montoNum)} · ${deudor.clienteNombre}`,
              );
              descontarLocal(deudor.clienteId, montoNum, factura.facturaId);
              /* Ya estás en ese local: la ruta se recalcula desde ahí. */
              onCobrado(paradas.find((p) => p.deudor.clienteId === deudor.clienteId)?.punto ?? null);
              setDeudor(null);
              setTransaccion('');
            }}
          >
            Registrar abono {montoNum > 0 ? fmt(montoNum) : ''}
          </button>
        </Hoja>
      )}
    </section>
  );
}

/** Salida en la misma tarjeta: fiado sin ubicación se completa y se reenvía. */
function CompletarUbicacion({
  datos,
  onGuardar,
}: {
  datos: Bootstrap;
  onGuardar: (ubicacion: UbicacionCola) => Promise<void>;
}) {
  const asociaciones = datos.ubicaciones.asociaciones.filter((a) => a.id !== 'demo-salon');
  const [asoId, setAsoId] = useState('');
  const [pasId, setPasId] = useState('');
  const [bloque, setBloque] = useState('');
  const [local, setLocal] = useState('');
  const bloques = bloquesDe(datos.ubicaciones.asociaciones, asoId, pasId);
  const placa = pidePlaca(datos.ubicaciones.asociaciones, asoId, pasId);
  const valido = Boolean(asoId && pasId && (bloques === 0 || bloque));
  return (
    <div className="crece" style={{ flexBasis: '100%' }}>
      <p className="muted">
        Esta venta quedó fiada y falta la ubicación del local. Complétala aquí y se reenvía sola,
        sin duplicarse.
      </p>
      <label className="campo">
        <span>Asociación</span>
        <select
          value={asoId}
          onChange={(e) => {
            setAsoId(e.target.value);
            setPasId('');
            setBloque('');
          }}
        >
          <option value="">Elige la asociación…</option>
          {asociaciones.map((a) => (
            <option key={a.id} value={a.id}>
              {a.nombre}
            </option>
          ))}
        </select>
      </label>
      <label className="campo">
        <span>Pasillo / pasaje</span>
        <select
          value={pasId}
          disabled={!asoId}
          onChange={(e) => {
            setPasId(e.target.value);
            setBloque('');
          }}
        >
          <option value="">Elige el pasillo…</option>
          {pasillosDe(datos.ubicaciones.asociaciones, asoId).map((pas) => (
            <option key={pas.id} value={pas.id}>
              {pas.nombre}
            </option>
          ))}
        </select>
      </label>
      {bloques > 0 && (
        <label className="campo">
          <span>Bloque</span>
          <select value={bloque} onChange={(e) => setBloque(e.target.value)}>
            <option value="">Elige el bloque…</option>
            {Array.from({ length: bloques }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                Bloque {i + 1}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="campo">
        <span>{placa ? 'N.º de placa del local (si se ve)' : 'N.º de local (si se ve)'}</span>
        <input
          inputMode="numeric"
          enterKeyHint="done"
          value={local}
          onChange={(e) => setLocal(e.target.value)}
          placeholder="Ej.: 118"
        />
      </label>
      <button
        className="btn primario"
        disabled={!valido}
        onClick={() =>
          void onGuardar({
            asociacionId: asoId,
            pasilloId: pasId,
            bloque: bloques > 0 ? Number(bloque) : null,
            local: local.trim(),
            referencia: '',
          })
        }
      >
        Completar ubicación y reenviar
      </button>
    </div>
  );
}

function TabHoy({
  datos,
  cola,
  enLinea,
  sincronizando,
  encolar,
  onDatos,
  onReintentar,
  onCompletarUbicacion,
  onCambiarEmpresa,
  onSalir,
}: {
  datos: Bootstrap;
  cola: OperacionCola[];
  enLinea: boolean;
  sincronizando: boolean;
  encolar: Encolar;
  onDatos: (fn: (d: Bootstrap) => Bootstrap) => void;
  onReintentar: (uuid: string) => Promise<void>;
  onCompletarUbicacion: (uuid: string, ubicacion: UbicacionCola) => Promise<void>;
  onCambiarEmpresa: () => void;
  onSalir: () => void;
}) {
  const [productoCarga, setProductoCarga] = useState(datos.productos[0]?.id ?? '');
  const [cantidadCarga, setCantidadCarga] = useState('');
  const [gastoConcepto, setGastoConcepto] = useState('');
  const [gastoMonto, setGastoMonto] = useState('');
  const [tipoMerma, setTipoMerma] = useState<'consumo' | 'merma'>('merma');
  const [productoMerma, setProductoMerma] = useState(datos.productos[0]?.id ?? '');
  const [cantidadMerma, setCantidadMerma] = useState('');
  const [efectivoContado, setEfectivoContado] = useState('');
  const [metodoGasto, setMetodoGasto] = useState<'efectivo' | 'transferencia' | 'deuna'>('efectivo');
  const [motivoMerma, setMotivoMerma] = useState('');
  const [conteo, setConteo] = useState<Record<string, string>>({});
  const [motivoReapertura, setMotivoReapertura] = useState('');
  const dia = datos.dia ?? { estado: 'sin_aperturar' as const, inicial: null, conteoFinal: null, efectivoContado: null };
  const resumen = datos.resumenDia;
  const [mostrarSinStock, setMostrarSinStock] = useMostrarSinStock();

  const carga = datos.cargaDia.items;
  const visibles = productosVisibles(datos.productos, {
    mostrarSinStock,
    cargaDia: carga,
  });
  const ocultosSinStock = contarSinStock(datos.productos, carga);
  /* El producto ya elegido en un selector nunca desaparece de su lista. */
  /* Agregar carga muestra TODOS los productos: cargar es como entra el
     stock a la ruta; si el producto agotado se oculta, no se puede
     volver a cargar (caso TE ZHI TEA: vendido 8, segunda carga de 3). */
  const opcionesCarga = datos.productos;
  const opcionesMerma = visibles.some((p) => p.id === productoMerma)
    ? visibles
    : datos.productos.filter((p) => p.id === productoMerma || visibles.includes(p));
  const cargado = carga.reduce((s, i) => s + i.cargado, 0);
  const vendido = carga.reduce((s, i) => s + i.vendido, 0);
  const restante = carga.reduce((s, i) => s + Math.max(0, i.restante), 0);
  const deudaTotal = datos.deudores.reduce((s, d) => s + d.saldo, 0);

  return (
    <>
      <section className="tarjeta">
        <h2>Hoy · {datos.fecha}</h2>
        <p className="muted">
          Día {dia.estado === 'abierto' ? 'abierto' : dia.estado === 'cerrado' ? 'cerrado' : 'sin aperturar'}.
          {dia.estado === 'sin_aperturar' ? ' Carga el inventario (paso 1) y apertura el día (paso 2) antes de vender.' : ''}
        </p>
        <h3>Paso 1 · Cargar inventario y stock cargado</h3>
        {datos.productos.filter((prod) => prod.tipo !== 'servicio').map((prod) => {
          const enCarga = carga.find((i) => i.productoId === prod.id);
          return (
            <div key={prod.id} className="producto">
              <div className="crece">
                <div className="nombre">{prod.nombre}</div>
                <div className="detalle">
                  inventario ContabFlow {prod.stockInventario ?? prod.stock} · en ruta {enCarga?.restante ?? prod.stockEnRuta ?? 0}
                  {enCarga ? ` · cargado ${enCarga.cargado} · vendido ${enCarga.vendido} · consumo ${enCarga.consumo} · merma ${enCarga.merma}` : ' · sin carga hoy'}
                </div>
              </div>
              <span className="grande">{enCarga?.restante ?? prod.stock}</span>
            </div>
          );
        })}
        <div className="kpis">
          <div className="kpi">
            <div className="etiqueta">Cargado</div>
            <div className="valor">{cargado}</div>
          </div>
          <div className="kpi">
            <div className="etiqueta">Vendido</div>
            <div className="valor">{vendido}</div>
          </div>
          <div className="kpi">
            <div className="etiqueta">Quedan</div>
            <div className="valor">{restante}</div>
          </div>
          <div className="kpi">
            <div className="etiqueta">Por cobrar</div>
            <div className="valor">{fmt(deudaTotal)}</div>
          </div>
        </div>
        {carga.length === 0 ? (
          <p className="muted">Todavía no registras carga de hoy.</p>
        ) : (
          carga.map((i) => (
            <div key={i.productoId} className="producto">
              <div className="crece">
                <div className="nombre">{i.nombre}</div>
                <div className="detalle">
                  cargado {i.cargado} · vendido {i.vendido} · consumo {i.consumo} · merma {i.merma}
                </div>
              </div>
              <span className="grande">{Math.max(0, i.restante)}</span>
            </div>
          ))
        )}

        <h3>Agregar carga (acumula si cargas dos veces)</h3>
        <InterruptorSinStock mostrar={mostrarSinStock} ocultos={ocultosSinStock} onCambiar={setMostrarSinStock} />
        <label className="campo">
          <span>Producto</span>
          <select value={productoCarga} onChange={(e) => setProductoCarga(e.target.value)}>
            {opcionesCarga.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="campo">
          <span>Cantidad que llevas</span>
          <input inputMode="numeric" value={cantidadCarga} onChange={(e) => setCantidadCarga(e.target.value)} />
        </label>
        <button
          className="btn suave"
          disabled={!productoCarga || !(Number(cantidadCarga) > 0)}
          onClick={async () => {
            const cantidad = Number(cantidadCarga);
            await encolar(
              '/api/ruta/carga-dia',
              { fecha: hoyEcuador(), items: [{ productoId: productoCarga, cantidad }] },
              `Carga +${cantidadCarga}`,
            );
            /* Acumulación local inmediata: cargar 8 y luego 3 se ve
               cargado 11 sin esperar señal; el servidor manda al sincronizar. */
            onDatos((d) => {
              const items = [...d.cargaDia.items];
              const idx = items.findIndex((i) => i.productoId === productoCarga);
              if (idx >= 0) {
                const i = items[idx];
                let cargado = i.cargado + cantidad;
                let restante = cargado + (i.traspasoNeto ?? 0) - i.vendido - i.consumo - i.merma;
                if (restante < 0) { cargado += -restante + cantidad; restante = cantidad; }
                items[idx] = { ...i, cargado, restante: Math.max(0, restante) };
              } else {
                const prod = d.productos.find((p) => p.id === productoCarga);
                items.push({ productoId: productoCarga, nombre: prod?.nombre ?? productoCarga, cargado: cantidad, vendido: 0, consumo: 0, merma: 0, traspasoNeto: 0, restante: cantidad });
              }
              return { ...d, cargaDia: { ...d.cargaDia, items } };
            });
            setCantidadCarga('');
          }}
        >
          Registrar carga
        </button>
      </section>

      <section className="tarjeta">
        <h2>Paso 2 · Aperturar el día de trabajo</h2>
        <p className="muted">Fija el inventario inicial de hoy. Si el stock se cargó en ContabFlow y aún no hay carga, la apertura lo toma como carga del día.</p>
        <button
          className="btn"
          disabled={dia.estado !== 'sin_aperturar'}
          onClick={async () => {
            await encolar('/api/ruta/apertura', { fecha: hoyEcuador() }, 'Apertura del día');
            onDatos((d) => ({ ...d, dia: { ...(d.dia ?? dia), estado: 'abierto' } }));
          }}
        >
          {dia.estado === 'sin_aperturar' ? 'Aperturar día' : dia.estado === 'abierto' ? 'Día abierto' : 'Día cerrado'}
        </button>
        <h2>Paso 3 · Vender o fiar</h2>
        <p className="muted">En la pestaña Vender, dentro del mayorista en 3 toques o por voz; fuera del mayorista, cliente de paso o cliente nuevo con referencia libre.</p>
        <h2>Paso 5 · Cobrar el fiado</h2>
        <p className="muted">En la pestaña Cobrar, un toque por cobro; parcial y Deuna como paso secundario.</p>
      </section>

      <section className="tarjeta">
        <h2>Paso 4 · Registrar gastos</h2>
        <label className="campo">
          <span>Concepto</span>
          <input value={gastoConcepto} onChange={(e) => setGastoConcepto(e.target.value)} placeholder="Ej.: pasaje, hielo" />
        </label>
        <label className="campo">
          <span>Monto</span>
          <input inputMode="decimal" value={gastoMonto} onChange={(e) => setGastoMonto(e.target.value)} placeholder="0,00" />
        </label>
        <label className="campo">
          <span>Forma de pago</span>
          <select value={metodoGasto} onChange={(e) => setMetodoGasto(e.target.value as typeof metodoGasto)}>
            <option value="efectivo">Efectivo</option>
            <option value="transferencia">Transferencia</option>
            <option value="deuna">Deuna</option>
          </select>
        </label>
        <button
          className="btn suave"
          disabled={!gastoConcepto.trim() || !(Number(gastoMonto.replace(',', '.')) > 0)}
          onClick={async () => {
            await encolar(
              '/api/ruta/gastos',
              {
                fecha: hoyEcuador(),
                concepto: gastoConcepto.trim(),
                monto: Number(gastoMonto.replace(',', '.')) || 0,
                metodo: metodoGasto,
              },
              `Gasto ${gastoConcepto.trim()}`,
            );
            setGastoConcepto('');
            setGastoMonto('');
          }}
        >
          Registrar gasto
        </button>

        <h3>Paso 6 · Consumo propio / merma</h3>
        <div className="segmentos" role="group" aria-label="Tipo de salida">
          <button className={tipoMerma === 'consumo' ? 'activo' : ''} onClick={() => setTipoMerma('consumo')}>
            Me lo tomé
          </button>
          <button className={tipoMerma === 'merma' ? 'activo' : ''} onClick={() => setTipoMerma('merma')}>
            Se dañó / se botó
          </button>
        </div>
        <label className="campo">
          <span>Producto</span>
          <select value={productoMerma} onChange={(e) => setProductoMerma(e.target.value)}>
            {opcionesMerma.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="campo">
          <span>Cantidad</span>
          <input inputMode="numeric" value={cantidadMerma} onChange={(e) => setCantidadMerma(e.target.value)} />
        </label>
        <label className="campo">
          <span>Motivo</span>
          <input value={motivoMerma} onChange={(e) => setMotivoMerma(e.target.value)} placeholder="Ej.: se rompió, me lo tomé" />
        </label>
        <button
          className="btn suave"
          disabled={!productoMerma || !(Number(cantidadMerma) > 0)}
          onClick={async () => {
            await encolar(
              '/api/ruta/consumo-merma',
              {
                fecha: hoyEcuador(),
                tipo: tipoMerma,
                items: [{ productoId: productoMerma, cantidad: Number(cantidadMerma) }],
              },
              `${tipoMerma === 'consumo' ? 'Consumo' : 'Merma'} ${cantidadMerma}`,
            );
            setCantidadMerma('');
          }}
        >
          Registrar {tipoMerma === 'consumo' ? 'consumo' : 'merma'}
        </button>
      </section>

      <section className="tarjeta">
        <h2>Por enviar a ContabFlow</h2>
        {cola.length === 0 ? (
          <p className="muted">Todo enviado. Nada pendiente en el teléfono.</p>
        ) : (
          cola.map((op) => (
            <div key={op.uuid} className="cola-op">
              <div className="crece">
                <div className="nombre">{op.etiqueta}</div>
                <div className="detalle">{textoEstadoCola(op, enLinea, sincronizando)}</div>
              </div>
              {mostrarReintentar(op, sincronizando) && (
                <button className="chip" onClick={() => void onReintentar(op.uuid)}>
                  Reintentar
                </button>
              )}
              {necesitaUbicacion(op) && (
                <CompletarUbicacion
                  datos={datos}
                  onGuardar={(ubicacion) => onCompletarUbicacion(op.uuid, ubicacion)}
                />
              )}
            </div>
          ))
        )}
      </section>

      <section className="tarjeta">
        <h2>Paso 7 · Cerrar día de trabajo</h2>
        <p className="muted">
          Cuenta en físico lo que sobró de cada producto y el efectivo de la caja. El resumen dirá si el saldo es cero, falta o sobra dinero.
        </p>
        {carga.map((i) => (
          <label key={i.productoId} className="campo">
            <span>{i.nombre} · sobraron en físico (esperado {i.restante})</span>
            <input inputMode="numeric" value={conteo[i.productoId] ?? ''} placeholder={String(i.restante)}
              onChange={(e) => setConteo((c) => ({ ...c, [i.productoId]: e.target.value }))} />
          </label>
        ))}
        <label className="campo">
          <span>Efectivo contado</span>
          <input
            inputMode="decimal"
            value={efectivoContado}
            onChange={(e) => setEfectivoContado(e.target.value)}
            placeholder="0,00"
          />
        </label>
        <button
          className="btn aviso"
          disabled={efectivoContado.trim() === ''}
          onClick={async () => {
            await encolar(
              '/api/ruta/cierre',
              {
                fecha: hoyEcuador(),
                efectivo_contado: Number(efectivoContado.replace(',', '.')) || 0,
                conteo_final: Object.fromEntries(carga.map((i) => [i.productoId, conteo[i.productoId] === undefined || conteo[i.productoId] === '' ? i.restante : Number(conteo[i.productoId]) || 0])),
              },
              'Cierre del día',
            );
            onDatos((d) => ({ ...d, dia: { ...(d.dia ?? dia), estado: 'cerrado' } }));
            setEfectivoContado('');
          }}
        >
          Cerrar el día
        </button>
      </section>

      <section className="tarjeta">
        <h2>Paso 8 · Resumen de venta en PDF</h2>
        {resumen ? (
          <>
            {lineasResumen(resumen).slice(0, 30).map((l, i) => (
              <p key={i} className={l.startsWith('Falta') || l.startsWith('Sobra') ? 'detalle' : 'muted'}>{l || ' '}</p>
            ))}
            <button className="btn" onClick={() => void compartirPdfResumen(resumen)}>
              Descargar / compartir PDF
            </button>
          </>
        ) : <p className="muted">El resumen se calcula con los datos de ContabFlow al sincronizar.</p>}
        {dia.estado === 'cerrado' && (
          <>
            <label className="campo">
              <span>Motivo para reabrir el día</span>
              <input value={motivoReapertura} onChange={(e) => setMotivoReapertura(e.target.value)} />
            </label>
            <button className="btn suave" disabled={!motivoReapertura.trim()}
              onClick={async () => {
                await encolar('/api/ruta/reapertura', { fecha: hoyEcuador(), motivo: motivoReapertura.trim() }, 'Reapertura del día');
                onDatos((d) => ({ ...d, dia: { ...(d.dia ?? dia), estado: 'abierto' } }));
                setMotivoReapertura('');
              }}>
              Reabrir día con motivo
            </button>
          </>
        )}
      </section>

      <section className="tarjeta">
        <button className="btn suave" onClick={onCambiarEmpresa}>
          Cambiar de empresa
        </button>
        <button className="btn" onClick={onSalir}>
          Salir
        </button>
      </section>
    </>
  );
}
