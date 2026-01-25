const functions = require('firebase-functions');
const admin = require('firebase-admin');
const cors = require('cors')({ origin: true }); // Habilita CORS para todos los orígenes (en producción, restringe esto)

// Inicializa la app de admin solo una vez
if (!admin.apps.length) {
  admin.initializeApp();
}

exports.createCompany = functions.https.onRequest((req, res) => {
  // 1. Aplica el middleware CORS a la solicitud
  cors(req, res, async () => {
    // 2. Solo aceptar solicitudes POST
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Método no permitido' });
    }

    // 3. Obtener el token de ID del usuario desde el header (si existe)
    const idToken = req.headers.authorization?.split('Bearer ')[1];
    let uid = null;

    try {
      if (idToken) {
        const decodedToken = await admin.auth().verifyIdToken(idToken);
        uid = decodedToken.uid;
      } else {
        // Si tu app requiere autenticación, descomenta la siguiente línea:
        // return res.status(401).json({ error: 'No autorizado. Se requiere autenticación.' });
        console.warn('Creación de empresa sin UID de usuario.');
      }

      // 4. Obtener datos del cuerpo de la solicitud
      const { name, country, currency, plan } = req.body;

      // 5. Validación básica de datos
      if (!name || !country || !currency) {
        return res.status(400).json({ error: 'Faltan campos obligatorios: nombre, país o moneda.' });
      }

      // 6. Lógica principal de creación de empresa en Firestore
      const db = admin.firestore();
      const companyRef = db.collection('companies').doc(); // Crea un ID automático
      const companyId = companyRef.id;

      const companyData = {
        id: companyId,
        name,
        country,
        currency,
        plan: plan || 'free', // Plan por defecto
        ownerId: uid, // Puede ser null si no hay autenticación
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      await companyRef.set(companyData);

      // 7. (Opcional) Crear una configuración inicial o subcolecciones
      const settingsRef = companyRef.collection('settings').doc('general');
      await settingsRef.set({
        currency,
        country,
        fiscalYearStart: '01-01',
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      console.log(`✅ Empresa creada exitosamente: ${companyId} para el usuario ${uid}`);

      // 8. Responder con éxito
      return res.status(200).json({
        success: true,
        message: 'Empresa creada exitosamente',
        companyId: companyId,
        data: companyData,
      });

    } catch (error) {
      // 9. Manejo centralizado de errores
      console.error('❌ Error en createCompany:', error);

      // Errores específicos de Firebase Auth
      if (error.code === 'auth/id-token-expired') {
        return res.status(401).json({ error: 'Token de autenticación expirado.' });
      }
      if (error.code === 'auth/argument-error') {
        return res.status(401).json({ error: 'Token de autenticación inválido.' });
      }

      // Error genérico
      return res.status(500).json({ 
        error: 'Error interno del servidor al crear la empresa.',
        details: process.env.NODE_ENV === 'development' ? error.message : undefined
      });
    }
  });
});