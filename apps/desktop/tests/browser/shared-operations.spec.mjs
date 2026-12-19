import { expect, test } from "@playwright/test";

async function openSharedOperations(page, editors, permissions = {}) {
  const requests = [], nativeWrites = [];
  const data = {
    project: { id: "site", name: "Escuela", currency: "Ars" },
    organization: { id: "org", name: "Estudio", profile: {} },
    operations: [], stock: [], warehouses: [{ id: "shed", project_id: "site", name: "Depósito" }],
    resources: [{ id: "sand", description: "Arena", kind: "material", active: true }],
    records: [{ id: "vendor", project_id: "site", kind: "supplier", name: "Proveedor" }],
    permissions: { budget: true, operations: true, ...permissions },
    budgets: [{
      estimate: { id: "estimate", project_id: "site", title: "Presupuesto", currency: "ARS", issued: true },
      document: {
        lines: [{ id: "line", description: "Pintura", unit: "m²", quantity: "2", unit_cost_snapshot: "10" }],
        takeoffs: [], sections: [], assignments: [], rates: {},
      },
      pricing: { direct: "20", definition: { rows: [] }, calculation: { rows: [], breakdown: { direct: "20", total: "20" } } },
    }],
  };
  const revision = () => "rev" + data.operations.length;
  await page.exposeFunction("nativeInvoke", (command, args = {}) => {
    if (command === "active_database") return { scope: "local", name: "Demo" };
    if (command === "p2p_projects") return [{
      id: "shared", owner: "owner", project_id: "site", has_snapshot: true,
      name: data.project.name, organization_name: data.organization.name, received_at: 1800000000,
    }];
    if (command === "p2p_read") return { data, owner: "owner", editors, received_at: 1800000000, revision: revision() };
    if (command === "p2p_live") {
      const r = args.request;
      if (r.action !== "status") requests.push(r);
      let result;
      if (r.action === "apply") {
        result = { ...r.args.operation, calculated: {} };
        data.operations.push(result);
      }
      return {
        active: true, participants: ["Ana"], editors, locks: [], revision: revision(),
        lease: r.action === "acquire" ? "token" : undefined, result,
      };
    }
    if (command.startsWith("list_")) return [];
    if (command === "available_release" || command === "check_for_updates") return null;
    nativeWrites.push(command);
    throw Error("No se debe invocar " + command);
  });
  await page.addInitScript(() => { window.__TAURI_INTERNALS__ = { invoke: window.nativeInvoke }; });
  await page.goto("/");
  await page.getByRole("button", { name: "Abrir ›", exact: true }).first().click();
  await expect(page.locator("[data-live-presence]")).toContainText("Ana");
  await page.locator('[data-action="open-operations"]').first().click();
  return { requests, nativeWrites };
}

test("P2P posts new documents with a short lease for each area", async ({ page }) => {
  const { requests, nativeWrites } = await openSharedOperations(page, ["materials", "subcontracts", "accounting"]);
  const form = page.locator("#operation-form");
  for (const [tab, kind, area] of [
    ["purchases", "stock_opening", "materials"],
    ["contracts", "subcontract", "subcontracts"],
    ["finance", "payable", "accounting"],
  ]) {
    await page.locator(`[data-action="ops-tab"][data-tab="${tab}"]`).click();
    await page.locator('[name="ops-kind"]').selectOption(kind);
    await page.locator('[data-action="ops-new"]').click();
    await expect(form).toBeVisible();
    await expect(form.locator('[type="file"],[name="rental-link"]')).toHaveCount(0);
    if (kind === "stock_opening") {
      await form.locator('[name="resource_id"]').selectOption("sand");
      await form.locator('[data-action="ops-add-line"]').click();
      await expect(form.locator(".operation-line")).toHaveCount(2);
      await form.locator('[data-action="ops-remove-line"]').last().click();
    } else {
      await form.locator('[name="o:partner_id"]').selectOption("vendor");
      if (kind === "subcontract") await form.locator('[name="line_id"]').selectOption("line");
      else {
        await form.locator('[name="o:number"]').fill("F-40");
        await form.locator('[name="o:amount"]').fill("50");
      }
    }
    expect(requests).toHaveLength(0);
    await form.locator('[type="submit"]').click();
    await expect(page.locator(".dialog-header h2")).toBeVisible();
    await expect(form).toHaveCount(0);
    expect(requests.map(r => [r.action, r.resource])).toEqual([
      ["acquire", area], ["apply", area], ["release", area],
    ]);
    expect(requests[1]).toMatchObject({
      command: "post_operation", lease: "token",
      args: { operation: { kind, project_id: "site", photos: [], price_cost: null } },
    });
    const operation = requests[1].args.operation;
    expect(operation.id).toMatch(/^[a-f0-9-]{14}4/);
    if (kind === "stock_opening") expect(operation.lines[0].resource_id).toBe("sand");
    if (kind === "subcontract") expect(operation.contract_terms.method).toBe("quantity");
    if (kind === "payable") expect(operation.amount).toBe("50");
    requests.length = 0;
    await page.keyboard.press("Escape");
  }
  expect(nativeWrites).toEqual([]);
});

test("P2P limits new documents to the authorized area and available inputs", async ({ page }) => {
  const { requests } = await openSharedOperations(page, ["materials"]);
  for (const tab of ["contracts", "finance"]) {
    await page.locator(`[data-action="ops-tab"][data-tab="${tab}"]`).click();
    await expect(page.locator('[data-action="ops-new"],#operation-form')).toHaveCount(0);
  }
  await page.locator('[data-action="ops-tab"][data-tab="purchases"]').click();
  expect(await page.locator('[name="ops-kind"] option').evaluateAll(rows => rows.map(r => r.value)))
    .toEqual(["request", "purchase_order", "service_order", "stock_opening"]);
  await page.locator('[data-action="ops-new"]').click();
  await page.locator('[name="o:number"]').fill("SOL-1");
  page.once("dialog", dialog => dialog.dismiss());
  await page.keyboard.press("Escape");
  await expect(page.locator('[name="o:number"]')).toHaveValue("SOL-1");
  page.once("dialog", dialog => dialog.accept());
  await page.locator('[data-action="ops-cancel-document"]').click();
  await expect(page.locator("#operation-form")).toHaveCount(0);
  expect(requests).toHaveLength(0);
});

test("P2P operational writes stay disabled if a read permission is missing", async ({ page }) => {
  const { requests } = await openSharedOperations(page, ["materials"], { resources: false });
  await page.locator('[data-action="ops-tab"][data-tab="purchases"]').click();
  await expect(page.locator('[data-action="ops-new"],#operation-form')).toHaveCount(0);
  expect(requests).toHaveLength(0);
});
