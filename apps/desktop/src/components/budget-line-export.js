import { money } from "../decimal.js";
import {
  budgetLineCells,
  budgetLineColumns,
  budgetLineExcel,
  budgetLinePdf,
  budgetLineReport,
} from "../services/budget-line-report.js";
import { uiHtml, uiText } from "../services/interface-language.js";
import { mayRead } from "../services/remote-workspace.js";
import { e } from "./helpers.js";

export function budgetLineExportButtons(disabled) {
  const printLabel = uiHtml("Imprimir partidas en PDF");
  const excelLabel = uiHtml("Exportar partidas a Excel");
  const unavailable = disabled ? "disabled" : "";
  return `<button type="button" class="icon-btn budget-line-export" data-action="budget-lines-pdf" title="${printLabel}" aria-label="${printLabel}" ${unavailable}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8V3h12v5M6 17H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v7H6zM17 12h2"/></svg>
  </button>
  <button type="button" class="icon-btn budget-line-export" data-action="budget-lines-xlsx" title="${excelLabel}" aria-label="${excelLabel}" ${unavailable}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h10l4 4v14H5zM15 3v5h4M8 12h8M8 16h8M12 12v7"/></svg>
  </button>`;
}

function previewTable({ report, includeValues }) {
  const columns = budgetLineColumns(includeValues);
  const rows = report.rows.map(row => `<tr class="${row.kind === "section" ? "print-section" : ""}">
    ${budgetLineCells(row, includeValues).map(cell => `<td>${e(cell)}</td>`).join("")}
  </tr>`).join("");
  return `<table class="data-grid">
    <thead><tr>${columns.map(label => `<th scope="col">${e(label)}</th>`).join("")}</tr></thead>
    <tbody>${rows || `<tr><td colspan="${columns.length}">${uiHtml("No hay partidas disponibles.")}</td></tr>`}</tbody>
    ${includeValues ? `<tfoot><tr><th scope="row" colspan="${columns.length - 1}">${uiHtml("Total de partidas")}</th><td>${e(report.currency)} ${money(report.total)}</td></tr></tfoot>` : ""}
  </table>`;
}

export function budgetLinePdfDialog(preview) {
  const { report, includeValues, openError } = preview;
  const label = uiHtml("Imprimir partidas en PDF");
  return `<div class="modal-overlay">
    <div class="dialog-shell wide" role="dialog" aria-modal="true" aria-label="${label}">
      <div class="dialog-header"><h2>${label}</h2><button type="button" class="close-dialog" data-action="close-modal" aria-label="${uiHtml("Cerrar")}">×</button></div>
      <form id="budget-lines-pdf-form" class="dialog-body budget-line-pdf-form">
        <div class="budget-line-report-heading"><strong title="${e(report.title)}">${e(report.title)}</strong><small title="${e(report.projectName)}">${e(report.projectName)}</small></div>
        <label class="budget-line-values"><input type="checkbox" name="budget-line-values" ${includeValues ? "checked" : ""}> ${uiHtml("Incluir precios e importes")}</label>
        <div class="budget-line-preview" data-budget-line-preview>${previewTable(preview)}</div>
        <p class="feature-error" role="alert">${e(openError)}</p>
        <div class="dialog-actions"><button type="button" class="btn" data-action="close-modal">${uiHtml("Cerrar")}</button><button type="submit" class="btn primary">${uiHtml("Guardar PDF")}</button></div>
      </form>
    </div>
  </div>`;
}

export function createBudgetLineExports({ invoke, state, currentEstimate, currentProject, openModal, render }) {
  async function save(report, format, bytes) {
    const title = [...report.title.replace(/[^\p{L}\p{N} ._-]/gu, "-").trim()].slice(0, 45).join("");
    const result = await invoke("save_export_file", {
      name: title ? `Partidas - ${title}.${format}` : `Partidas.${format}`,
      bytes: Array.from(bytes),
      openAfter: format === "pdf",
    });
    if (result?.path) state.message = { text: uiText("Guardado en"), path: result.path };
    return result;
  }

  async function act(action) {
    const estimate = currentEstimate();
    if (!estimate || state.view !== "workspace" || state.modal || !mayRead(state, "budget")) return;
    const { lines, sections, assignments } = state;
    const report = budgetLineReport({ estimate, project: currentProject(), lines, sections, assignments });
    if (action === "budget-lines-pdf") {
      openModal("budget-lines-pdf", { report, includeValues: true });
      return;
    }
    state.busy = true;
    try {
      const result = await save(report, "xlsx", await budgetLineExcel(report));
      if (result) render();
    } finally {
      state.busy = false;
    }
  }

  function change(target) {
    if (target.name !== "budget-line-values" || state.modal?.kind !== "budget-lines-pdf") return false;
    const preview = state.modal.record;
    preview.includeValues = target.checked;
    target.form.querySelector("[data-budget-line-preview]").innerHTML = previewTable(preview);
    return true;
  }

  async function submit() {
    if (state.modal?.kind !== "budget-lines-pdf" || !mayRead(state, "budget")) return;
    const preview = state.modal.record;
    const { report, includeValues } = preview;
    const result = await save(report, "pdf", await budgetLinePdf(report, includeValues));
    if (!result) return;
    preview.openError = result.open_error;
    render();
  }

  return { act, change, submit };
}
