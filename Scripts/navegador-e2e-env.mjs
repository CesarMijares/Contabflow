// Variables de entorno de las pruebas de navegador para GitHub Actions (escribe en $GITHUB_ENV).
// La cuenta de servicio es FICTICIA: una llave generada en cada corrida, válida solo para los
// emuladores de Firebase (proyecto demo-contabflow). No es un secreto ni da acceso a nada real.
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const cuenta = {
  type: 'service_account',
  project_id: 'demo-contabflow',
  private_key_id: randomBytes(8).toString('hex'),
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  client_email: 'e2e@demo-contabflow.iam.gserviceaccount.com',
  client_id: '1',
  token_uri: 'https://oauth2.googleapis.com/token',
};
const vars = {
  FIREBASE_SERVICE_ACCOUNT: JSON.stringify(cuenta),
  FIRMA_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
};
const destino = process.env.GITHUB_ENV;
if (!destino) throw new Error('Solo para GitHub Actions (falta GITHUB_ENV).');
for (const [k, v] of Object.entries(vars)) {
  const fin = `FIN_${randomBytes(6).toString('hex')}`;
  appendFileSync(destino, `${k}<<${fin}\n${v}\n${fin}\n`);
}
