"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.defaultChartOfAccounts = void 0;
// Este archivo exporta el plan de cuentas por defecto como un array de objetos.
// Al ser un archivo TypeScript, se garantiza su inclusión en el build final de la Cloud Function.
exports.defaultChartOfAccounts = [
    { "code": "1000", "name": "Efectivo", "type": "ASSET", "nature": "DEBIT", "parentId": null },
    { "code": "1100", "name": "Bancos", "type": "ASSET", "nature": "DEBIT", "parentId": null },
    { "code": "1200", "name": "Cuentas por Cobrar", "type": "ASSET", "nature": "DEBIT", "parentId": null },
    { "code": "2000", "name": "Cuentas por Pagar", "type": "LIABILITY", "nature": "CREDIT", "parentId": null },
    { "code": "3000", "name": "Capital", "type": "EQUITY", "nature": "CREDIT", "parentId": null },
    { "code": "4000", "name": "Ingresos", "type": "INCOME", "nature": "CREDIT", "parentId": null },
    { "code": "5000", "name": "Gastos", "type": "EXPENSE", "nature": "DEBIT", "parentId": null }
];
//# sourceMappingURL=default-chart-of-accounts.js.map