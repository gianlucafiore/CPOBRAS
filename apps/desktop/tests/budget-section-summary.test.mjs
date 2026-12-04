import assert from "node:assert/strict";
import { test } from "node:test";
import { compareDecimals } from "../src/decimal.js";
import { budgetSectionSummary, linesInBudgetSection } from "../src/services/budget-section-summary.js";

test("section summary lines include descendants without siblings or unassigned items", () => {
  const sections = [
    { id: "root" },
    { id: "child", parent_id: "root" },
    { id: "grandchild", parent_id: "child" },
    { id: "sibling" },
  ];
  const lines = ["a", "b", "c", "d", "loose"].map(id => ({ id }));
  const assignments = { a: "root", b: "child", c: "grandchild", d: "sibling" };
  assert.deepEqual(linesInBudgetSection("root", sections, lines, assignments), lines.slice(0, 3));
  assert.deepEqual(linesInBudgetSection("child", sections, lines, assignments), lines.slice(1, 3));
  assert.deepEqual(linesInBudgetSection("missing", sections, lines, assignments), []);
});

test("section summary reconciles scoped subtotals while keeping excluded and pending supply quantities", () => {
  const lines = [
    { quantity: "2.5", total: "100", analysis_id: "alpha" },
    { quantity: "0.25", total: "25", analysis_id: "beta" },
    { quantity: "1", total: "75" },
  ];
  const analyses = new Map([
    ["alpha", { components: [
      { resource_id: "steel", kind: "material", quantity: "1.5", total: "30" },
      { resource_id: "crew", kind: "labor", quantity: "0.5", total: "10" },
      { resource_id: "tools", kind: "equipment", quantity: "1", total: "100", included: false },
      { resource_id: "mixer", kind: "equipment", quantity: "0.5", total: "0", price_pending: true },
    ] }],
    ["beta", { components: [
      { resource_id: "steel", kind: "material", quantity: "2", total: "40" },
      { resource_id: "mixer", kind: "equipment", quantity: "1", total: "40" },
      { resource_id: "contract", kind: "subcontract", quantity: "0.5", total: "20" },
    ] }],
  ]);
  const resources = [{ id: "steel", description: "Acero", kind: "equipment", unit: "kg" }];
  const summary = budgetSectionSummary(lines, analyses, resources, { steel: "5000" });
  const assertAmount = (actual, expected) => assert.equal(compareDecimals(actual, expected), 0);

  assertAmount(summary.total, "200");
  assert.deepEqual(summary.categories.map(({ kind, percentage }) => [kind, percentage]), [
    ["material", "42.5"], ["labor", "12.5"], ["subcontract", "2.5"], ["equipment", "5"], ["unallocated", "37.5"],
  ]);

  const [steel, , tools, mixer] = summary.resources;
  assert.equal(steel.unit, "kg");
  assert.equal(steel.kind, "material");
  assertAmount(steel.quantity, "4.25");
  assertAmount(steel.total, "85");
  assertAmount(tools.excludedQuantity, "2.5");
  assertAmount(tools.total, "0");
  assert.equal(mixer.pendingPrice, true);
  assertAmount(mixer.quantity, "1.5");
  assertAmount(mixer.total, "10");
});

test("an empty section shows all four cost categories at zero", () => {
  assert.deepEqual(budgetSectionSummary([], new Map()), {
    total: "0",
    categories: ["material", "labor", "subcontract", "equipment"].map(kind => ({ kind, amount: "0", percentage: "0" })),
    resources: [],
  });
});
