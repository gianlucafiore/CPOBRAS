import { mayEdit } from "./collaboration.js";

// Keep the editor allowlist independent of permissions for viewing and printing.
// A price editor cannot save organization templates or create catalog resources.
export const sharedProfileFields = new Set([
  "building_type", "estimated_area", "estimated_dimensions", "description",
  "address", "province", "locality", "start_date", "end_date", "status",
]);

const priceActions = new Set([
  "price-save", "price-restore-draft", "price-add-row", "price-delete-row",
  "price-up", "price-down", "price-mode", "price-link-indirect-duration",
  "price-add-group", "price-add-item", "price-edit-item", "price-delete-item",
]);
const planActions = new Set([
  "plan-new", "plan-edit", "plan-delete", "plan-split", "plan-split-cancel",
  "plan-add-line", "plan-arrange", "plan-connect-from", "plan-connect-to",
  "plan-connect-cancel", "plan-erase-cancel", "plan-erase-edge",
  "plan-add-assignment", "plan-remove-assignment",
  "plan-add-dependency", "plan-remove-dependency",
  "plan-calendar-prev", "plan-calendar-next", "plan-calendar-toggle",
  "plan-calendar-override", "plan-calendar-remove", "plan-cut-date", "plan-finance-mark",
]);
const bookActions = new Set([
  "ops-book-edit", "ops-book-cancel", "ops-book-confirm",
]);

function canReadBook(state) {
  const permissions = state.remoteProject?.data.permissions;
  return state.view === "operations" && (permissions?.site_book ?? permissions?.operations ?? true);
}

function canPrice(state) {
  return mayEdit(state, "price") && Boolean(
    state.estimates?.some(e => e.id === state.estimateId && !e.issued),
  );
}

export function remoteSectionActionAllowed(state, button) {
  const action = button.dataset.action;
  if (action === "manage-cancel" && button.closest?.(".physical-profile-editor")) return true;
  if (["plan-split-cancel", "plan-erase-cancel", "ops-book-cancel"].includes(action)) return true;
  if (action === "ops-book-page") return canReadBook(state);
  if (planActions.has(action)) return state.view === "planning" && mayEdit(state, "planning");
  if (bookActions.has(action)) return state.view === "operations" && mayEdit(state, "site_book");
  if (action === "price-add-direct" || (action === "pick-resource" && button.closest?.("#price-direct-form")))
    return canPrice(state) && state.remoteProject?.data.permissions?.resources === true;
  return priceActions.has(action) && canPrice(state);
}

export function remoteSectionFormAllowed(state, field) {
  const form = field.form?.id;
  if (form === "management-form" && field.form?.classList?.contains("physical-profile-editor") && field.form.querySelector?.("[data-profile-save-status]"))
    return state.view === "management" && mayEdit(state, "project_data") &&
      (field.name === "name" || field.type === "submit" ||
        (field.name?.startsWith("attr-") && sharedProfileFields.has(field.name.slice(5))));
  if (form === "site-book-form")
    return state.view === "operations" && mayEdit(state, "site_book");
  if (form === "site-book-print-form") return canReadBook(state);
  if (["planning-task-form", "planning-split-form", "planning-settings", "planning-finance"].includes(form))
    return state.view === "planning" && mayEdit(state, "planning");
  if (form === "price-item-form" || form === "price-direct-form")
    return canPrice(state);
  return !form && Boolean(field.closest?.(".price-workspace,.direct-costs-panel")) && canPrice(state);
}
