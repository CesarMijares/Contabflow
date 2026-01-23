"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.finalizeCompanyCreation = exports.saveCompanyWizardStep = void 0;
const admin = require("firebase-admin");
admin.initializeApp();
var saveCompanyWizardStep_1 = require("./saveCompanyWizardStep");
Object.defineProperty(exports, "saveCompanyWizardStep", { enumerable: true, get: function () { return saveCompanyWizardStep_1.saveCompanyWizardStep; } });
var finalizeCompanyCreation_1 = require("./finalizeCompanyCreation");
Object.defineProperty(exports, "finalizeCompanyCreation", { enumerable: true, get: function () { return finalizeCompanyCreation_1.finalizeCompanyCreation; } });
//# sourceMappingURL=index.js.map