import { test, expect } from "@playwright/test";

// Two real UI instances against one simulated owner. The native test suite
// exercises the QUIC connection, permissions, transactions and lease expiry.
function coordinator() {
  const project = { id: "site", name: "Escuela", currency: "Ars", client_id: "customer" };
  const estimate = { id: "draft", title: "Presupuesto", currency: "ARS", issued: false };
  const lines = ["Revoque", "Excavación"].map((description, index) => ({
    id: String(index), description, unit: "m²", quantity: "2", unit_cost_snapshot: "100",
    analysis_id: null, unit_cost: "100", total: "200",
  }));
  const requestLog = [], locks = new Map(), errors = [];
  const org = { id: "org", name: "Estudio", ownership: "own", profile: {} };
  const pricing = {
    direct: "400", definition: { rows: [] },
    calculation: { rows: [], breakdown: { direct: "400", total: "400" } },
  };
  const model = {
    generation: 1, online: true, requestLog, locks, errors, lines,
    revision: () => "v" + model.generation,
    async open(page, role) {
      const guest = role !== "Propietario";
      await page.exposeFunction("nativeInvoke", (command, payload = {}) => {
        if (command === "active_database") return { scope: role, name: "Demo" };
        if (command === "p2p_projects") return guest ? [{
          id: "sub", name: "Escuela", project_id: project.id, has_snapshot: true,
          owner: "origin", organization_name: org.name, received_at: 1800000000,
        }] : [];
        if (command === "p2p_read") return {
          owner: "origin", received_at: 1800000000, read_only: true, revision: model.revision(),
          editors: ["budget"], data: {
            project, organization: org, resources: [], records: [], permissions: { budget: true },
            budgets: [{ estimate, document: { lines, takeoffs: [], sections: [], assignments: [], rates: {} }, pricing }],
          },
        };
        if (command === "p2p_live") {
          const r = payload.request;
          requestLog.push({ ...r, role });
          if (payload.id !== (guest ? "sub" : null) || payload.projectId !== project.id)
            throw Error("Proyecto incorrecto");
          if (!model.online && guest) throw Error("Sin conexión");
          let result, lease;
          if (r.action === "acquire") {
            if (locks.has(r.resource)) throw Error(locks.get(r.resource) + " tiene el bloqueo");
            if (guest && r.revision !== model.revision()) throw Error("Revisión vencida");
            if (!guest && r.generation !== model.generation) throw Error("Versión vencida");
            lease = role + "-lease";
            locks.set(r.resource, role);
          } else if (r.action !== "status") {
            if (locks.get(r.resource) !== role || r.lease !== role + "-lease") throw Error("Bloqueo perdido");
            if (r.action === "release") locks.delete(r.resource);
            if (r.action === "apply") {
              if (errors.length) throw Error(errors.shift());
              if (r.command !== "update_estimate_line") throw Error("Comando incorrecto");
              result = lines.find(l => l.id === r.args.lineId);
              result.description = r.args.description;
              model.generation++;
            }
          }
          return {
            active: true, editors: ["budget"], participants: ["Ana", "Propietario"],
            locks: [...locks].map(([resource, label]) => ({ resource, label })),
            generation: model.generation, revision: model.revision(), lease, result,
          };
        }
        if (command === "list_projects") return guest ? [] : [project];
        if (command === "list_project_estimates") return [estimate];
        if (command === "list_organizations") return [org];
        if (command === "list_estimate_lines") return lines;
        if (command.startsWith("list_")) return [];
        if (command === "get_price_definition") return pricing;
        if (command === "priced_estimate_total") return pricing.calculation.breakdown;
        if (command === "get_estimate_pricing" || command === "get_estimate_resource_prices") return {};
        if (command === "check_for_updates") return null;
        throw Error("Comando no autorizado en la prueba " + command);
      });
      await page.addInitScript(() => {
        window.__TAURI_INTERNALS__ = { invoke: window.nativeInvoke };
      });
      await page.goto("/");
      await page.getByRole("button", { name: "Abrir ›", exact: true }).first().click();
      await expect(page.locator("[data-live-presence]")).toContainText("Ana");
      await expect(page.locator(".line-row")).toHaveCount(2);
    },
  };
  return model;
}

