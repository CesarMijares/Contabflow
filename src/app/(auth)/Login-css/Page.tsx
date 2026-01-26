export default function CSSTestPage() {
  return (
    <div style={{ 
      minHeight: '100vh', 
      display: 'flex', 
      alignItems: 'center', 
      justifyContent: 'center',
      backgroundColor: '#f3f4f6',
      padding: '20px',
      fontFamily: 'system-ui, -apple-system, sans-serif'
    }}>
      <div style={{
        background: 'white',
        borderRadius: '12px',
        boxShadow: '0 10px 25px rgba(0,0,0,0.1)',
        padding: '40px',
        width: '100%',
        maxWidth: '400px'
      }}>
        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: '30px' }}>
          <div style={{ 
            fontSize: '36px', 
            fontWeight: 'bold', 
            marginBottom: '8px' 
          }}>
            <span style={{ color: '#4CAF50' }}>Contab</span>
            <span style={{ color: '#2196F3' }}>Flow</span>
          </div>
          <div style={{ color: '#666', fontSize: '14px' }}>
            SaaS Contable Automático
          </div>
        </div>
        
        {/* Formulario */}
        <div style={{ marginBottom: '25px' }}>
          <div style={{ 
            fontSize: '24px', 
            fontWeight: 'bold', 
            textAlign: 'center',
            marginBottom: '8px'
          }}>
            Iniciar Sesión
          </div>
          <div style={{ 
            color: '#666', 
            textAlign: 'center',
            fontSize: '14px',
            marginBottom: '25px'
          }}>
            Ingresa tu correo electrónico para acceder a tu cuenta
          </div>
          
          <form>
            <div style={{ marginBottom: '20px' }}>
              <label style={{ 
                display: 'block', 
                marginBottom: '8px',
                fontWeight: '500',
                fontSize: '14px'
              }}>
                Correo Electrónico
              </label>
              <input
                type="email"
                placeholder="nombre@ejemplo.com"
                style={{
                  width: '100%',
                  padding: '12px 16px',
                  border: '1px solid #d1d5db',
                  borderRadius: '6px',
                  fontSize: '14px'
                }}
              />
            </div>
            
            <div style={{ marginBottom: '25px' }}>
              <label style={{ 
                display: 'block', 
                marginBottom: '8px',
                fontWeight: '500',
                fontSize: '14px'
              }}>
                Contraseña
              </label>
              <input
                type="password"
                placeholder="********"
                style={{
                  width: '100%',
                  padding: '12px 16px',
                  border: '1px solid #d1d5db',
                  borderRadius: '6px',
                  fontSize: '14px'
                }}
              />
            </div>
            
            <button
              type="submit"
              style={{
                width: '100%',
                padding: '12px',
                background: 'linear-gradient(135deg, #4CAF50 0%, #2196F3 100%)',
                color: 'white',
                border: 'none',
                borderRadius: '6px',
                fontWeight: '600',
                fontSize: '16px',
                cursor: 'pointer'
              }}
            >
              Iniciar Sesión
            </button>
          </form>
        </div>
        
        {/* Footer */}
        <div style={{ 
          textAlign: 'center', 
          fontSize: '14px',
          color: '#666',
          paddingTop: '20px',
          borderTop: '1px solid #e5e7eb'
        }}>
          ¿No tienes una cuenta?{' '}
          <a 
            href="/signup" 
            style={{ 
              color: '#4CAF50', 
              fontWeight: '600',
              textDecoration: 'none'
            }}
          >
            Crear cuenta
          </a>
        </div>
      </div>
    </div>
  );
}
