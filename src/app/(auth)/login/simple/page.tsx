'use client';

export default function SimpleLoginPage() {
  return (
    <div style={{ 
      minHeight: '100vh', 
      display: 'flex', 
      alignItems: 'center', 
      justifyContent: 'center',
      backgroundColor: '#f9fafb',
      padding: '1rem',
      fontFamily: 'system-ui, -apple-system, sans-serif'
    }}>
      <div style={{
        width: '100%',
        maxWidth: '400px',
        backgroundColor: 'white',
        borderRadius: '0.5rem',
        boxShadow: '0 4px 6px rgba(0, 0, 0, 0.1)',
        padding: '2rem'
      }}>
        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
          <h1 style={{ fontSize: '2.5rem', fontWeight: 'bold', marginBottom: '0.5rem' }}>
            <span style={{ color: '#4CAF50' }}>Contab</span>
            <span style={{ color: '#2563eb' }}>Flow</span>
          </h1>
          <p style={{ color: '#6b7280', fontSize: '0.875rem' }}>SaaS Contable Automático</p>
        </div>

        {/* Título */}
        <h2 style={{ 
          fontSize: '1.5rem', 
          fontWeight: 'bold', 
          textAlign: 'center',
          marginBottom: '0.5rem'
        }}>
          Iniciar Sesión
        </h2>
        
        <p style={{ 
          color: '#6b7280', 
          textAlign: 'center',
          marginBottom: '1.5rem'
        }}>
          Ingresa tu correo electrónico para acceder a tu cuenta
        </p>

        {/* Formulario */}
        <form style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '500', marginBottom: '0.25rem' }}>
              Correo Electrónico
            </label>
            <input
              type="email"
              placeholder="nombre@ejemplo.com"
              style={{
                width: '100%',
                padding: '0.5rem 0.75rem',
                border: '1px solid #d1d5db',
                borderRadius: '0.375rem',
                fontSize: '0.875rem'
              }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '500', marginBottom: '0.25rem' }}>
              Contraseña
            </label>
            <input
              type="password"
              placeholder="********"
              style={{
                width: '100%',
                padding: '0.5rem 0.75rem',
                border: '1px solid #d1d5db',
                borderRadius: '0.375rem',
                fontSize: '0.875rem'
              }}
            />
          </div>

          <button
            type="submit"
            style={{
              width: '100%',
              padding: '0.5rem 1rem',
              backgroundColor: '#4CAF50',
              color: 'white',
              border: 'none',
              borderRadius: '0.375rem',
              fontWeight: '500',
              cursor: 'pointer'
            }}
          >
            Iniciar Sesión
          </button>
        </form>

        {/* Enlace */}
        <div style={{ textAlign: 'center', marginTop: '1.5rem', fontSize: '0.875rem' }}>
          <p>
            ¿No tienes una cuenta?{' '}
            <a 
              href="/signup" 
              style={{ color: '#4CAF50', fontWeight: '500', textDecoration: 'none' }}
            >
              Crear cuenta
            </a>
          </p>
        </div>
      </div>
    </div>
  );
}