'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { bloquesDe, fmt, pasillosDe, pidePlaca, resumenVenta, totalVenta, validarAbono } from '@/lib/calculos';
import { nuevaOperacion, reintentarOperacion, sincronizarCola } from '@/lib/cola';
import { almacenColaIdb, guardarBootstrap, leerBootstrap } from '@/lib/idb';
import { PLANO_DATA_URL } from '@/lib/plano';
import type {
  Bootstrap,
  Cliente,
  Deudor,
  Empresa,
  MetodoPago,
  OperacionCola,
  TipoVenta,
} from '@/lib/tipos';

type Pestana = 'ruta' | 'vender' | 'cobrar' | 'hoy';
type Fase = 'cargando' | 'login' | 'mfa' | 'empresas' | 'app';

const COLORES = ['#e2762a', '#1fa463', '#3b82f6', '#a855f7', '#ec4899', '#eab308', '#14b8a6', '#f43f5e'];

function hoyEcuador(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(new Date());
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
  const [pestana, setPestana] = useState<Pestana>('ruta');
  const [mensaje, setMensaje] = useState<{ tipo: 'ok' | 'error' | 'info'; texto: string } | null>(null);
  const [clienteSel, setClienteSel] = useState<Cliente | null>(null);
  const sincronizando = useRef(false);

  const avisar = (tipo: 'ok' | 'error' | 'info', texto: string) => setMensaje({ tipo, texto });

  const refrescarCola = useCallback(async () => {
    setCola(await almacenColaIdb.listar().catch(() => []));
  }, []);

  const sincronizar = useCallback(async () => {
    if (!user || sincronizando.current || !navigator.onLine) return;
    sincronizando.current = true;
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
        avisar('info', 'Hay operaciones por enviar; se reintentará al volver la señal.');
      }
    } finally {
      sincronizando.current = false;
    }
  }, [user, empresa, refrescarCola]);

  const encolar = useCallback(
    async (ruta: string, cuerpo: Record<string, unknown>, etiqueta: string) => {
      if (!empresa) return;
      const op = nuevaOperacion({ companyId: empresa.id, ruta, cuerpo, etiqueta });
      await almacenColaIdb.guardar(op);
      await refrescarCola();
      avisar(
        navigator.onLine ? 'ok' : 'info',
        navigator.onLine ? `${etiqueta} — enviando a ContabFlow…` : `${etiqueta} — guardado sin señal, se enviará solo.`,
      );
      void sincronizar();
    },
    [empresa, refrescarCola, sincronizar],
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
      if (navigator.onLine) void sincronizar();
    };
    window.addEventListener('online', alCambiarRed);
    window.addEventListener('offline', alCambiarRed);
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
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (fase === 'app' && enLinea) void sincronizar();
  }, [fase, enLinea, sincronizar]);

  if (fase === 'cargando') {
    return (
      <main className="login">
        <h1>Ruta Mayorista</h1>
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
        <h1>Ruta Mayorista</h1>
        <div className="empresa">
          {empresa?.nombre} · {user?.email}
        </div>
        <div className="estado-red">
          <span className={`pill ${enLinea ? 'ok' : 'sin'}`}>{enLinea ? 'Con señal' : 'Sin señal'}</span>
          {porEnviar > 0 && <span className="pill cola">{porEnviar} por enviar</span>}
          {conError > 0 && <span className="pill error">{conError} con error</span>}
          {datosDeCache && <span className="pill">Datos guardados</span>}
          {porEnviar > 0 && enLinea && (
            <button className="chip" onClick={() => void sincronizar()}>
              Enviar ahora
            </button>
          )}
        </div>
      </header>

      {mensaje && (
        <div className={`aviso-caja ${mensaje.tipo}`} role="status">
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
          datos={datos}
          onCliente={(c) => setClienteSel(c)}
          clienteSel={clienteSel}
          onVender={(c) => {
            setClienteSel(c);
            setPestana('vender');
          }}
          onCobrar={() => setPestana('cobrar')}
          encolar={encolar}
        />
      ) : pestana === 'vender' ? (
        <TabVender datos={datos} clienteInicial={clienteSel} encolar={encolar} />
      ) : pestana === 'cobrar' ? (
        <TabCobrar datos={datos} encolar={encolar} />
      ) : (
        <TabHoy
          datos={datos}
          cola={cola}
          encolar={encolar}
          onReintentar={async (uuid) => {
            await reintentarOperacion(almacenColaIdb, uuid);
            await refrescarCola();
            void sincronizar();
          }}
          onCambiarEmpresa={() => setFase('empresas')}
          onSalir={() => void salir(user)}
        />
      )}

      <nav className="nav" aria-label="Ruta Mayorista">
        {(
          [
            ['ruta', 'Ruta'],
            ['vender', 'Vender'],
            ['cobrar', 'Cobrar'],
            ['hoy', 'Hoy'],
          ] as Array<[Pestana, string]>
        ).map(([id, etiqueta]) => (
          <button
            key={id}
            className={pestana === id ? 'activo' : ''}
            onClick={() => setPestana(id)}
            aria-current={pestana === id}
          >
            {etiqueta}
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
          placeholder="tu@correo.com"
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

type Encolar = (ruta: string, cuerpo: Record<string, unknown>, etiqueta: string) => Promise<void>;

function TabRuta({
  datos,
  clienteSel,
  onCliente,
  onVender,
  onCobrar,
  encolar,
}: {
  datos: Bootstrap;
  clienteSel: Cliente | null;
  onCliente: (c: Cliente | null) => void;
  onVender: (c: Cliente) => void;
  onCobrar: () => void;
  encolar: Encolar;
}) {
  const asociaciones = datos.ubicaciones.asociaciones;
  const [busqueda, setBusqueda] = useState('');
  const [asoId, setAsoId] = useState('');
  const [pasId, setPasId] = useState('');
  const [nuevo, setNuevo] = useState(false);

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
        <h2>Plano del mercado</h2>
        <PlanoInteractivo />
        <div className="leyenda">
          {asociaciones.map((a, i) => (
            <span key={a.id}>
              <span className="punto" style={{ background: COLORES[i % COLORES.length] }} />
              {a.nombre}
            </span>
          ))}
        </div>
        <p className="muted">
          Carpa 1 está en el patio de carpas. Pellizca o arrastra el plano para acercar; tócalo dos veces
          para verlo completo.
        </p>
      </section>

      <section className="tarjeta">
        <h2>Clientes en orden de recorrido</h2>
        <label className="campo">
          <span>Buscar por nombre, asociación, pasaje o local</span>
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Ej.: 118 o Las Rosas" />
        </label>
        <div className="chips">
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
                setAsoId(a.id);
                setPasId('');
              }}
            >
              {a.nombre}
            </button>
          ))}
        </div>
        {asoId && (
          <div className="chips">
            <button className={`chip ${!pasId ? 'activo' : ''}`} onClick={() => setPasId('')}>
              Todos los pasillos
            </button>
            {pasillosDe(asociaciones, asoId).map((p) => (
              <button
                key={p.id}
                className={`chip ${pasId === p.id ? 'activo' : ''}`}
                onClick={() => setPasId(p.id)}
              >
                {p.nombre}
              </button>
            ))}
          </div>
        )}

        {clientes.length === 0 ? (
          <p className="muted">No hay clientes aquí todavía. Registra el primero con el botón de abajo.</p>
        ) : (
          clientes.map((c) => (
            <div key={c.id} className="cliente-fila">
              <button
                className="crece"
                style={{ background: 'none', border: 0, color: 'inherit', textAlign: 'left', padding: 0 }}
                onClick={() => onCliente(clienteSel?.id === c.id ? null : c)}
              >
                <div className="nombre">{c.nombre}</div>
                <div className="detalle">{c.ubicacionTexto || 'Sin ubicación'}</div>
              </button>
              {c.saldo > 0 && <span className="saldo">Debe {fmt(c.saldo)}</span>}
            </div>
          ))
        )}

        {clienteSel && (
          <div className="aviso-caja info">
            <div className="nombre">{clienteSel.nombre}</div>
            <div className="detalle">
              {clienteSel.ubicacionTexto || 'Sin ubicación'}
              {clienteSel.telefono ? ` · ${clienteSel.telefono}` : ''}
              {clienteSel.saldo > 0 ? ` · Debe ${fmt(clienteSel.saldo)}` : ' · Sin deuda'}
            </div>
            <div className="fila" style={{ marginTop: 10 }}>
              <button className="btn primario" onClick={() => onVender(clienteSel)}>
                Venderle
              </button>
              {clienteSel.saldo > 0 && (
                <button className="btn aviso" onClick={onCobrar}>
                  Cobrarle
                </button>
              )}
            </div>
          </div>
        )}

        <button className="btn suave" onClick={() => setNuevo(!nuevo)}>
          {nuevo ? 'Cerrar registro' : '+ Registrar cliente nuevo'}
        </button>
        {nuevo && (
          <FormularioCliente
            datos={datos}
            asociacionInicial={asoId}
            pasilloInicial={pasId}
            onGuardar={async (cuerpo, etiqueta) => {
              await encolar('/api/ruta/clientes', cuerpo, etiqueta);
              setNuevo(false);
            }}
          />
        )}
      </section>
    </>
  );
}