test("projects use live leases for dialogs, shortcuts, independent edits and cancellation", async ({ page, context }) => {
  const owner = page, guest = await context.newPage(), host = coordinator();
  await host.open(owner, "Propietario");
  await host.open(guest, "Ana");
  await guest.locator(".line-row").first().dblclick();
  const guestDialog = guest.getByRole("dialog");
  await expect(guestDialog).toBeVisible();
  await guestDialog.getByLabel("Descripción").fill("Revoque fino");
  await expect(owner.locator(".line-row").first()).toContainText("🔒 Ana");
  await owner.locator('[data-action="edit-line"]').click();
  await expect(owner.getByRole("dialog")).toHaveCount(0);
  await expect(owner.locator(".toast")).toContainText("Ana");
  await owner.locator(".line-row").last().press("Enter");
  const ownerDialog = owner.getByRole("dialog");
  await ownerDialog.getByLabel("Descripción").fill("Excavación manual");
  await ownerDialog.getByRole("button", { name: "Guardar" }).click();
  await expect(ownerDialog).toHaveCount(0);
  await expect.poll(() => host.requestLog.some(r => r.action === "renew" && r.role === "Ana"), { timeout: 8000 }).toBe(true);
  await expect(guestDialog.getByLabel("Descripción")).toHaveValue("Revoque fino");
  await guestDialog.getByRole("button", { name: "Guardar" }).click();
  await expect(guestDialog).toHaveCount(0);
  await expect(owner.locator(".line-row").first()).toContainText("Revoque fino");
  await expect(guest.locator(".line-row").last()).toContainText("Excavación manual");
  await expect.poll(() => host.locks.size).toBe(0);

  await guest.locator(".line-row").first().click();
  await guest.locator('[data-action="panel"][data-panel="takeoffs"]').click();
  await guest.locator('[data-action="modal-takeoff"]').click();
  await expect(guestDialog).toBeVisible();
  expect(host.locks.get("line:draft:0")).toBe("Ana");
  await guest.keyboard.press("Escape");
  await expect.poll(() => host.locks.size).toBe(0);
});

test("disconnects preserve cached data and the open draft, and uncertain writes are never resent", async ({ page }) => {
  const host = coordinator();
  await host.open(page, "Ana");
  await page.locator('[data-action="edit-line"]').click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Descripción").fill("Cambio pendiente");
  host.online = false;
  await expect(page.locator(".status-pill")).toContainText("Solo lectura");
  await expect(form.getByLabel("Descripción")).toHaveValue("Cambio pendiente");
  await expect(page.locator(".line-row").first()).toContainText("Revoque");
  host.online = true;
  await expect(page.locator(".status-pill")).toContainText("Edición compartida");
  const save = form.getByRole("button", { name: "Guardar" });
  host.errors.push("Descripción inválida", "Guardado sin confirmar. Se perdió la conexión.");
  await save.click();
  await expect(form.locator(".modal-error")).toContainText("Descripción inválida");
  await form.getByLabel("Descripción").fill("Revoque grueso");
  await save.click();
  await expect(form.locator(".modal-error")).toContainText("Guardado sin confirmar");
  await save.click();
  expect(host.requestLog.filter(r => r.action === "apply")).toHaveLength(2);
  await expect(form.getByLabel("Descripción")).toHaveValue("Revoque grueso");
  page.once("dialog", d => d.accept());
  await page.keyboard.press("Escape");
  await expect.poll(() => host.locks.size).toBe(0);
  host.online = false;
  await expect(page.locator('[data-action="edit-line"]')).toBeDisabled();
  await expect(page.locator(".line-row").last()).toContainText("Excavación");
});

test("a stale dialog cannot overwrite a newer lease or release its holder", async ({ page }) => {
  const host = coordinator(), resource = "line:draft:0";
  await host.open(page, "Ana");
  await page.locator('[data-action="edit-line"]').click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Descripción").fill("Mi borrador");
  host.online = false;
  await expect(page.locator(".status-pill")).toContainText("Solo lectura");
  // While the guest was disconnected the original lease expired and another
  // participant acquired the same line, saved changes and kept editing.
  host.locks.set(resource, "Propietario");
  host.lines[0].description = "Revoque revisado";
  host.generation++;
  host.online = true;
  await expect(page.locator(".status-pill")).toContainText("Edición compartida");
  await form.getByRole("button", { name: "Guardar" }).click();
  await expect(form.locator(".modal-error")).toContainText("Bloqueo perdido");
  await expect(form.getByLabel("Descripción")).toHaveValue("Mi borrador");
  page.once("dialog", d => d.accept());
  await page.keyboard.press("Escape");
  await expect(page.locator(".line-row").first()).toContainText("Revoque revisado");
  expect(host.locks.get(resource)).toBe("Propietario");
  expect(host.requestLog.filter(r => r.action === "acquire")).toHaveLength(1);
});
