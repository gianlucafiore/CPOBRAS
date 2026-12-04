import { money, numeric, sumDecimals } from "../decimal.js";
import { budgetNumbering } from "./budget-numbering.js";
import { uiText } from "./interface-language.js";
import { createPdf } from "./pdf-units.js";

export function budgetLineReport({ estimate, project, lines, sections, assignments }) {
  const numbering = budgetNumbering(sections, lines, assignments);
  const sectionIds = new Set(sections.map(section => section.id));
  const byParent = new Map();
  const bySection = new Map();
  const rows = [];

  for (const section of sections) {
    const parent = sectionIds.has(section.parent_id) ? section.parent_id : null;
    if (!byParent.has(parent)) byParent.set(parent, []);
    byParent.get(parent).push(section);
  }
  for (const children of byParent.values()) children.sort((a, b) => a.position - b.position);

  for (const line of lines) {
    const section = sectionIds.has(assignments[line.id]) ? assignments[line.id] : null;
    if (!bySection.has(section)) bySection.set(section, []);
    bySection.get(section).push(line);
  }

  function addLines(ownLines, depth) {
    for (const line of ownLines) {
      rows.push({
        kind: "line",
        code: numbering.lines.get(line.id),
        description: line.description,
        depth,
        unit: line.unit,
        quantity: line.quantity,
        unitCost: line.unit_cost,
        total: line.total,
      });
    }
  }

  function addSection(section, depth) {
    const row = { kind: "section", code: numbering.sections.get(section.id), description: section.title, depth };
    rows.push(row);
    const own = bySection.get(section.id) || [];
    addLines(own, depth + 1);
    const childTotals = (byParent.get(section.id) || []).map(child => addSection(child, depth + 1));
    row.total = sumDecimals([...own.map(line => line.total), ...childTotals]);
    return row.total;
  }

  for (const section of byParent.get(null) || []) addSection(section, 0);
  const loose = bySection.get(null) || [];
  if (loose.length && sections.length) {
    rows.push({ kind: "section", code: "—", description: uiText("Partidas sin rubro"), depth: 0, total: sumDecimals(loose.map(line => line.total)) });
  }
  addLines(loose, 0);

  return {
    title: estimate.title,
    projectName: project?.name || "",
    currency: String(estimate.currency ?? "").toUpperCase(),
    rows,
    total: sumDecimals(lines.map(line => line.total)),
  };
}

export function budgetLineColumns(includeValues) {
  const columns = [uiText("Ítem"), uiText("Descripción"), uiText("Unidad"), uiText("Cantidad")];
  if (includeValues) columns.push(uiText("Precio unitario"), uiText("Parcial"));
  return columns;
}

export function budgetLineCells(row, includeValues, { formatted = true } = {}) {
  const value = (decimal, format) => decimal == null ? "" : formatted ? format(decimal) : String(decimal);
  const cells = [row.code, row.description, row.unit || "", value(row.quantity, numeric)];
  if (includeValues) cells.push(value(row.unitCost, money), value(row.total, money));
  return cells;
}

function totalRow(report) {
  return { kind: "total", code: "", description: uiText("Total de partidas"), depth: 0, total: report.total };
}

