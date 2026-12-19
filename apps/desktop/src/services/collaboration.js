import { uiText } from "./interface-language.js";
import { operationResource } from "./operation-access.js";

// A cached copy never grants write access. Only a live reply from the owner can.
export function mayEdit(state, key) {
  if (!state.remoteProject) return true;
  return Boolean(
    state.live?.active &&
      !state.remoteProject.revoked &&
      state.live.editors?.includes(key) &&
      state.remoteProject.data.permissions?.[key] !== false,
  );
}

const lineActions = new Set(["edit-line", "modal-takeoff", "edit-takeoff"]);
const resourceActions = new Set(["edit-line-resource", "edit-line-resources", "assign-resource", "modal-from-acu"]);
const budgetActions = new Set(["modal-line", "modal-section", "edit-section"]);
const lineWrites = new Set([
  "update_estimate_line", "save_takeoff", "delete_takeoff", "apply_takeoff",
  "delete_estimate_line", "set_line_formula",
]);
const resourceWrites = new Set([
  "save_line_resources", "remove_line_resource", "set_line_components_included", "add_line_from_analysis",
]);
const budgetWrites = new Set([
  "add_estimate_line", "save_budget_section", "assign_line_section", "move_budget_line",
  "move_budget_section", "duplicate_budget_line", "delete_budget_section_contents", "edit_budget_lines",
]);

export function editorResource(state, action) {
  if (action === "edit-project") return "project_data";
  if (lineActions.has(action) && state.selectedLineId)
    return `line:${state.estimateId}:${state.selectedLineId}`;
  if (resourceActions.has(action) || budgetActions.has(action))
    return `budget:${state.estimateId}`;
  return null;
}

export function editableAction(state, action) {
  if (action === "edit-project") return mayEdit(state, "project_data");
  if (!mayEdit(state, "budget") || state.estimates?.find(e => e.id === state.estimateId)?.issued)
    return false;
  if (action === "delete-line" && !mayEdit(state, "resources") &&
      state.lines?.find(line => line.id === state.selectedLineId)?.analysis_id) return false;
  if (action === "modal-from-acu" &&
      (!state.analyses?.length || state.estimates.find(e => e.id === state.estimateId)?.currency !== "ARS")) return false;
  if (resourceActions.has(action) || [
    "toggle-line-resource", "toggle-line-resource-group", "remove-line-resource", "pick-resource", "acu-insert-select",
  ].includes(action)) return mayEdit(state, "resources");
  return lineActions.has(action) || budgetActions.has(action) || [
    "delete-line", "delete-takeoff", "apply-takeoffs", "duplicate-line",
    "delete-section-tree", "unit-select", "open-budget-tools", "budget-tools-sort", "budget-tools-up", "budget-tools-down",
  ].includes(action);
}

export function editableDialog(state, field) {
  if (["budget-bulk-form", "line-formula-form"].includes(field.form?.id))
    return mayEdit(state, "budget") && state.estimates.some(e => e.id === state.estimateId && !e.issued);
  if (field.form?.id !== "dialog-form") return false;
  const kind = state.modal?.kind;
  if (kind === "project") return mayEdit(state, "project_data");
  if (!mayEdit(state, "budget")) return false;
  return ["line", "section", "takeoff"].includes(kind) ||
    (["line-resources", "from-acu"].includes(kind) && mayEdit(state, "resources"));
}

const certificatePreviews = new Set([
  "preview_certificate_draft", "calculate_certificate_preview", "certificate_editor_sheet",
]);
const certificateWrites = new Set([
  "open_next_client_certificate", "open_certificate_draft", "save_certificate_draft",
]);
const ownerCommands = new Set([
  "update_project", "save_line_resources", "save_project_plan", "save_price_definition",
  "delete_estimate_line", "delete_budget_section_contents", "add_line_from_analysis",
  "post_operation", "save_management_record", "issue_certificate_draft", ...certificateWrites,
]);

function writeResource(state, command, args) {
  if (command === "post_operation") return operationResource(state, args);
  if (certificateWrites.has(command) || (state.remoteProject
      ? certificatePreviews.has(command) : command === "issue_certificate_draft"))
    return `certificates:${args.estimateId || args.draft?.estimate_id || state.estimateId}`;
  if (!state.remoteProject && command === "save_management_record" && args.record?.kind === "project_profile")
    return "project_data";
  if (command === "save_project_plan") return "planning";
  if (command === "save_price_definition") return `price:${args.estimateId}`;
  if (command === "update_project" || command === "save_project_profile") return "project_data";
  if (command === "save_site_entry" || command === "confirm_site_entry") return "site_book";
  if (lineWrites.has(command))
    return `line:${args.estimateId || state.estimateId}:${args.lineId || state.selectedLineId}`;
  if (budgetWrites.has(command) || resourceWrites.has(command))
    return `budget:${args.estimateId}`;
  return null;
}

