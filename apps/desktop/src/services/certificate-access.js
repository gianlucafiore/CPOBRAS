import { mayEdit } from "./collaboration.js";
import { canReadAllOperations } from "./operation-access.js";

// Issuing and paying certificates are always owner operations. A participant
// who loses their connection must still be able to close the editor.
const draftActions = new Set([
  "ops-cert-next", "ops-cert-open", "ops-cert-resume", "ops-cert-approved",
  "ops-cert-add-extra", "ops-cert-remove-extra", "ops-cert-preliminary",
]);

export function canEditCertificates(state) {
  return !state.remoteProject || (state.view === "operations" &&
    mayEdit(state, "certificates") && canReadAllOperations(state) &&
    state.estimates?.some(e => e.id === state.estimateId && e.issued));
}

export function remoteCertificateActionAllowed(state, button) {
  const action = button.dataset.action;
  if (action === "ops-cert-close") return state.view === "operations";
  return draftActions.has(action) && canEditCertificates(state);
}

export function remoteCertificateFormAllowed(state, field) {
  return (field.form?.id === "certificate-workflow-form" ||
    (["cert-start", "cert-end"].includes(field.name) && field.closest?.(".contract-certificates"))) &&
    canEditCertificates(state);
}