export async function budgetLinePdf(report, includeValues) {
  const { jsPDF } = await import("jspdf");
  const pdf = createPdf(jsPDF, { format: "a4", compress: false });
  const left = 12;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const tableWidth = pageWidth - left * 2;
  const bottom = pageHeight - 16;
  const headers = budgetLineColumns(includeValues);
  const widths = includeValues ? [17, tableWidth - 107, 14, 20, 29, 27] : [17, tableWidth - 60, 17, 26];
  const context = [report.projectName, includeValues && report.currency].filter(Boolean).join(" · ");
  const ink = [38, 58, 76];
  const lineHeight = 4;
  let y;

  function pageHeader() {
    pdf.setTextColor(...ink);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.text(uiText("Partidas del presupuesto"), left, 15);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(15);
    const title = pdf.splitTextToSize(report.title, tableWidth).slice(0, 6);
    pdf.text(title, left, 23);
    y = 23 + title.length * 6;
    if (context) {
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(9);
      const details = pdf.splitTextToSize(context, tableWidth).slice(0, 4);
      pdf.text(details, left, y);
      y += details.length * 4 + 2;
    }
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8);
    const labels = headers.map((header, index) => pdf.splitTextToSize(header, widths[index] - 4));
    const height = Math.max(...labels.map(label => label.length)) * lineHeight + 4;
    pdf.setFillColor(58, 83, 105);
    pdf.rect(left, y, tableWidth, height, "F");
    pdf.setTextColor(255);
    let x = left;
    for (const [index, label] of labels.entries()) {
      pdf.text(label, x + 2, y + 4.5);
      x += widths[index];
    }
    y += height;
  }

  pageHeader();
  const rows = includeValues ? [...report.rows, totalRow(report)] : report.rows;
  for (const [index, row] of rows.entries()) {
    const bold = row.kind !== "line";
    const indent = 2 * Math.min(row.depth, 6);
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(8);
    const cells = budgetLineCells(row, includeValues).map((cell, column) =>
      pdf.splitTextToSize(cell, widths[column] - 4 - (column === 1 ? indent : 0)),
    );
    const usedLines = Math.max(1, ...cells.map(cell => cell.length));
    let offset = 0;
    while (offset < usedLines) {
      if (y + lineHeight + 4 > bottom) {
        pdf.addPage();
        pageHeader();
      }
      const count = Math.min(usedLines - offset, Math.floor((bottom - y - 4) / lineHeight));
      const height = count * lineHeight + 4;
      if (bold || index % 2) {
        pdf.setFillColor(...(bold ? [226, 234, 241] : [247, 249, 251]));
        pdf.rect(left, y, tableWidth, height, "F");
      }
      pdf.setTextColor(...ink);
      pdf.setFont("helvetica", bold ? "bold" : "normal");
      pdf.setFontSize(8);
      let x = left;
      for (const [column, lines] of cells.entries()) {
        const chunk = lines.slice(offset, offset + count);
        if (chunk.length) {
          if (column >= 3) pdf.text(chunk, x + widths[column] - 2, y + 4.5, { align: "right" });
          else pdf.text(chunk, x + 2 + (column === 1 ? indent : 0), y + 4.5);
        }
        x += widths[column];
      }
      y += height;
      offset += count;
    }
  }

  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setTextColor(...ink);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.text(`${page} / ${pages}`, pageWidth - left, pageHeight - 8, { align: "right" });
  }
  return new Uint8Array(pdf.output("arraybuffer"));
}

export async function budgetLineExcel(report) {
  const { default: writeExcelFile } = await import("write-excel-file/universal");
  const text = (value, style = {}) => ({ value, type: String, ...style });
  const context = [report.projectName, report.currency].filter(Boolean).join(" · ");
  const data = [
    [text(report.title, { fontSize: 15, fontWeight: "bold", columnSpan: 6 })],
    [text(context, { columnSpan: 6 })],
    budgetLineColumns(true).map(value => text(value, { fontWeight: "bold", backgroundColor: "#3A5369", color: "#FFFFFF" })),
  ];
  for (const row of [...report.rows, totalRow(report)]) {
    const style = row.kind === "line" ? {} : { fontWeight: "bold", backgroundColor: "#E2EAF1" };
    data.push(budgetLineCells(row, true, { formatted: false }).map((value, column) => {
      if (column < 3 || !value) return text(value, style);
      const significantDigits = value.replace(/\D/g, "").replace(/^0+|0+$/g, "");
      // Excel can only retain 15 significant digits. Keep larger values as exact text.
      if (!/^-?\d+(?:\.\d+)?$/.test(value) || significantDigits.length > 15) return text(value, style);
      return { ...style, value: Number(value), type: Number, format: column === 3 ? "#,##0.####" : "#,##0.00" };
    }));
  }
  const blob = await writeExcelFile([{
    data,
    sheet: uiText("Partidas"),
    columns: [13, 65, 12, 17, 22, 22].map(width => ({ width })),
    stickyRowsCount: 3,
  }]).toBlob();
  return new Uint8Array(await blob.arrayBuffer());
}
