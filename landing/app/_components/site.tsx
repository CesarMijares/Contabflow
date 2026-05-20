import Link from 'next/link';

export const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://app.contabflow.com';

export function SiteHeader() {
  return (
    <header className="site-header">
      <nav className="nav" aria-label="Navegacion principal">
        <Link className="brand" href="/">
          <span className="brand-mark">CF</span>
          <span>ContabFlow</span>
        </Link>
        <div className="nav-links">
          <Link href="/#modulos">Modulos</Link>
          <Link href="/precios">Precios</Link>
          <Link href="/soporte">Soporte</Link>
          <Link href="/contacto">Contacto</Link>
        </div>
        <div className="nav-actions">
          <a className="btn btn-secondary" href={`${APP_URL}/login`}>
            Ingresar
          </a>
          <a className="btn btn-primary" href={`${APP_URL}/pricing`}>
            Comenzar
          </a>
        </div>
      </nav>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <div>
          <strong>ContabFlow</strong>
          <p>Contabilidad automatica para empresas que quieren operar con orden.</p>
        </div>
        <div className="footer-links">
          <Link href="/privacidad">Privacidad</Link>
          <Link href="/terminos">Terminos</Link>
          <Link href="/soporte">Soporte</Link>
          <Link href="/contacto">Contacto</Link>
        </div>
      </div>
    </footer>
  );
}

export function PublicShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <SiteHeader />
      {children}
      <SiteFooter />
    </div>
  );
}

export function CtaBand() {
  return (
    <section className="section">
      <div className="contact-box">
        <div>
          <h2>Tu operacion contable puede trabajar con mas control.</h2>
          <p>Activa ContabFlow y centraliza compras, ventas, impuestos, inventario y reportes en un flujo automatico.</p>
        </div>
        <a className="btn btn-green" href={`${APP_URL}/pricing`}>
          Ver planes
        </a>
      </div>
    </section>
  );
}
