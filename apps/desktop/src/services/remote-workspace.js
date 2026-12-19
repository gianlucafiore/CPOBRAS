import { uiText } from "./interface-language.js";
import { multiplyDecimals, sumDecimals } from "../decimal.js";
import { remoteCertificateActionAllowed, remoteCertificateFormAllowed } from "./certificate-access.js";
import { remoteOperationActionAllowed, remoteOperationFormAllowed } from "./operation-access.js";
import { editableAction, editableDialog, mayEdit } from "./collaboration.js";
import { remoteSectionActionAllowed, remoteSectionFormAllowed } from "./section-access.js";
export const permissionLabels = {
  budget: "Presupuesto",
  price: "Determinación de precio",
  resources: "Insumos y composiciones",
  materials: "Materiales y Acopio",
  subcontracts: "Subcontrataciones",
  site_book: "Libro de obra",
  certificates: "Certificaciones",
  accounting: "Finanzas y tablero financiero",
  planning: "Planificación",
  project_data: "Proyecto",
};
export const allPermissions = () => ({operations:true,...Object.fromEntries(Object.keys(permissionLabels).map(k=>[k,true]))});
export const permissionsFor = state => {
 const raw=state.remoteProject?.data?.permissions || {},p={...allPermissions(),...raw};
 for(const key of ["materials","subcontracts","site_book"])p[key]=raw[key] ?? raw.operations ?? true;
 p.certificates=raw.certificates ?? ((raw.operations ?? true)&&(raw.accounting ?? true));
 p.operations=p.materials||p.subcontracts||p.site_book||p.certificates;
 return p;
};
export const operationPermission = tab => ({purchases:"materials",contracts:"subcontracts",production:"site_book",certificates:"certificates",finance:"accounting",dashboard:"accounting"})[tab];
export const mayRead = (state, key) =>
  !state.remoteProject || permissionsFor(state)[key];
