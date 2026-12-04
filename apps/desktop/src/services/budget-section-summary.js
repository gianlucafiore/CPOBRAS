import { compareDecimals, divideDecimals, multiplyDecimals, sumDecimals } from "../decimal.js";

const costKinds = ["material", "labor", "subcontract", "equipment"];

export function linesInBudgetSection(sectionId, sections, lines, assignments) {
  if (!sections.some(section => section.id === sectionId)) return [];

  const childrenByParent = new Map();
  for (const section of sections) {
    if (!childrenByParent.has(section.parent_id)) childrenByParent.set(section.parent_id, []);
    childrenByParent.get(section.parent_id).push(section.id);
  }

  const sectionIds = new Set([sectionId]);
  for (const id of sectionIds) {
    for (const child of childrenByParent.get(id) || []) sectionIds.add(child);
  }
  return lines.filter(line => sectionIds.has(assignments[line.id]));
}

export function budgetSectionSummary(lines, analyses, resources = [], prices = {}) {
  const catalog = new Map(resources.map(resource => [resource.id, resource]));
  const quantities = new Map();
  const amounts = new Map(costKinds.map(kind => [kind, "0"]));
  const total = sumDecimals(lines.map(line => line.total));

  for (const line of lines) {
    const components = analyses.get(line.analysis_id)?.components || [];
    for (const component of components) {
      const quantity = multiplyDecimals(line.quantity, component.quantity);
      if (compareDecimals(quantity, "0") === 0) continue;

      const { resource_id: id } = component;
      const resource = catalog.get(id);
      const kind = component.kind || resource?.kind || "other";
      const item = quantities.get(id) || {
        resource_id: id,
        description: resource?.description || component.description,
        kind,
        unit: resource?.unit || component.unit || "—",
        quantity: "0",
        excludedQuantity: "0",
        pendingPrice: false,
        total: null,
      };
      item.quantity = sumDecimals([item.quantity, quantity]);
      quantities.set(id, item);

      // Excluded supplies still need to be provided, but do not contribute to the line cost.
      if (component.included === false) {
        item.excludedQuantity = sumDecimals([item.excludedQuantity, quantity]);
        continue;
      }

      const price = prices[id] ?? component.unit_price;
      if (component.price_pending || (component.total == null && price == null)) {
        item.pendingPrice = true;
        continue;
      }

      const amount = component.total == null
        ? multiplyDecimals(quantity, price)
        : multiplyDecimals(line.quantity, component.total);
      const category = costKinds.includes(kind) ? kind : "other";
      item.total = sumDecimals([item.total, amount]);
      amounts.set(category, sumDecimals([amounts.get(category), amount]));
    }
  }

  const accounted = sumDecimals([...amounts.values()]);
  const unallocated = sumDecimals([total, multiplyDecimals(accounted, "-1")]);
  if (compareDecimals(unallocated, "0") !== 0) amounts.set("unallocated", unallocated);

  return {
    total,
    categories: [...amounts].map(([kind, amount]) => ({
      kind,
      amount,
      percentage: compareDecimals(total, "0") === 0
        ? "0"
        : divideDecimals(multiplyDecimals(amount, "100"), total),
    })),
    resources: [...quantities.values()].map(item => ({
      ...item,
      total: item.pendingPrice ? item.total : item.total ?? "0",
    })),
  };
}