const uncertain = () => uiText("No se pudo confirmar el guardado. Revisá los cambios al reconectarte antes de volver a intentar.");
const lost = () => uiText("Se perdió el bloqueo. Se conserva tu borrador. Volvé a abrir el editor para ver la última versión.");
const offline = () => uiText("Sin conexión · Solo lectura");
const stale = () => uiText("El registro cambió. Actualizá la vista antes de editar.");

// Keep presence and locks independent of workspace rendering. Redrawing the DOM
// in response to a heartbeat would discard the form that owns the lease.
function paint(root, state) {
  const live = state.live;
  if (!live) return;
  const presence = live.active && live.participants?.length
    ? uiText("En línea: {0}", [live.participants.join(", ")]) : "";
  for (const node of root.querySelectorAll("[data-live-presence]")) {
    node.textContent = presence;
    node.title = presence;
  }
  if (state.remoteProject) {
    for (const node of root.querySelectorAll("[data-live-access]"))
      node.textContent = live.offline ? offline() :
        live.active && live.editors?.length ? uiText("Edición compartida") : uiText("Solo lectura");
  }
  const locks = new Map((live.locks || []).map(lock => [lock.resource, lock.label]));
  const budget = locks.get(`budget:${state.estimateId}`);
  if (!budget && ![...locks.keys()].some(key => key.startsWith(`line:${state.estimateId}:`))) {
    for (const badge of root.querySelectorAll("[data-live-lock]")) badge.remove();
    return;
  }
  for (const row of root.querySelectorAll(".line-row[data-id]")) {
    const label = budget || locks.get(`line:${state.estimateId}:${row.dataset.id}`);
    let badge = row.querySelector("[data-live-lock]");
    if (!label) {
      badge?.remove();
      continue;
    }
    if (!badge) {
      badge = row.ownerDocument.createElement("span");
      badge.className = "acu-tag";
      badge.dataset.liveLock = "";
      row.querySelector(".col-desc")?.prepend(badge);
    }
    badge.title = uiText("{0} está editando este registro.", [label]);
    badge.textContent = "🔒 " + label;
  }
}

