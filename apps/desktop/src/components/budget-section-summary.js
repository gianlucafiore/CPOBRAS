import { compareDecimals, money, numeric } from "../decimal.js";
import { uiHtml, uiText } from "../services/interface-language.js";
import { e, kindName } from "./helpers.js";

function categoryName(kind) {
  if (kind === "unallocated") return uiText("Sin desglose");
  if (kind === "other") return uiText("Otros insumos");
  return kindName(kind);
}

function resourceTable(resources) {
  if (!resources.length) return `<p class="section-summary-note">${uiHtml("Este rubro no tiene insumos registrados.")}</p>`;
  return `<div class="section-resource-scroll">
    <table class="mini-table section-resource-table" aria-label="${uiHtml("Insumos del rubro")}">
      <thead><tr><th scope="col">${uiHtml("Insumo")}</th><th scope="col">${uiHtml("UND.")}</th><th scope="col" class="number">${uiHtml("CANT. TOTAL")}</th><th scope="col" class="number">${uiHtml("Importe")}</th></tr></thead>
      <tbody>${resources.map(resource => `<tr>
        <td><strong>${e(resource.description)}</strong><small>${e(categoryName(resource.kind))}${resource.pendingPrice ? ` · ${uiHtml("Pendiente de cotizar")}` : ""}</small></td>
        <td>${e(resource.unit)}</td>
        <td class="number">${numeric(resource.quantity)}${compareDecimals(resource.excludedQuantity, "0") > 0 ? `<small>${uiHtml("{0} sin sumar al costo", [numeric(resource.excludedQuantity)])}</small>` : ""}</td>
        <td class="number">${resource.total == null ? "—" : money(resource.total)}</td>
      </tr>`).join("")}</tbody>
    </table>
  </div>`;
}

function sectionCosts(categories, currency) {
  return `<h3>${uiHtml("Distribución de costos")}</h3>
    <ul class="section-cost-chart">${categories.map(({ kind, amount, percentage }) => {
      const width = Math.max(0, Math.min(100, Number(percentage)));
      return `<li class="section-cost-row" data-kind="${e(kind)}">
        <span class="section-cost-label">${e(categoryName(kind))}</span>
        <strong class="section-cost-amount">${e(currency)} ${money(amount)}</strong>
        <span class="section-cost-percent">${numeric(percentage)} %</span>
        <span class="section-cost-track" aria-hidden="true"><span style="width:${width}%"></span></span>
      </li>`;
    }).join("")}</ul>
    ${categories.some(category => category.kind === "unallocated") ? `<p class="section-summary-note">${uiHtml("Los precios manuales y las diferencias de costo figuran en «Sin desglose».")}</p>` : ""}`;
}

export function budgetSectionMarkup(section, summary, currency) {
  const status = summary?.status;
  let content;
  if (status === "ready") {
    content = `${sectionCosts(summary.categories, currency)}
      <h3>${uiHtml("Insumos del rubro")}</h3>${resourceTable(summary.resources)}`;
  } else if (status === "empty") {
    content = `<p class="section-summary-note">${uiHtml("No hay partidas en este rubro.")}</p>`;
  } else if (status === "restricted") {
    content = `<p class="section-summary-note">${uiHtml("El propietario no autorizó consultar los insumos de esta obra.")}</p>`;
  } else if (status === "error") {
    content = `<p class="section-summary-note" role="alert">${uiHtml("No se pudo cargar el desglose del rubro.")}</p>`;
  } else {
    content = `<p class="section-summary-note" role="status">${uiHtml("Cargando los insumos del rubro…")}</p>`;
  }
  return `<section class="budget-section-summary" aria-label="${uiHtml("Desglose del rubro")}">
    <div class="section-summary-heading">
      <h2>${e(section.title)}</h2>
      ${summary ? `<div class="section-summary-total"><small>${uiHtml("Costo directo")}</small><strong>${e(currency)} ${money(summary.total)}</strong></div>` : ""}
    </div>
    ${content}
  </section>`;
}