function PlanoInteractivo() {
  const [escala, setEscala] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const gesto = useRef<{ dist: number; escala: number; x: number; y: number; px: number; py: number } | null>(null);
  const caja = useRef<HTMLDivElement>(null);

  const limitar = (e: number, x: number, y: number) => {
    const w = caja.current?.clientWidth ?? 320;
    const h = caja.current?.clientHeight ?? 240;
    return {
      escala: Math.min(4, Math.max(1, e)),
      x: Math.min(0, Math.max(w - w * e, x)),
      y: Math.min(0, Math.max(h - h * e, y)),
    };
  };

  return (
    <div
      ref={caja}
      className="plano-caja"
      onDoubleClick={() => {
        setEscala(1);
        setPos({ x: 0, y: 0 });
      }}
      onPointerDown={(ev) => {
        (ev.target as HTMLElement).setPointerCapture(ev.pointerId);
        gesto.current = { dist: 0, escala, x: pos.x, y: pos.y, px: ev.clientX, py: ev.clientY };
      }}
      onPointerMove={(ev) => {
        const g = gesto.current;
        if (!g || ev.buttons === 0) return;
        const r = limitar(g.escala, g.x + (ev.clientX - g.px), g.y + (ev.clientY - g.py));
        setPos({ x: r.x, y: r.y });
      }}
      onPointerUp={() => (gesto.current = null)}
      onWheel={(ev) => {
        const r = limitar(escala * (ev.deltaY < 0 ? 1.15 : 0.87), pos.x, pos.y);
        setEscala(r.escala);
        setPos({ x: r.x, y: r.y });
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={PLANO_DATA_URL}
        alt="Plano del Mercado Mayorista Textil de Ambato"
        draggable={false}
        style={{ transform: `translate(${pos.x}px, ${pos.y}px) scale(${escala})` }}
      />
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
  const valido = nombre.trim() && asoId && pasId && local.trim() && (bloques === 0 || bloque);

  return (
    <div>
      <h3>Cliente nuevo</h3>
      <label className="campo">
        <span>Nombre</span>
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre del local o la persona" />
      </label>
      <label className="campo">
        <span>Teléfono (opcional)</span>
        <input inputMode="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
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
        <span>{placa ? 'Número de placa del local (este pasaje aún no está numerado en el plano)' : 'Número de local'}</span>
        <input value={local} onChange={(e) => setLocal(e.target.value)} placeholder="Ej.: 118" />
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

function TabVender({
  datos,
  clienteInicial,
  encolar,
}: {
  datos: Bootstrap;
  clienteInicial: Cliente | null;
  encolar: Encolar;
}) {
  const [cantidades, setCantidades] = useState<Record<string, number>>({});
  const [clienteId, setClienteId] = useState<string>(clienteInicial?.id ?? '');
  const [busqueda, setBusqueda] = useState('');
  const [tipo, setTipo] = useState<TipoVenta>('contado');
  const [metodo, setMetodo] = useState<MetodoPago>('efectivo');
  const [entrega, setEntrega] = useState('');

  const lineas = datos.productos
    .map((p) => ({ productoId: p.id, nombre: p.nombre, precio: p.precio, cantidad: cantidades[p.id] ?? 0, tarifaIva: p.tarifaIva }))
    .filter((l) => l.cantidad > 0);
  const resumen = resumenVenta({
    lineas,
    tipo,
    metodo,
    clienteId: clienteId || null,
    entrega: Number(entrega.replace(',', '.')) || 0,
  });
  const cliente = datos.clientes.find((c) => c.id === clienteId) ?? null;
  const filtrados = datos.clientes.filter((c) =>
    `${c.nombre} ${c.ubicacionTexto}`.toLowerCase().includes(busqueda.trim().toLowerCase()),
  );

  const registrar = async () => {
    await encolar(
      '/api/ruta/ventas',
      {
        fecha: hoyEcuador(),
        cliente_id: clienteId || undefined,
        tipo,
        pagado: tipo === 'fiado' ? 0 : resumen.pagado,
        metodo_pago: metodo,
        items: lineas.map((l) => ({
          productoId: l.productoId,
          cantidad: l.cantidad,
          precioUnitario: l.precio,
          tarifaIva: l.tarifaIva,
        })),
      },
      `Venta ${fmt(resumen.total)}${cliente ? ` · ${cliente.nombre}` : ' · cliente de paso'}`,
    );
    setCantidades({});
    setEntrega('');
  };

  return (
    <section className="tarjeta">
      <h2>Vender</h2>
      {datos.productos.length === 0 ? (
        <p className="muted">No hay productos cargados en ContabFlow para esta empresa.</p>
      ) : (
        datos.productos.map((p) => (
          <div key={p.id} className="producto">
            <div className="crece">
              <div className="nombre">{p.nombre}</div>
              <div className="detalle">
                {fmt(p.precio)} · quedan {p.stock} en inventario
              </div>
            </div>
            <div className="cantidad">
              <button
                aria-label={`Quitar ${p.nombre}`}
                onClick={() => setCantidades((c) => ({ ...c, [p.id]: Math.max(0, (c[p.id] ?? 0) - 1) }))}
              >
                −
              </button>
              <span className="n">{cantidades[p.id] ?? 0}</span>
              <button
                aria-label={`Agregar ${p.nombre}`}
                onClick={() => setCantidades((c) => ({ ...c, [p.id]: (c[p.id] ?? 0) + 1 }))}
              >
                +
              </button>
            </div>
          </div>
        ))
      )}

      <h3>Cliente</h3>
      <div className="chips">
        <button className={`chip ${!clienteId ? 'activo' : ''}`} onClick={() => setClienteId('')}>
          Cliente de paso
        </button>
        {cliente && <span className="chip activo">{cliente.nombre}</span>}
      </div>
      <label className="campo">
        <span>Buscar cliente del mercado</span>
        <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Nombre o local" />
      </label>
      {busqueda.trim() &&
        filtrados.slice(0, 8).map((c) => (
          <div key={c.id} className="cliente-fila">
            <button
              className="crece"
              style={{ background: 'none', border: 0, color: 'inherit', textAlign: 'left', padding: 0 }}
              onClick={() => {
                setClienteId(c.id);
                setBusqueda('');
              }}
            >
              <div className="nombre">{c.nombre}</div>
              <div className="detalle">{c.ubicacionTexto}</div>
            </button>
            {c.saldo > 0 && <span className="saldo">Debe {fmt(c.saldo)}</span>}
          </div>
        ))}

      <h3>Forma de pago</h3>
      <div className="chips">
        {(
          [
            ['contado', 'Contado'],
            ['parcial', 'Paga una parte'],
            ['fiado', 'Fiado'],
          ] as Array<[TipoVenta, string]>
        ).map(([id, etiqueta]) => (
          <button key={id} className={`chip ${tipo === id ? 'activo' : ''}`} onClick={() => setTipo(id)}>
            {etiqueta}
          </button>
        ))}
      </div>
      {tipo !== 'fiado' && (
        <div className="chips">
          {(
            [
              ['efectivo', 'Efectivo'],
              ['transferencia', 'Transferencia'],
              ['deuna', 'Deuna'],
            ] as Array<[MetodoPago, string]>
          ).map(([id, etiqueta]) => (
            <button key={id} className={`chip ${metodo === id ? 'activo' : ''}`} onClick={() => setMetodo(id)}>
              {etiqueta}
            </button>
          ))}
        </div>
      )}
      {metodo === 'deuna' && tipo !== 'fiado' && (
        <p className="muted">Muestra tu QR de Deuna y confirma el pago antes de entregar. Queda «por verificar» en ContabFlow.</p>
      )}
      {((tipo === 'contado' && metodo === 'efectivo') || tipo === 'parcial') && (
        <label className="campo">
          <span>{tipo === 'parcial' ? 'Cuánto paga ahora' : 'Con cuánto paga'}</span>
          <input
            inputMode="decimal"
            value={entrega}
            onChange={(e) => setEntrega(e.target.value)}
            placeholder="0,00"
          />
        </label>
      )}

      <div className="kpis">
        <div className="kpi">
          <div className="etiqueta">Total</div>
          <div className="valor">{fmt(totalVenta(lineas))}</div>
        </div>
        <div className="kpi">
          <div className="etiqueta">{resumen.vuelto > 0 ? 'Vuelto' : 'Queda debiendo'}</div>
          <div className="valor">{fmt(resumen.vuelto > 0 ? resumen.vuelto : resumen.deuda)}</div>
        </div>
      </div>
      {resumen.error && lineas.length > 0 && <div className="aviso-caja error">{resumen.error}</div>}
      <button className="btn primario" disabled={Boolean(resumen.error)} onClick={() => void registrar()}>
        Registrar venta {fmt(resumen.total)}
      </button>
    </section>
  );
}

function TabCobrar({ datos, encolar }: { datos: Bootstrap; encolar: Encolar }) {
  const [deudor, setDeudor] = useState<Deudor | null>(null);
  const [facturaId, setFacturaId] = useState('');
  const [monto, setMonto] = useState('');
  const [metodo, setMetodo] = useState<MetodoPago>('efectivo');
  const [banco, setBanco] = useState('');
  const [transaccion, setTransaccion] = useState('');

  const factura = deudor?.facturas.find((f) => f.facturaId === facturaId) ?? deudor?.facturas[0] ?? null;
  const error = factura
    ? validarAbono({
        saldo: factura.saldo,
        monto: Number(monto.replace(',', '.')) || 0,
        metodo,
        banco: metodo === 'deuna' ? 'Deuna' : banco,
        numeroTransaccion: transaccion,
      })
    : null;

  return (
    <section className="tarjeta">
      <h2>Cobrar · en orden de recorrido</h2>
      {datos.deudores.length === 0 ? (
        <p className="muted">Nadie debe nada. 🎉</p>
      ) : (
        datos.deudores.map((d) => (
          <div key={d.clienteId} className="deudor">
            <button
              className="crece"
              style={{ background: 'none', border: 0, color: 'inherit', textAlign: 'left', padding: 0 }}
              onClick={() => {
                setDeudor(deudor?.clienteId === d.clienteId ? null : d);
                setFacturaId(d.facturas[0]?.facturaId ?? '');
                setMonto(String(d.facturas[0]?.saldo ?? ''));
              }}
            >
              <div className="nombre">{d.clienteNombre}</div>
              <div className="detalle">{d.ubicacionTexto || 'Sin ubicación'}</div>
            </button>
            <span className="saldo">{fmt(d.saldo)}</span>
          </div>
        ))
      )}

      {deudor && factura && (
        <div>
          <h3>Abono de {deudor.clienteNombre}</h3>
          {deudor.facturas.length > 1 && (
            <label className="campo">
              <span>Factura</span>
              <select value={factura.facturaId} onChange={(e) => setFacturaId(e.target.value)}>
                {deudor.facturas.map((f) => (
                  <option key={f.facturaId} value={f.facturaId}>
                    {f.numero ? `N.º ${f.numero}` : 'Venta de ruta'} · saldo {fmt(f.saldo)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="campo">
            <span>Monto del abono (saldo {fmt(factura.saldo)})</span>
            <input inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} />
          </label>
          <div className="chips">
            {(
              [
                ['efectivo', 'Efectivo'],
                ['transferencia', 'Transferencia'],
                ['deuna', 'Deuna'],
              ] as Array<[MetodoPago, string]>
            ).map(([id, etiqueta]) => (
              <button key={id} className={`chip ${metodo === id ? 'activo' : ''}`} onClick={() => setMetodo(id)}>
                {etiqueta}
              </button>
            ))}
          </div>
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
                <input value={transaccion} onChange={(e) => setTransaccion(e.target.value)} />
              </label>
              <p className="muted">Queda «por verificar» hasta conciliar en ContabFlow. Un número repetido se bloquea.</p>
            </>
          )}
          {error && <div className="aviso-caja error">{error}</div>}
          <button
            className="btn primario"
            disabled={Boolean(error)}
            onClick={async () => {
              await encolar(
                '/api/ruta/abonos',
                {
                  fecha: hoyEcuador(),
                  factura_id: factura.facturaId,
                  monto: Number(monto.replace(',', '.')) || 0,
                  metodo,
                  banco: metodo === 'deuna' ? 'Deuna' : banco.trim() || undefined,
                  numero_transaccion: metodo === 'efectivo' ? undefined : transaccion.trim(),
                },
                `Abono ${fmt(Number(monto.replace(',', '.')) || 0)} · ${deudor.clienteNombre}`,
              );
              setDeudor(null);
              setTransaccion('');
            }}
          >
            Registrar abono
          </button>
        </div>
      )}
    </section>
  );
}

function TabHoy({
  datos,
  cola,
  encolar,
  onReintentar,
  onCambiarEmpresa,
  onSalir,
}: {
  datos: Bootstrap;
  cola: OperacionCola[];
  encolar: Encolar;
  onReintentar: (uuid: string) => Promise<void>;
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

  const carga = datos.cargaDia.items;
  const cargado = carga.reduce((s, i) => s + i.cargado, 0);
  const vendido = carga.reduce((s, i) => s + i.vendido, 0);
  const restante = carga.reduce((s, i) => s + i.restante, 0);
  const deudaTotal = datos.deudores.reduce((s, d) => s + d.saldo, 0);

  return (
    <>
      <section className="tarjeta">
        <h2>Hoy · {datos.fecha}</h2>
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
              <span className="grande">{i.restante}</span>
            </div>
          ))
        )}

        <h3>Agregar carga</h3>
        <label className="campo">
          <span>Producto</span>
          <select value={productoCarga} onChange={(e) => setProductoCarga(e.target.value)}>
            {datos.productos.map((p) => (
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
            await encolar(
              '/api/ruta/carga-dia',
              { fecha: hoyEcuador(), items: [{ productoId: productoCarga, cantidad: Number(cantidadCarga) }] },
              `Carga +${cantidadCarga}`,
            );
            setCantidadCarga('');
          }}
        >
          Registrar carga
        </button>
      </section>

      <section className="tarjeta">
        <h2>Gasto del día</h2>
        <label className="campo">
          <span>Concepto</span>
          <input value={gastoConcepto} onChange={(e) => setGastoConcepto(e.target.value)} placeholder="Ej.: pasaje, hielo" />
        </label>
        <label className="campo">
          <span>Monto</span>
          <input inputMode="decimal" value={gastoMonto} onChange={(e) => setGastoMonto(e.target.value)} placeholder="0,00" />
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
                metodo: 'efectivo',
              },
              `Gasto ${gastoConcepto.trim()}`,
            );
            setGastoConcepto('');
            setGastoMonto('');
          }}
        >
          Registrar gasto
        </button>

        <h3>Consumo propio / merma</h3>
        <div className="chips">
          <button className={`chip ${tipoMerma === 'consumo' ? 'activo' : ''}`} onClick={() => setTipoMerma('consumo')}>
            Me lo tomé
          </button>
          <button className={`chip ${tipoMerma === 'merma' ? 'activo' : ''}`} onClick={() => setTipoMerma('merma')}>
            Se dañó / se botó
          </button>
        </div>
        <label className="campo">
          <span>Producto</span>
          <select value={productoMerma} onChange={(e) => setProductoMerma(e.target.value)}>
            {datos.productos.map((p) => (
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
                <div className="detalle">
                  {op.estado === 'error'
                    ? `Error: ${op.ultimoError ?? 'no se pudo enviar'}`
                    : op.estado === 'enviando'
                      ? 'Enviando…'
                      : 'Por enviar — se manda solo al volver la señal'}
                </div>
              </div>
              {op.estado === 'error' && (
                <button className="chip" onClick={() => void onReintentar(op.uuid)}>
                  Reintentar
                </button>
              )}
            </div>
          ))
        )}
      </section>

      <section className="tarjeta">
        <h2>Cierre del día</h2>
        <p className="muted">
          Cuenta el efectivo de la caja y escríbelo. ContabFlow calcula lo esperado y la diferencia.
        </p>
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
              { fecha: hoyEcuador(), efectivo_contado: Number(efectivoContado.replace(',', '.')) || 0 },
              'Cierre del día',
            );
            setEfectivoContado('');
          }}
        >
          Cerrar el día
        </button>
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
