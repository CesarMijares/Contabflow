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

const db = admin.firestore();
const now = admin.firestore.FieldValue.serverTimestamp();
const DEMO_EMAIL = 'enterprise.demo@contabflow.app';
const DEMO_REF = {
  module: 'form102-demo',
  operationId: 'form102-demo-2025',
};

async function getDemoCompanyId() {
  const userSnap = await db.collection('users').where('email', '==', DEMO_EMAIL).limit(1).get();
  if (userSnap.empty) {
    throw new Error(`No existe el usuario demo ${DEMO_EMAIL}. Ejecuta primero Scripts/seed-plan-test-users.mjs`);
  }

  const user = userSnap.docs[0].data();
  if (!user.activeCompanyId) {
    throw new Error(`El usuario demo ${DEMO_EMAIL} no tiene activeCompanyId.`);
  }

  return {
    uid: userSnap.docs[0].id,
    companyId: user.activeCompanyId,
  };
}

async function ensureAccount(companyRef, uid, account) {
  await companyRef.collection('chart_of_accounts').doc(account.code).set(
    {
      ...account,
      id: account.code,
      companyId: companyRef.id,
      isActive: true,
      balance: 0,
      createdBy: uid,
      createdAt: now,
      updatedAt: now,
    },
    { merge: true }
  );
}

function line(account, debe, haber, detail) {
  return {
    accountId: account.code,
    accountCode: account.code,
    accountName: account.name,
    debe,
    haber,
    detalle: detail,
    createdAt: now,
  };
}

function totals(lines) {
  return lines.reduce(
    (sum, item) => ({
      debe: sum.debe + Number(item.debe || 0),
      haber: sum.haber + Number(item.haber || 0),
    }),
    { debe: 0, haber: 0 }
  );
}

async function createEntry(companyRef, uid, payload) {
  const entryRef = companyRef.collection('journal_entries').doc(payload.id);
  const existing = await entryRef.get();
  if (existing.exists) {
    return { id: payload.id, skipped: true };
  }

  const entryTotals = totals(payload.lines);
  if (Math.round(entryTotals.debe * 100) !== Math.round(entryTotals.haber * 100)) {
    throw new Error(`El asiento ${payload.id} no está cuadrado.`);
  }

  const batch = db.batch();
  batch.set(entryRef, {
    companyId: companyRef.id,
    date: payload.date,
    description: payload.description,
    status: 'POSTED',
    source: 'seed',
    ref: DEMO_REF,
    totals: entryTotals,
    lineCount: payload.lines.length,
    isBalanced: true,
    validationErrors: [],
    createdBy: uid,
    createdAt: now,
    updatedAt: now,
  });

  payload.lines.forEach((item, index) => {
    batch.set(companyRef.collection('journal_lines').doc(`${payload.id}-${index + 1}`), {
      entryId: entryRef.id,
      ...item,
    });
  });

  await batch.commit();
  return { id: payload.id, skipped: false };
}

async function main() {
  const { uid, companyId } = await getDemoCompanyId();
  const companyRef = db.collection('companies').doc(companyId);

  const accounts = {
    bank: {
      code: '1100',
      name: 'Bancos',
      type: 'ASSET',
      nature: 'DEBIT',
      financialGroup: 'CURRENT_ASSET',
      parentId: '1000',
      acceptsEntries: true,
    },
    receivables: {
      code: '1200',
      name: 'Cuentas por cobrar',
      type: 'ASSET',
      nature: 'DEBIT',
      financialGroup: 'CURRENT_ASSET',
      parentId: '1000',
      acceptsEntries: true,
    },
    inventory: {
      code: '1300',
      name: 'Inventario de mercadería',
      type: 'ASSET',
      nature: 'DEBIT',
      financialGroup: 'CURRENT_ASSET',
      parentId: '1000',
      acceptsEntries: true,
    },
    payable: {
      code: '2100',
      name: 'Cuentas por pagar',
      type: 'LIABILITY',
      nature: 'CREDIT',
      financialGroup: 'CURRENT_LIABILITY',
      parentId: '2000',
      acceptsEntries: true,
    },
    equity: {
      code: '3000',
      name: 'Capital',
      type: 'EQUITY',
      nature: 'CREDIT',
      financialGroup: 'EQUITY',
      parentId: null,
      acceptsEntries: true,
    },
    income: {
      code: '4000',
      name: 'Ingresos por ventas',
      type: 'INCOME',
      nature: 'CREDIT',
      financialGroup: 'INCOME',
      parentId: null,
      acceptsEntries: true,
    },
    expenses: {
      code: '5000',
      name: 'Gastos operativos',
      type: 'EXPENSE',
      nature: 'DEBIT',
      financialGroup: 'EXPENSE',
      parentId: null,
      acceptsEntries: true,
    },
  };

  for (const account of Object.values(accounts)) {
    await ensureAccount(companyRef, uid, account);
  }

  const entries = [
    {
      id: 'seed-form102-2025-001',
      date: '2025-01-01',
      description: 'Demo 102 2025 - aporte inicial de capital',
      lines: [
        line(accounts.bank, 8000, 0, 'Aporte inicial'),
        line(accounts.equity, 0, 8000, 'Capital inicial'),
      ],
    },
    {
      id: 'seed-form102-2025-002',
      date: '2025-03-15',
      description: 'Demo 102 2025 - compra de inventario a crédito',
      lines: [
        line(accounts.inventory, 6000, 0, 'Inventario para venta'),
        line(accounts.payable, 0, 6000, 'Proveedor demo'),
      ],
    },
    {
      id: 'seed-form102-2025-003',
      date: '2025-07-20',
      description: 'Demo 102 2025 - ventas anuales gravadas',
      lines: [
        line(accounts.receivables, 32000, 0, 'Clientes demo'),
        line(accounts.income, 0, 32000, 'Ventas demo'),
      ],
    },
    {
      id: 'seed-form102-2025-004',
      date: '2025-10-31',
      description: 'Demo 102 2025 - gastos operativos anuales',
      lines: [
        line(accounts.expenses, 9000, 0, 'Gastos deducibles demo'),
        line(accounts.bank, 0, 9000, 'Pago gastos demo'),
      ],
    },
  ];

  const results = [];
  for (const entry of entries) {
    results.push(await createEntry(companyRef, uid, entry));
  }

  console.log(
    JSON.stringify(
      {
        companyId,
        email: DEMO_EMAIL,
        created: results.filter((item) => !item.skipped).length,
        skipped: results.filter((item) => item.skipped).length,
        entries: results,
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
