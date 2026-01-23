const functions = require('firebase-functions');
const admin = require('firebase-admin');
const cors = require('cors')({ origin: true });

admin.initializeApp();

exports.createCompany = functions.https.onRequest((req, res) => {
  cors(req, res, async () => {
    try {
      // 1. Solo aceptar POST
      if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Método no permitido' });
      }

      // 2. Obtener y validar datos básicos
      const { nombre, pais, moneda, plan } = req.body;
      if (!nombre || !pais || !moneda) {
        return res.status(400).json({ error: 'Faltan campos obligatorios' });
      }

      // 3. Lógica de creación (adaptada a tu estructura de datos)
      const db = admin.firestore();
      const nuevaEmpresaRef = db.collection('empresas').doc();
      
      const datosEmpresa = {
        id: nuevaEmpresaRef.id,
        nombre,
        pais,
        moneda,
        plan: plan || 'free',
        fechaCreacion: admin.firestore.FieldValue.serverTimestamp(),
      };

      await nuevaEmpresaRef.set(datosEmpresa);

      // 4. Respuesta de éxito
      return res.status(200).json({
        success: true,
        message: 'Empresa creada',
        empresaId: nuevaEmpresaRef.id,
      });

    } catch (error) {
      console.error('Error en createCompany:', error);
      return res.status(500).json({ error: 'Error interno del servidor' });
    }
  });
});