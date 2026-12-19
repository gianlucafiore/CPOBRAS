import { uiText, uiHtml, localizedError, currentInterfaceLanguage } from "../services/interface-language.js";
import { e, field, select } from "./helpers.js";
import { permissionLabels, allPermissions, permissionsFor } from "../services/remote-workspace.js";
const when = (t) =>
  t ? new Date(t * 1000).toLocaleString(currentInterfaceLanguage()) : uiText("Todavía sin conexión");
const table = (heads, rows) =>
  `<div class="sharing-scroll"><table class="data-grid"><thead><tr>${heads.map((h) => `<th>${e(h)}</th>`).join("")}</tr></thead><tbody>${rows.join("") || `<tr><td colspan="${heads.length}">${uiHtml("Sin registros.")}</td></tr>`}</tbody></table></div>`;
// Only these explicitly supported sections can grant remote writes.
const operationalSections = ["materials", "subcontracts", "accounting", "certificates"];
const editableSections = [
  "budget", "price", "resources", "planning", "project_data", "site_book",
  ...operationalSections,
];
function canGrantEdit(key, permissions, editors) {
  return permissions[key] &&
    (!operationalSections.includes(key) || Object.keys(permissionLabels).every(area => permissions[area])) &&
    (key !== "resources" || (permissions.budget && editors.includes("budget"))) &&
    (key !== "planning" || (permissions.budget && permissions.accounting && permissions.resources));
}
function permissionFields(permissions, editors = []) {
  const rows = Object.entries(permissionLabels).map(([key, label]) => {
    const available = canGrantEdit(key, permissions, editors);
    const editable = editableSections.includes(key);
    return `<tr>
      <td><label><input type="checkbox" name="allow-${key}" ${permissions[key] ? "checked" : ""}>${uiHtml(label)}</label></td>
      <td>${editable ? `<input type="checkbox" name="edit-${key}" aria-label="${uiHtml("Editar {0}", [uiText(label)])}" ${available ? "" : "disabled"} ${available && editors.includes(key) ? "checked" : ""}>` : "—"}</td>
    </tr>`;
  });
  return `<fieldset class="sharing-permissions">
    <legend>${uiHtml("Permisos")}</legend>
    <table>
      <thead><tr><th scope="col">${uiHtml("Lectura")}</th><th scope="col">${uiHtml("Edición")}</th></tr></thead>
      <tbody>${rows.join("")}</tbody>
    </table>
    <small>${uiHtml("Para editar insumos, habilitá la edición de Presupuesto. Para editar el plan, permití consultar Presupuesto, Finanzas e Insumos. En Proyecto se pueden editar el nombre y los datos de la ficha de obra.")}</small>
    <small>${uiHtml("La edición de Materiales, Subcontrataciones, Finanzas y Certificaciones requiere consultar todos los apartados. Solo permite registrar operaciones compatibles o editar borradores de certificados. La emisión queda a cargo del propietario.")}</small>
  </fieldset>`;
}
function readAccess(data) {
  const permissions = Object.fromEntries(Object.keys(permissionLabels).map(
    key => [key, data.has("allow-" + key)],
  ));
  permissions.operations = permissions.materials || permissions.subcontracts ||
    permissions.site_book || permissions.certificates;
  const selected = editableSections.filter(key => data.has("edit-" + key));
  const editors = selected.filter(key => canGrantEdit(key, permissions, selected));
  return { permissions, editors };
}
function grantStatus(grant) {
  if (grant.revoked) return uiHtml("Revocado");
  const names = (grant.editors || [])
    .filter(key => editableSections.includes(key))
    .map(key => uiText(permissionLabels[key]));
  if (!names.length) return grant.peer ? uiHtml("Vinculado · Solo lectura") : uiHtml("Invitación pendiente");
  return `${grant.peer ? uiHtml("Edición compartida") : uiHtml("Invitación pendiente")}
    <small class="sharing-peer">${uiHtml("Puede editar {0}", [names.join(", ")])}</small>`;
}
function recentActivity(activity, projects) {
  if (!activity?.length) return "";
  const names = new Map(projects.map(p => [p.id, p.name]));
  const rows = activity.map(({ at, project_id, label, area }) => {
    const section = Object.hasOwn(permissionLabels, area) ? uiText(permissionLabels[area]) : "—";
    return `<tr><td>${e(when(at))}</td><td>${e(names.get(project_id) || "—")}</td>
      <td>${e(label)}</td><td>${e(section)}</td></tr>`;
  });
  return `<section class="sharing-activity" aria-labelledby="sharing-activity-title">
    <h2 id="sharing-activity-title">${uiHtml("Actividad de esta sesión")}</h2>
    <p>${uiHtml("Últimas 50 ediciones colaborativas coordinadas por este equipo desde que abriste CPOBRAS. La lista se borra al cerrar la aplicación.")}</p>
    ${table([uiText("Fecha y hora"), uiText("Obra"), uiText("Invitado"), uiText("Apartado")], rows)}
  </section>`;
}
export function createSharing({
  invoke,
  state,
  render,
  document,
  window,
  FormData,
  loadCollections,
  openExternalProject,
  refreshExternalSession,
}) {
  const m = {
    status: { shares: [], subscriptions: [], enabled: false },
    invitation: "",
    copyMessage: "",
    access: null,
    error: "",
  };
  // Unchecking read access must immediately remove dependent edit rights.
  document.addEventListener?.("change", ({ target }) => {
    if (!target.closest?.(".sharing-permissions")) return;
    const { permissions, editors } = readAccess(new FormData(target.form));
    for (const key of editableSections) {
      const input = target.form.elements.namedItem("edit-" + key);
      input.disabled = !canGrantEdit(key, permissions, editors);
      input.checked = editors.includes(key);
    }
  });
  function markup() {
    const s = m.status;
    return `<main class="feature-page sharing-page"><div class="feature-toolbar"><h1>${uiHtml("Vinculación P2P")}</h1><button class="btn" data-action="share-refresh">${uiHtml("Actualizar estado")}</button><button class="btn" data-action="share-sync">${uiHtml("Buscar cambios")}</button><button class="btn" data-action="share-toggle">${s.enabled ? uiHtml("Pausar conexiones") : uiHtml("Activar conexiones")}</button></div>
  <section class="sharing-network">
    <div class="sharing-switch" role="group" aria-label="${uiHtml("Modo de conexión")}">
      <button class="btn" data-action="share-network" data-mode="lan" aria-pressed="${Boolean(s.lan_only)}" ${s.lan_only ? "disabled" : ""}>${uiHtml("Solo red local")}</button>
      <button class="btn" data-action="share-network" data-mode="internet" aria-pressed="${!s.lan_only}" ${s.lan_only ? "" : "disabled"}>${uiHtml("Internet")}</button>
    </div>
    <div><strong>${s.enabled ? uiHtml("Conexiones activas") : uiHtml("Conexiones pausadas")}</strong>
      ${s.enabled ? "" : uiHtml("Crear una invitación o vincular una obra activa las conexiones de este equipo.")}
      <p>${s.lan_only ? uiHtml("Todos los vínculos usan conexiones directas en la red local, sin servicios externos.") : uiHtml("Todos los vínculos admiten conexiones por Internet. Si hace falta, un servidor intermedio retransmite el tráfico cifrado.")}</p>
    </div>
  </section>
  ${s.network_error ? `<p class="feature-error" role="status">${e(localizedError(s.network_error))}</p>` : ""}
  ${m.error ? `<p class="feature-error" role="alert">${e(m.error)}</p>` : ""}
  <div class="sharing-columns"><section class="feature-editor"><h2>${uiHtml("Compartir una obra propia")}</h2><form id="p2p-invite-form">${select(
    uiText("Obra para compartir"),
    "shareProject",
    (state.projects || [])
      .filter((p) => !p.read_only)
      .map((p) => [p.id, p.name]),
  )}${field(uiText("Nombre del observador o colaborador"), "shareLabel", "", ("required maxlength=\"200\" placeholder=\"" + uiHtml("Ej.: Arquitecta María") + "\""))}${permissionFields(allPermissions())}<p>${uiHtml("Cada invitación queda vinculada al primer equipo que la usa. Podés cambiar o revocar sus permisos.")}</p><button class="btn primary" type="submit" ${(state.projects || []).some((p) => !p.read_only) ? "" : "disabled"}>${uiHtml("Crear invitación")}</button><p class="feature-error" role="alert"></p></form>
  ${m.invitation ? `<div class="sharing-invitation"><label>${uiHtml("Invitación para enviar")}<textarea readonly id="p2p-invitation" rows="4">${e(m.invitation)}</textarea></label><button class="btn" data-action="share-copy">${uiHtml("Copiar invitación")}</button><span class="sharing-copy-status" role="status">${e(m.copyMessage)}</span><button class="btn" data-action="share-clear-invitation">${uiHtml("Ocultar invitación")}</button><p>${uiHtml("Enviá la invitación únicamente a la persona autorizada.")}</p></div>` : ""}</section>
  <section class="feature-editor"><h2>${uiHtml("Recibir una obra")}</h2><form id="p2p-join-form"><label>${uiHtml("Invitación del propietario")}<textarea name="invitation" required maxlength="16000" rows="5" placeholder="${uiHtml("Pegá aquí la invitación que recibiste")}"></textarea></label><p>${uiHtml("Al abrir la obra, se habilita la edición si tenés permiso y el propietario está conectado. Sin conexión podés consultar la última copia.")}</p><button class="btn primary" type="submit">${uiHtml("Vincular obra")}</button><p class="feature-error" role="alert"></p></form></section></div>
  ${m.access?`<section class="feature-editor"><h2>${uiHtml("Permisos de {0}", [m.access.label])}</h2><form id="p2p-access-form">${permissionFields(permissionsFor({remoteProject:{data:{permissions:m.access.permissions}}}), m.access.editors)}<p>${uiHtml("Los cambios de permisos no eliminan la información que el equipo ya recibió.")}</p><button type="submit" class="btn primary">${uiHtml("Guardar permisos")}</button> <button type="button" class="btn" data-action="share-cancel-access">${uiHtml("Cancelar")}</button><p class="feature-error" role="alert"></p></form></section>`:''}
  <h2>${uiHtml("Obras que compartís")}</h2>${table(
    [uiText("Obra"), uiText("Invitado"), uiText("Acceso"), uiText("Última consulta"), ""],
    s.shares.map(
      (g) =>
        `<tr><td>${e(state.projects.find((p) => p.id === g.project_id)?.name || "Obra")}</td><td>${e(g.label)}${g.peer ? `<small class="sharing-peer">${uiHtml("Equipo {0}…", [g.peer.slice(0, 12)])}</small>` : ""}</td><td>${grantStatus(g)}</td><td>${e(when(g.last_seen))}</td><td>${g.revoked ? "" : `<button class="btn" data-action="share-edit-access" data-id="${g.id}">${uiHtml("Permisos")}</button> <button class="btn" data-action="share-revoke" data-id="${g.id}">${uiHtml("Revocar acceso")}</button>`}</td></tr>`,
    ),
  )}
  <h2>${uiHtml("Obras recibidas")}</h2>${table(
    [uiText("Obra"), uiText("Estado"), uiText("Última versión recibida"), ""],
    s.subscriptions.map(
      (s) =>
        `<tr><td>${e(s.name)} <span class="person-both">${s.editors?.length && !s.revoked ? uiHtml("Externa · Con permiso de edición") : uiHtml("Externa · Solo lectura")}</span></td><td>${s.revoked ? uiHtml("Acceso revocado") : s.error ? e(localizedError(s.error)) : s.last_checked ? uiHtml("Al día en la última consulta") : uiHtml("Pendiente de recibir")}<small class="sharing-peer">${uiHtml("Última comprobación: {0}", [when(s.last_checked)])}</small></td><td>${e(when(s.last_sync))}</td><td><button class="btn primary" data-action="share-open" data-id="${s.id}" ${s.has_snapshot ? "" : "disabled"}>${uiHtml("Abrir copia")}</button> <button class="btn" data-action="share-forget" data-id="${s.id}">${uiHtml("Desvincular")}</button></td></tr>`,
    ),
  )}
  <p>${uiHtml("Revocar el acceso impide nuevas consultas y ediciones. El equipo conserva la información que ya recibió.")}</p>
  ${recentActivity(s.activity, state.projects || [])}</main>`;
  }
  async function refresh() {
    m.status = await invoke("p2p_status");
  }
  async function act(button) {
    const a = button.dataset.action;
    if (a !== "open-sharing" && !a.startsWith("share-")) return false;
    if (a === "share-copy") {
      const t = document.querySelector("#p2p-invitation");
      t.select();
      try {
        if (window.navigator?.clipboard)
          await window.navigator.clipboard.writeText(t.value);
        else if (!document.execCommand("copy")) throw Error();
        m.copyMessage = uiText("Invitación copiada");
      } catch {
        m.copyMessage = uiText("Seleccioná el texto y copialo con Ctrl+C");
      }
      const feedback = document.querySelector(".sharing-copy-status");
      if (feedback) feedback.textContent = m.copyMessage;
      return true;
    }
    if (state.busy) return true;
    if (state.pageDirty) {
      if (
        !window.confirm(uiText("¿Descartar los datos sin guardar de esta vinculación?"))
      )
        return true;
      state.pageDirty = false;
    }
    if (a === "share-clear-invitation") {
      m.invitation = "";
      render();
      return true;
    }
    state.busy = true;
    m.error = "";
    try {
      if (a === "share-edit-access") m.access = m.status.shares.find(g => g.id === button.dataset.id);
      if (a === "share-cancel-access") m.access = null;
      if (a === "open-sharing") {
        m.access = null;
        m.invitation = "";
        await refresh();
        state.view = "sharing";
      }
      if (["share-refresh", "share-sync"].includes(a)) {
        if (a === "share-sync") await invoke("p2p_sync");
        await refresh();
        await loadCollections();
      }
      if (a === "share-toggle" || a === "share-network") {
        const switching = a === "share-network";
        if (switching && m.status.enabled &&
          !window.confirm(uiText("Cambiar la red interrumpe las sesiones activas de este equipo. ¿Continuar?"))) return true;
        await invoke("p2p_enable", {
          enabled: switching ? m.status.enabled : !m.status.enabled,
          lanOnly: switching ? button.dataset.mode === "lan" : Boolean(m.status.lan_only),
        });
        if (switching) m.invitation = "";
        await refresh();
      }
      if (a === "share-open") {
        await openExternalProject(button.dataset.id);
      }
      if (
        a === "share-revoke" &&
        window.confirm(
          uiText("¿Revocar el acceso? El equipo dejará de recibir actualizaciones y de editar la obra, pero conservará las copias anteriores."),
        )
      ) {
        await invoke("p2p_revoke", { id: button.dataset.id });
        m.invitation = "";
        if (m.access?.id === button.dataset.id) m.access = null;
        await refresh();
      }
      if (
        a === "share-forget" &&
        window.confirm(
          uiText("¿Desvincular esta obra y eliminar su copia de este equipo?"),
        )
      ) {
        await invoke("p2p_forget", { id: button.dataset.id });
        await refresh();
      }
    } catch (error) {
      m.error = String(error);
    } finally {
      state.busy = false;
      render();
      if (a === "share-edit-access") document.querySelector("#p2p-access-form input")?.focus();
      if (m.error) document.querySelector(".sharing-page > .feature-error[role=alert]")?.scrollIntoView();
    }
    return true;
  }
  async function submit(form) {
    const data = new FormData(form);
    m.error = "";
    if (form.id === "p2p-invite-form") {
      const result = await invoke("p2p_invite", {
        projectId: String(data.get("shareProject")),
        label: String(data.get("shareLabel") || "").trim(),
        ...readAccess(data),
      });
      m.invitation = result.invitation;
      m.copyMessage = "";
    } else if (form.id === "p2p-access-form") {
      await invoke("p2p_set_permissions", { id: m.access.id, ...readAccess(data) });
      m.access = null;
    } else
      await invoke("p2p_join", {
        invitation: String(data.get("invitation") || "").trim(),
      });
    state.pageDirty = false;
    await refresh();
    await loadCollections();
    render();
    if (form.id === "p2p-invite-form") document.querySelector("#p2p-invitation")?.focus();
  }
  if (window.setInterval)
    window.setInterval(async () => {
      if(state.remoteProject){try{await refreshExternalSession();}catch{/* Keep the last readable copy. */}return;}
      if(state.view==='projects'&&!state.busy&&!state.navigating&&!state.pageDirty&&!state.modal){
        try{const links=await invoke('p2p_projects');if(state.view==='projects'&&!state.modal&&!state.busy&&JSON.stringify(links)!==JSON.stringify(state.externalProjects)){state.externalProjects=links;render();}}catch{}return;
      }
      if (
        state.view !== "sharing" ||
        state.busy ||
        state.pageDirty ||
        m.invitation
      )
        return;
      try {
        await refresh();
        if (state.view === "sharing" && !state.busy && !state.pageDirty && !m.invitation) render();
      } catch {
        /* Preserve the visible cached copy. */
      }
    }, 30000);
  return { markup, act, submit, model: m };
}
