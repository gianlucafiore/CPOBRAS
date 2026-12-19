import { mayEdit } from "./collaboration.js";

// Only immutable documents posted through post_operation are available here.
// Payments, attachments, quotations and certificates have separate workflows.
const kindsByArea = {
  materials: [
    "request", "purchase_order", "service_order", "stock_opening", "receipt",
    "service_receipt", "consumption", "return", "transfer",
  ],
  subcontracts: ["subcontract"],
  accounting: ["payable", "receivable", "retention_payable", "retention_receivable", "forecast"],
};

export function canReadAllOperations(state) {
  return !Object.values(state.remoteProject?.data.permissions || {}).includes(false);
}

export function operationResource(state, { operation, proof } = {}) {
  if (!operation) return null;
  if (state.remoteProject && (
    !canReadAllOperations(state) || operation.project_id !== state.projectId ||
    proof || operation.photos?.length || operation.price_cost
  )) return null;
  return Object.keys(kindsByArea).find(area => kindsByArea[area].includes(operation.kind)) || null;
}

export function mayPostOperation(state, area, kind) {
  return Object.hasOwn(kindsByArea, area) && kindsByArea[area].includes(kind) &&
    mayEdit(state, area) && canReadAllOperations(state);
}

export function remoteOperationActionAllowed(state, button) {
  if (state.view !== "operations") return false;
  const { action, area, kind } = button.dataset;
  if (action === "ops-cancel-document") return true;
  if (action === "ops-new") return mayPostOperation(state, area, kind);
  return ["ops-add-line", "ops-remove-line"].includes(action) &&
    remoteOperationFormAllowed(state, button);
}

export function remoteOperationFormAllowed(state, field) {
  if (state.view !== "operations" || field.form?.id !== "operation-form") return false;
  const { area, kind } = field.form.dataset;
  return mayPostOperation(state, area, kind);
}
