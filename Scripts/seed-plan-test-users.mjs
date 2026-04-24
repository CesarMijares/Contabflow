import dotenv from 'dotenv';
import admin from 'firebase-admin';

dotenv.config({ path: '.env.local' });

if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
  throw new Error('FIREBASE_SERVICE_ACCOUNT no está configurado en .env.local');
}

const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
  });
}

const auth = admin.auth();
const db = admin.firestore();
const now = admin.firestore.FieldValue.serverTimestamp();
const DEFAULT_PASSWORD = 'Contabflow123!';

const PLAN_USERS = [
  {
    plan: 'trial',
    subscriptionStatus: 'trialing',
    email: 'trial.demo@contabflow.app',
    companyName: 'ContabFlow Demo Trial',
  },
  {
    plan: 'basic',
    subscriptionStatus: 'active',
    email: 'basic.demo@contabflow.app',
    companyName: 'ContabFlow Demo Basic',
  },
  {
    plan: 'pro',
    subscriptionStatus: 'active',
    email: 'pro.demo@contabflow.app',
    companyName: 'ContabFlow Demo Pro',
  },
  {
    plan: 'enterprise',
    subscriptionStatus: 'active',
    email: 'enterprise.demo@contabflow.app',
    companyName: 'ContabFlow Demo Enterprise',
  },
];

const DEFAULT_ACCOUNTS = [
  {
    code: '1000',
    name: 'Activo corriente',
    type: 'ASSET',
    nature: 'DEBIT',
    financialGroup: 'CURRENT_ASSET',
    parentId: null,
    acceptsEntries: false,
  },
  {
    code: '1100',
    name: 'Bancos',
    type: 'ASSET',
    nature: 'DEBIT',
    financialGroup: 'CURRENT_ASSET',
    parentId: '1000',
    acceptsEntries: true,
  },
  {
    code: '2000',
    name: 'Pasivo corriente',
    type: 'LIABILITY',
    nature: 'CREDIT',
    financialGroup: 'CURRENT_LIABILITY',
    parentId: null,
    acceptsEntries: false,
  },
  {
    code: '2100',
    name: 'Cuentas por pagar',
    type: 'LIABILITY',
    nature: 'CREDIT',
    financialGroup: 'CURRENT_LIABILITY',
    parentId: '2000',
    acceptsEntries: true,
  },
  {
    code: '3000',
    name: 'Capital',
    type: 'EQUITY',
    nature: 'CREDIT',
    financialGroup: 'EQUITY',
    parentId: null,
    acceptsEntries: true,
  },
  {
    code: '4000',
    name: 'Ingresos',
    type: 'INCOME',
    nature: 'CREDIT',
    financialGroup: 'INCOME',
    parentId: null,
    acceptsEntries: true,
  },
  {
    code: '5000',
    name: 'Gastos',
    type: 'EXPENSE',
    nature: 'DEBIT',
    financialGroup: 'EXPENSE',
    parentId: null,
    acceptsEntries: true,
  },
];

async function ensureAuthUser({ email }) {
  try {
    const existing = await auth.getUserByEmail(email);
    await auth.updateUser(existing.uid, {
      password: DEFAULT_PASSWORD,
      displayName: email.split('@')[0],
      emailVerified: true,
      disabled: false,
    });
    return existing.uid;
  } catch (error) {
    if (error.code !== 'auth/user-not-found') {
      throw error;
    }

    const created = await auth.createUser({
      email,
      password: DEFAULT_PASSWORD,
      displayName: email.split('@')[0],
      emailVerified: true,
      disabled: false,
    });

    return created.uid;
  }
}

async function ensureCompanyForUser({ uid, email, companyName, plan, subscriptionStatus }) {
  const existingCompanies = await db
    .collection('companies')
    .where('ownerId', '==', uid)
    .limit(1)
    .get();

  let companyRef;

  if (existingCompanies.empty) {
    companyRef = db.collection('companies').doc();
  } else {
    companyRef = existingCompanies.docs[0].ref;
  }

  const companyId = companyRef.id;

  await companyRef.set(
    {
      id: companyId,
      name: companyName,
      country: 'EC',
      currency: 'USD',
      plan,
      subscriptionStatus,
      ownerId: uid,
      ruc: '',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    { merge: true }
  );

  await companyRef.collection('users').doc(uid).set(
    {
      role: 'owner',
      email,
      joinedAt: now,
      updatedAt: now,
    },
    { merge: true }
  );

  const batch = db.batch();
  DEFAULT_ACCOUNTS.forEach((account) => {
    const accountRef = companyRef.collection('chart_of_accounts').doc(account.code);
    batch.set(
      accountRef,
      {
        ...account,
        isActive: true,
        balance: 0,
        companyId,
        createdBy: uid,
        createdAt: now,
        updatedAt: now,
      },
      { merge: true }
    );
  });
  await batch.commit();

  await db.collection('users').doc(uid).set(
    {
      uid,
      email,
      name: email.split('@')[0],
      status: 'active',
      role: 'owner',
      plan,
      subscriptionStatus,
      companyIds: admin.firestore.FieldValue.arrayUnion(companyId),
      activeCompanyId: companyId,
      updatedAt: now,
      createdAt: now,
    },
    { merge: true }
  );

  return companyId;
}

async function main() {
  const results = [];

  for (const config of PLAN_USERS) {
    const uid = await ensureAuthUser(config);
    const companyId = await ensureCompanyForUser({
      uid,
      ...config,
    });

    results.push({
      plan: config.plan,
      email: config.email,
      password: DEFAULT_PASSWORD,
      uid,
      companyId,
    });
  }

  console.log('\nUsuarios de prueba creados/actualizados:\n');
  results.forEach((item) => {
    console.log(
      `${item.plan.toUpperCase()} | ${item.email} | ${item.password} | companyId=${item.companyId}`
    );
  });
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('Error sembrando usuarios de prueba:', error);
    process.exit(1);
  });