const clone = (value) => structuredClone(value);
export function createRemoteInvoke(nativeInvoke, state, live) {
  return async function invoke(command, args = {}) {
    const remote = state.remoteProject;
    if (live?.handles(command, args)) return live.apply(command, args);
    if (!remote) return nativeInvoke(command, args);
    const d = remote.data,
      p = permissionsFor(state);
    const requirePermission = (key) => {
      if (!p[key]) throw new Error(uiText("El propietario no autorizó este apartado."));
    };
    const budget = () => {
      const b = d.budgets.find(
        (b) => b.estimate.id === (args.estimateId || state.estimateId),
      );
      if (!b)
        throw new Error(uiText("El presupuesto no pertenece a la copia abierta."));
      return b;
    };
    if (args.projectId && args.projectId !== d.project.id)
      throw new Error(uiText("La consulta no pertenece a la obra externa abierta."));
    const projected = () => {
      switch (command) {
        case "get_general_calendar":return {revision:0,nonworking_weekdays:d.planning?.plan.calendar.nonworking_weekdays||[5,6],exceptions:d.planning?.plan.calendar.exceptions||{}};
        case "list_index_points":return [];
        case "get_adjustment_agreement":requirePermission("price");return budget().adjustment_agreement||{revision:0,definition:null};
        case "certification_overview":return budget().certification_overview||[];
        case "pending_adjustment_differences":
        case "list_certificate_drafts":
        case "available_progress": {
          if (!mayEdit(state, "certificates") || !(args.estimateId || state.estimateId)) return [];
          const key = command === "list_certificate_drafts" ? "certificate_drafts" : command;
          return budget()[key] || [];
        }
        case "list_quotation_requests":return d.quotation_requests||[];
        case "list_quote_responses":return (d.quotation_responses||[]).filter(r=>r.request_id===args.requestId);
        case "list_quote_files":return [];
        case "award_balances":return [];
        case "list_supplier_orders":return args.kind==='material'?d.material_orders||[]:d.work_orders||[];
        case "list_site_entries":{requirePermission('site_book');const rows=d.site_book||[],page=Math.min(args.page||0,Math.max(0,Math.ceil(rows.length/30)-1));return {entries:rows.slice(page*30,page*30+30),total:rows.length,page};}
        case "print_site_entries":{requirePermission('site_book');return (d.site_book||[]).filter(r=>r.confirmed_at&&(!args.from||r.created_at.slice(0,10)>=args.from)&&(!args.to||r.created_at.slice(0,10)<=args.to)&&(!args.first||r.number>=args.first)&&(!args.last||r.number<=args.last)).slice().reverse();}
        case "issued_certificate_sheet":{const sheet=d.budgets.flatMap(b=>b.certificate_sheets||[]).find(s=>s.operation.id===args.id);if(!sheet)throw new Error(uiText("El propietario no incluyó este certificado en la copia compartida"));requirePermission(sheet.operation.kind === "subcertificate" ? "subcontracts" : "certificates");return sheet;}
        case "list_project_estimates":
          return d.budgets.map(({ estimate }) => ({ ...estimate, currency: estimate.currency?.toUpperCase() }));
        case "get_estimate_metadata":return p.budget?(budget().metadata||{}):{};
        case "list_measured_lines":return p.budget?(budget().measured_line_ids||[]):[];
        case "list_project_attachments":return [];
        case "list_estimate_lines":
          return budget().document.lines.map((l) => ({
            ...l,
            has_excluded_components: p.resources && (budget().document.line_analyses||[]).some(a=>a.id===l.analysis_id&&a.components.some(c=>c.included===false)),
            unit_cost: l.unit_cost_snapshot,
            total: multiplyDecimals(l.quantity, l.unit_cost_snapshot),
          }));
        case "list_budget_sections":
          return budget().document.sections;
        case "list_line_sections":
          return budget().document.assignments.map(([line_id, section_id]) => ({
            line_id,
            section_id,
          }));
        case "get_estimate_pricing":
          return p.price ? budget().document.rates : {};
        case "priced_estimate_total":
          return p.price
            ? budget().pricing.calculation?.breakdown || budget().totals || {}
            : budget().totals || {};
        case "get_price_definition":
          requirePermission("price");
          return budget().pricing;
        case "calculate_price_definition":
          requirePermission("price");
          return budget().pricing.calculation;
        case "list_budget_templates":
        case "list_price_templates":
          return [];
        case "get_estimate_resource_prices":
          return p.resources ? budget().resource_prices || {} : {};
        case "get_analysis_details": {
          requirePermission("resources");
          const a = d.budgets
            .flatMap((b) => b.document.line_analyses || [])
            .find((a) => a.id === args.analysisId);
          if (!a) throw new Error(uiText("Composición no incluida en esta copia."));
          const components = a.components.map((c) => ({
            ...c,
            kind: String(c.kind).toLowerCase(),
            quantity: c.quantity_per_unit,
            total: c.included===false?"0":multiplyDecimals(c.quantity_per_unit, c.unit_price),
          }));
          return {
            ...a,
            components,
            unit_cost: sumDecimals(components.map((c) => c.total)),
          };
        }
        case "list_takeoffs":
          return budget().document.takeoffs.filter(
            (t) => t.line_id === args.lineId,
          ).map(t => ({
            ...t,
            quantity: [t.factor, t.length, t.width, t.height, t.sign].reduce(multiplyDecimals),
          }));
        case "get_project_plan":
          requirePermission("planning");
          return d.planning;
        case "list_plan_baselines":
          requirePermission("planning");
          return d.baselines;
        case "list_plan_revisions":
          requirePermission("planning");
          return d.plan_revisions || [];
        case "list_management_records":
          return [
            ...(d.records || []),
            ...(d.parties || []).filter(Boolean),
          ].filter(
            (r, i, a) =>
              r.kind === args.kind && a.findIndex((x) => x.id === r.id) === i,
          );
        case "list_change_events":
          return [];
        case "list_operations":
          return d.operations;
        case "list_warehouses":
          return d.warehouses;
        case "stock_balances":
          return d.stock;
        case "operations_report": {
          if (!p.operations && !p.accounting)
            throw new Error(uiText("Sin acceso a gestión."));
          const b = args.estimateId ? budget() : d.budgets[0];
          return (
            b?.report || {
              project_id: d.project.id,
              name: d.project.name,
              as_of: d.as_of || "",
              estimate_id: args.estimateId || null,
              summaries: [],
              cash_flow: [],
              production: [],
              costs: [],
              section_results: [],
              quotes: [],
              needs: [],
              alerts: [
                "Esta copia no incluye el informe detallado. Actualizá cuando el propietario tenga la nueva versión.",
              ],
              scheduled_finish: null,
              planned_percent: null,
            }
          );
        }
        case "get_budget_presentation":
          requirePermission("budget");
          return {revision:0,data:budget().document.presentation||{memory:"",print_options:{}}};
        case "get_budget_print_data":
          if (!budget().print_data)
            throw new Error(
              uiText("La copia no incluye los datos necesarios para esta impresión."),
            );
          return budget().print_data;
        case "export_budget_document":
          requirePermission("budget");
          return budget().document;
        case "get_print_profile":
          return {
            revision: d.organization.revision,
            profile: d.organization.profile,
          };
        case "list_resources":
          return p.resources
            ? d.resources
                .filter(Boolean)
                .map((r) => ({
                  ...r,
                  kind: String(r.kind || "material").toLowerCase(),
                }))
            : [];
        case "list_analyses":
          return p.resources
            ? d.budgets
                .filter(b => b.estimate.currency?.toUpperCase() === "ARS")
                .flatMap((b) => b.document.line_analyses || [])
                .map((a) => ({
                  ...a,
                  unit_cost: sumDecimals(
                    a.components.map((c) =>
                      c.included===false?"0":multiplyDecimals(c.quantity_per_unit, c.unit_price),
                    ),
                  ),
                }))
            : [];
        default:
          throw new Error(uiText("La obra externa es de solo lectura."));
      }
    };
    if (
      [
        "p2p_status",
        "p2p_projects",
        "p2p_read",
        "p2p_sync",
        "write_export",
        "save_export_file",
        "open_export_pdf",
        "preview_pdf",
      ].includes(command)
    )
      return nativeInvoke(command, args);
    if (command === "calculate_price_definition" && mayEdit(state, "price")) {
      requirePermission("price");
      return nativeInvoke(command, {
        estimateId: args.estimateId, definition: args.definition,
        externalDirect: String(budget().pricing.direct),
      });
    }
    if (command === "calculate_schedule") {
      requirePermission("planning");
      return nativeInvoke(command, args);
    }
    return clone(projected());
  };
}
const viewActions = new Set(["memory-preview",
  "agreement-open", "agreement-close", "plan-overview-refresh", "plan-finance-conditions",
  "go-home",
  "open-workspace",
  "budget-tools-back",
  "open-price-determination",
  "open-operations",
  "open-planning",
  "open-management",
  "open-budget-printing",
  "select-line",
  "select-section",
  "panel",
  "toggle-section",
  "dismiss-toast",
  "close-modal",
  "price-back",
  "price-select",
  "price-reload",
  "price-export",
  "price-close-modal",
  "plan-edit",
  "plan-view",
  "plan-export-pdf",
  "budget-lines-pdf",
  "budget-lines-xlsx",
  "budget-resources-xlsx",
  "budget-resources-pdf",
  "plan-gantt-prev",
  "plan-gantt-next",
  "plan-gantt-start",
  "plan-gantt-today",
  "plan-calendar-prev",
  "plan-calendar-next",
    "plan-center",
    "plan-zoom-in",
    "plan-zoom-out",
  "plan-cancel",
  "manage-edit",
  "manage-dashboard",
  "manage-directories",
  "manage-dashboard-profile",
  "manage-dashboard-budget",
  "manage-map-expand",
  "manage-map-close",
    "manage-map-zoom-in",
    "manage-map-zoom-out",
    "manage-map-center",
  "ops-tab",
  "ops-detail",
  "manage-dashboard-budget",
  "ops-rfq-select",
  "ops-rfq-provider-menu",
  "ops-rfq-close-popover",
  "ops-rfq-export",
  "ops-cert-contract",
  "ops-cert-contract-close",
  "ops-cert-pdf",
  "ops-cert-refresh",
  "ops-open-detail",
  "ops-close-detail",
  "ops-refresh",
  "ops-export",
  "printing-export",
  "printing-open-pdf",
  "printing-back",
]);
export function remoteActionAllowed(state, button) {
  if (!state.remoteProject) return true;
  const a = button.dataset.action;
  if (a === "close-modal" && state.modal?.kind === "budget-lines-pdf") return true;
  if (editableAction(state, a) || remoteSectionActionAllowed(state, button) ||
      remoteOperationActionAllowed(state, button) || remoteCertificateActionAllowed(state, button)) return true;
  if (!viewActions.has(a)) return false;
  const p = permissionsFor(state);
  if (["ops-cert-contract","ops-cert-contract-close"].includes(a) && !p.subcontracts) return false;
  if (["open-workspace", "budget-lines-pdf", "budget-lines-xlsx"].includes(a) && !p.budget) return false;
  if(a === "agreement-open" && !p.price)return false;
  if(["plan-finance-conditions","plan-overview-refresh"].includes(a) && !p.accounting)return false;
  if (a === "open-price-determination" && !p.price) return false;
  if (["open-planning", "plan-export-pdf"].includes(a) && !p.planning) return false;
  if (["budget-resources-xlsx", "budget-resources-pdf"].includes(a) && !p.resources) return false;
  if (a === "open-management" && !p.project_data) return false;
  if (a === "open-operations" && !p.operations && !p.accounting) return false;
  if (
    a === "panel" &&
    ["acu", "resources"].includes(button.dataset.panel) &&
    !p.resources
  )
    return false;
  if (a === "panel" && button.dataset.panel === "summary" && !p.price)
    return false;
  if (a === "ops-tab" && !p[operationPermission(button.dataset.tab)])
    return false;
  if (
    a === "ops-tab" &&
    !["finance", "dashboard"].includes(button.dataset.tab) &&
    !p.operations
  )
    return false;
  return true;
}
function editableProjectField(state, field) {
  return editableDialog(state, field) || remoteSectionFormAllowed(state, field) ||
    remoteOperationFormAllowed(state, field) || remoteCertificateFormAllowed(state, field);
}
export function protectRemoteControls(root, state) {
  if (!state.remoteProject) return;
  const p = permissionsFor(state);
  for (const button of root.querySelectorAll("button[data-action]")) {
    if (!remoteActionAllowed(state, button)) {
      button.disabled = true;
      button.title = "Obra externa de solo lectura o apartado no autorizado";
    }
  }
  for (const button of root.querySelectorAll("[data-action=manage-edit]"))
    button.textContent = uiText("Ver ficha");
  for (const title of root.querySelectorAll(
    "#management-form h2,#planning-task-form h2",
  ))
    if (!mayEdit(state, title.closest("#planning-task-form") ? "planning" : "project_data"))
      title.textContent = title.textContent.replace(/^Editar/, "Consultar");
  for (const field of root.querySelectorAll(
    "main input,main textarea,main select,.operations-page input,.operations-page textarea,.operations-page select",
  )) {
    const allowed =
      editableProjectField(state, field) ||
      field.matches("[data-search]") ||
      [
        "planning-baseline",
        "calendar-month",
        "pert-query",
        "planning-history",
        "management-kind",
        "ops-report-scope",
        "ops-kind",
      ].includes(field.name) ||
      state.view === "budget-printing";
    if (!allowed) field.disabled = true;
  }
  const scope = root.querySelector("[name=ops-report-scope]");
  if (scope)
    for (const option of scope.options) {
      if (
        (!p.accounting &&
          ["summary", "cash", "costs", "sections"].includes(option.value)) ||
        (!p.resources && ["needs", "stock"].includes(option.value))
      )
        option.hidden = true;
    }
  for (const submit of root.querySelectorAll("form button[type=submit]"))
    if (state.view !== "budget-printing" && !(p.budget && submit.form?.id === "budget-lines-pdf-form")
        && !editableProjectField(state, submit)) submit.disabled = true;
  for (const node of root.querySelectorAll("[draggable=true]"))
    if (!(node.matches(".line-drag-handle,.section-drag-handle") && mayEdit(state, "budget")) &&
        !(node.matches("[data-price-drag]") && mayEdit(state, "price")) &&
        !(node.matches("[data-pert-line]") && mayEdit(state, "planning"))) node.draggable = false;
  if (!p.accounting)
    root
      .querySelectorAll("[data-action=ops-tab][data-tab=finance]")
      .forEach((b) => (b.hidden = true));
  if (!p.operations)
    root
      .querySelectorAll("[data-action=ops-tab]:not([data-tab=finance])")
      .forEach((b) => (b.hidden = true));
  if (!p.resources)
    root
      .querySelectorAll(
        "[data-action=panel][data-panel=acu],[data-action=panel][data-panel=resources]",
      )
      .forEach((b) => (b.hidden = true));
  if (!p.price)
    root
      .querySelectorAll("[data-action=panel][data-panel=summary]")
      .forEach((b) => (b.hidden = true));
}