export function createCollaboration({ state, nativeInvoke, root, window, document, render, refresh, canRefresh }) {
  let session = null;
  const releasing = new Set();
  const current = s => s && s === session;
  async function send(s, request) {
    return nativeInvoke("p2p_live", { projectId: s.projectId, id: s.id, request });
  }
  async function release(resource, s = session) {
    const binding = s?.leases.get(resource);
    if (!binding) return;
    s.leases.delete(resource);
    const pending = send(s, { action: "release", resource, lease: binding.lease });
    releasing.add(pending);
    try {
      await pending;
    } catch {
      // Lost connection or closed project. The owner's expiry timer takes over.
    } finally {
      releasing.delete(pending);
    }
  }
  function leave() {
    const old = session;
    session = null;
    state.live = null;
    if (old) {
      window.clearInterval?.(old.timer);
      for (const resource of old.leases.keys()) void release(resource, old);
    }
    return Promise.allSettled(releasing);
  }
  window.addEventListener?.("pagehide", leave);

  function enter(projectId) {
    const id = state.remoteProject?.id || null;
    if (session?.projectId === projectId && session.id === id) return session.initial;
    leave();
    if (!projectId) return;
    const s = session = {
      projectId, id, leases: new Map(), generation: null, sequence: 0,
      refreshing: false, redraw: false, busy: false,
    };
    s.timer = window.setInterval?.(() => void tick(s), 1000);
    s.initial = tick(s);
    // Don't wait on the network to open an offline copy.
    if (!id) return s.initial;
  }
  function publish(s, { lease, result, ...status }) {
    const previous = state.live;
    state.live = status;
    const accessChanged = Boolean(previous?.active) !== Boolean(status.active) ||
      JSON.stringify(previous?.editors || []) !== JSON.stringify(status.editors || []);
    if (accessChanged && s.id) s.redraw = true;
    if (accessChanged || previous?.offline !== status.offline ||
        JSON.stringify(previous?.participants) !== JSON.stringify(status.participants) ||
        JSON.stringify(previous?.locks) !== JSON.stringify(status.locks)) paint(root, state);
  }
  async function renew(s, resource, binding) {
    if (binding.renewing) return binding.renewing;
    binding.renewing = (async () => {
      try {
        const status = await send(s, { action: "renew", resource, lease: binding.lease });
        if (!status.active) throw Error(lost());
        binding.renewed = Date.now();
        binding.interrupted = false;
      } catch (error) {
        binding.interrupted = true;
        if (current(s) && s.leases.get(resource) === binding) {
          const feedback = document.querySelector("#dialog-form .modal-error,[role=dialog] .feature-error");
          if (feedback) feedback.textContent = lost();
        }
        throw error;
      } finally {
        binding.renewing = null;
      }
    })();
    return binding.renewing;
  }
  async function tick(s = session) {
    if (!current(s)) return;
    for (const [resource, binding] of s.leases)
      if (!binding.renewing && Date.now() - binding.renewed >= 5000)
        void renew(s, resource, binding).catch(() => {});
    if (s.busy || s.writing || s.refreshing) return;
    s.busy = true;
    const sequence = s.sequence;
    let status;
    try {
      status = await send(s, {
        action: "status",
        ...(s.id ? { revision: state.remoteProject?.revision } : {}),
      });
    } catch {
      // A failed local status must not bypass previously required leases.
      if (!s.id) {
        if (current(s) && !state.live?.active) window.clearInterval?.(s.timer);
        return;
      }
      status = { active: false, editors: [], offline: Boolean(s.id && (state.remoteProject?.editors?.length || state.live?.active || state.live?.offline)) };
    } finally {
      s.busy = false;
    }
    if (!current(s) || !status || s.sequence !== sequence || s.writing) return;
    if (!s.id && !status.active && !s.leases.size) window.clearInterval?.(s.timer);
    if (s.generation == null && !s.id) s.generation = status.generation;
    publish(s, status);
    if (s.leases.size || !canRefresh()) return;
    const changed = status.active && (s.id
      ? status.revision && status.revision !== state.remoteProject?.revision
      : s.generation !== status.generation);
    if (status.active && (changed || s.needsRefresh || s.uncertain)) {
      s.refreshing = true;
      try {
        await refresh();
        s.generation = status.generation;
        s.redraw = false;
        s.needsRefresh = false;
        s.uncertain = false;
      } catch {
        // The current readable copy remains in use. Retry the next generation check.
      } finally {
        s.refreshing = false;
      }
    } else if (s.redraw) {
      s.redraw = false;
      render();
    }
  }

  async function acquire(resource) {
    const s = session;
    if (!s) {
      if (state.remoteProject) throw Error(offline());
      return;
    }
    if (s.uncertain) throw Error(uncertain());
    if (s.leases.has(resource)) {
      if (s.leases.get(resource).interrupted) throw Error(lost());
      return;
    }
    if (!state.live?.active) {
      if (s.id) throw Error(offline());
      return;
    }
    const status = await send(s, {
      action: "acquire", resource,
      ...(s.id ? { revision: state.remoteProject.revision } : { generation: s.generation }),
    });
    if (!status.lease || !status.active) throw Error(stale());
    s.leases.set(resource, { lease: status.lease, renewed: Date.now() });
    if (!current(s)) {
      await release(resource, s);
      throw Error(stale());
    }
    publish(s, status);
  }

  // Called for both local and external mutations. Never fall through to a
  // similarly named native command for an external project.
  function handles(command, args = {}) {
    return Boolean(session && (state.remoteProject || state.live?.active || session.leases.size) &&
      writeResource(state, command, args));
  }
  async function apply(command, args) {
    const s = session;
    const resource = writeResource(state, command, args);
    if (!s || !resource || s.id !== (state.remoteProject?.id || null) ||
        (args.projectId && args.projectId !== s.projectId)) throw Error(stale());
    if (s.id) {
      const area = resource.split(":")[0];
      const key = area === "line" ? "budget" : area;
      if (!state.live?.active) throw Error(offline());
      if (!mayEdit(state, key) || (resourceWrites.has(command) && !mayEdit(state, "resources")))
        throw Error(uiText("La obra externa es de solo lectura."));
    }
    if (s.uncertain) throw Error(uncertain());
    if (s.writing) throw Error(stale());
    const temporary = !s.leases.has(resource);
    s.writing = true;
    s.sequence++;
    try {
      if (temporary) await acquire(resource);
      const binding = s.leases.get(resource);
      if (!binding || !current(s)) throw Error(lost());
      // The owner can edit local-only project fields and use their full catalog.
      // SQLite also rejects any writes covered by another participant's lock.
      if (!s.id && ownerCommands.has(command)) {
        await renew(s, resource, binding);
        return await nativeInvoke(command, args);
      }
      const preview = certificatePreviews.has(command);
      let response;
      try {
        response = await send(s, {
          action: "apply", resource, lease: binding.lease, command, args,
        });
        if (!current(s)) throw Error(stale());
        if (preview) return response.result;
        if (s.id) {
          const remote = await nativeInvoke("p2p_read", { id: s.id });
          if (!current(s)) throw Error(stale());
          state.remoteProject = { ...remote, id: s.id };
          // A reply can include independent edits made while this dialog was open.
          s.needsRefresh = true;
        } else if (response.generation === s.generation + 1) {
          s.generation = response.generation;
        }
      } catch (error) {
        // Once the owner might have committed, never replay this request.
        const message = String(error?.message ?? error);
        if (!preview && (response || message.startsWith("Guardado sin confirmar.") ||
            message === uiText("Guardado sin confirmar. Actualizá la obra antes de volver a editar."))) {
          s.uncertain = true;
          if (response) throw Error(uncertain());
        }
        throw error;
      }
      publish(s, response);
      return response.result;
    } finally {
      if (temporary) await release(resource, s);
      s.writing = false;
    }
  }

  return { enter, leave, acquire, release, handles, apply, tick, paint: () => paint(root, state) };
}
