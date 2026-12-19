import { mayEdit } from "../services/collaboration.js";
import { sharedProfileFields } from "../services/section-access.js";
import { localizedError, uiText, uiHtml } from "../services/interface-language.js";
import { projectsWithProfileNames } from "../services/workspace.js";
import { entityActions } from "./entity-actions.js";
import { createProjectDashboard } from "./project-dashboard.js";
import { e, field, select } from "./helpers.js";

export const directoryKinds = {
  get company() { return uiText("Empresas"); },
  get establishment() { return uiText("Establecimientos"); },
  get user() { return uiText("Usuarios y roles"); },
  get supplier() { return uiText("Proveedores"); },
  get subcontractor() { return uiText("Subcontratistas"); },
  get contact() { return uiText("Contactos"); },
  get project_profile() { return uiText("Fichas de obras"); },
  get client_profile() { return uiText("Datos ampliados de clientes"); },
  get contract() { return uiText("Contratos"); },
  get cost_center() { return uiText("Centros de costos"); },
  get unit() { return uiText("Unidades"); },
  get category() { return uiText("Categorías"); },
  get trade() { return uiText("Rubros"); },
  get document() { return uiText("Documentación"); },
  get crew() { return uiText("Cuadrillas"); },
};
const commonContact = [
  ["email", "Correo"],
  ["phone", "Teléfono"],
  ["address", "Domicilio"],
];
const fields = {
  company: [["cuit", "CUIT"], ...commonContact],
  establishment: [
    ["address", "Domicilio"],
    ["province", "Provincia"],
    ["locality", "Localidad"],
  ],
  user: [
    ["email", "Correo"],
    [
      "role",
      "Rol",
      [
        ["admin", "Administrador"],
        ["estimator", "Presupuestista"],
        ["planner", "Planificador"],
        ["viewer", "Consulta"],
      ],
    ],
  ],
  supplier: [["cuit", "CUIT"], ...commonContact],
  subcontractor: [["cuit", "CUIT"], ...commonContact],
  contact: [["position", "Cargo"], ...commonContact],
  project_profile: [
    ["building_type", "Tipo de edificio"],
    ["estimated_area", "Superficie estimada (m²)"],
    ["estimated_dimensions", "Dimensiones estimadas"],
    ["description", "Memoria descriptiva", "textarea"],
    ["address", "Ubicación"],
    ["province", "Provincia"],
    ["locality", "Localidad"],
    ["latitude", "Latitud"],
    ["longitude", "Longitud"],
    ["responsible_id", "Responsable", "user"],
    ["establishment_id", "Establecimiento", "establishment"],
    [
      "status",
      "Estado",
      [
        ["planned", "Planificada"],
        ["active", "En ejecución"],
        ["paused", "Pausada"],
        ["finished", "Finalizada"],
      ],
    ],
    ["start_date", "Inicio", "date"],
    ["end_date", "Fin previsto", "date"],
    ["general_expenses_percent", "Gastos generales predeterminados %"],
    ["financial_expenses_percent", "Gastos financieros predeterminados %"],
    ["profit_percent", "Beneficio predeterminado %"],
    ["discount_percent", "Descuento predeterminado %"],
    ["tax_percent", "Impuestos predeterminados %"],
    ["economic_parameters", "Criterio de ajuste / notas económicas"],
  ],
  client_profile: [
    ["cuit", "CUIT"],
    ...commonContact,
    ["notes", "Observaciones"],
  ],
  contract: [
    ["start_date", "Inicio", "date"],
    ["end_date", "Fin", "date"],
    [
      "currency",
      "Moneda",
      [
        ["ARS", "ARS"],
        ["USD", "USD"],
      ],
    ],
    ["amount", "Monto contractual"],
    ["payment_terms", "Condiciones de pago"],
    ["adjustment", "Regla de ajuste"],
    [
      "status",
      "Estado",
      [
        ["draft", "Borrador"],
        ["signed", "Firmado"],
        ["closed", "Cerrado"],
      ],
    ],
  ],
  cost_center: [
    ["description", "Alcance"],
    ["classification_id", "Clasificación", "category"],
  ],
  unit: [
    ["symbol", "Símbolo"],
    ["dimension", "Magnitud"],
  ],
  category: [["description", "Descripción"]],
  trade: [["description", "Descripción"]],
  document: [
    ["reference", "Ubicación / referencia del documento"],
    ["version", "Versión"],
    ["notes", "Notas"],
  ],
  crew: [
    ["specialty", "Especialidad"],
    ["members", "Integrantes / referencias"],
    ["pay_frequency", "Frecuencia de pago", [["weekly", "Semanal · viernes"], ["fortnight", "Quincenal · 15 y último día"], ["monthly", "Mensual · último día"]]],
    ["daily_rate", "Costo por jornada de cuadrilla completa"],
    ["pay_currency", "Moneda de la jornada", [["ARS", "ARS"], ["USD", "USD"]]],
    ["advance_recovery_percent", "Porcentaje a descontar de cada pago por anticipo (0 a 100)"],
  ],
};
export function createManagementWorkspace({
  invoke, live,
  state,
  lastWorkedEstimate,
  render,
  document,
  FormData,
  window,
}) {
  const projectKinds = [
    "project_profile",
    "contract",
    "cost_center",
    "document",
    "crew",
    "subcontractor",
  ];
  const scoped = () => Boolean(state.projectId);
  const organization = () =>
    state.organizations?.find(
      (o) =>
        o.id ===
        (state.projectId
          ? state.projects.find((p) => p.id === state.projectId)
              ?.organization_id
          : state.organizationId),
    );
  const company = () => organization()?.company_id;

  const visibleRecords = () =>
    (model.catalogs[model.kind] || []).filter((r) =>
      scoped()
        ? r.project_id === state.projectId
        : !state.organizationId ||
          (!r.project_id && (!r.company_id || r.company_id === company())),
    );
  const model = {
    mode: "dashboard",
    kind: "company",
    records: [],
    catalogs: {},
    editing: null,
    events: [],
  };
  let profile = null;
  const currentProject = () => state.projects.find(project => project.id === state.projectId);
  const activeProfile = () => state.view === "management" && profile?.editable &&
    profile.subscription === (state.remoteProject?.id || null) &&
    profile?.projectId === state.projectId && model.editing === profile?.draft ? profile : null;
  const profileFields = fields.project_profile.map(([key]) => key);
  const trimmed = value => String(value ?? "").trim();
  const profileValues = item => JSON.stringify([
    trimmed(item.name), trimmed(item.code), ...profileFields.map(key => trimmed(item.attributes?.[key])),
  ]);
  const editedProfile = session => profileValues(session.draft) !== profileValues(session.saved);
  const profileMessage = session => {
    if (session.status === "error") return session.error;
    if (session.status === "pending") return uiText("Cambios pendientes");
    if (session.status === "saving") return uiText("Guardando…");
    if (session.status === "saved") return uiText("Guardado automáticamente");
    return uiText("Guardado automático");
  };
  function showProfileStatus(session, status, error = "") {
    session.status = status;
    session.error = error;
    const form = document.querySelector(".physical-profile-editor");
    const feedback = form?.querySelector("[data-profile-save-status]");
    if (feedback) {
      feedback.textContent = profileMessage(session);
      feedback.dataset.status = status;
    }
    const discard = form?.querySelector("[data-profile-discard]");
    if (discard) discard.hidden = status !== "error";
  }
  function cancelProfileTimer(session) {
    if (session?.timer != null) window.clearTimeout(session.timer);
    if (session) session.timer = null;
  }
  function closeProfile() {
    cancelProfileTimer(profile);
    if (profile?.editable) void live?.release("project_data");
    profile = null;
    model.editing = null;
  }
  async function refreshProjectProfile() {
    const projectId = state.projectId;
    const records = await invoke("list_management_records", { kind: "project_profile", projectId });
    if (state.view !== "management" || state.projectId !== projectId) return false;
    model.catalogs.project_profile = [
      ...(model.catalogs.project_profile || []).filter(record => record.project_id !== projectId),
      ...records,
    ];
    if (!state.remoteProject) state.projects = projectsWithProfileNames(state.projects, records);
    return true;
  }
  const dashboard = createProjectDashboard({
    invoke,
    state,
    render,
    document,
    window,
    FormData,
    onLocationSaved: refresh,
    editProfile: async () => {
      const subscription = state.remoteProject?.id || null;
      const editable = subscription ? mayEdit(state, "project_data") : !currentProject()?.read_only;
      if (editable) await live?.acquire("project_data");
      try {
        if (!(await refreshProjectProfile())) {
          if (editable) await live?.release("project_data");
          return;
        }
      } catch (error) {
        if (editable) await live?.release("project_data");
        throw error;
      }
      model.kind = "project_profile";
      model.records = visibleRecords();
      model.mode = "directories";
      model.editing = structuredClone(
        model.records[0] || {
          name: currentProject()?.name || "",
          attributes: {},
          revision: 0,
          project_id: state.projectId,
        },
      );
      for (const [key, , type] of fields.project_profile) {
        if (Array.isArray(type) && !type.some(([value]) => value === model.editing.attributes[key]))
          model.editing.attributes[key] = type[0][0];
      }
      profile = { subscription, editable, projectId: state.projectId, draft: model.editing, saved: structuredClone(model.editing), status: "idle", error: "", timer: null, flight: null };
    },
  });
  function profileInput(target) {
    const session = activeProfile();
    if (!session || !target.closest?.(".physical-profile-editor")) return false;
    const { name, value } = target;
    if (typeof name !== "string") return false;
    const field = name === "name" || name === "code" ? session.draft : session.draft.attributes;
    const key = field === session.draft ? name : name.slice(5);
    if (field !== session.draft && !(name.startsWith("attr-") && profileFields.includes(key))) return false;
    if (session.subscription && name !== "name" && !sharedProfileFields.has(key)) return true;
    if ((field[key] ?? "") === value) return true;
    field[key] = value;
    cancelProfileTimer(session);
    if (session.flight || editedProfile(session)) {
      showProfileStatus(session, "pending");
      session.timer = window.setTimeout(() => { void flushProfile(); }, 450);
    } else {
      showProfileStatus(session, session.saved.id ? "saved" : "idle");
    }
    return true;
  }
  function profileFocusout(target) {
    if (activeProfile()?.status === "pending" && target.closest?.(".physical-profile-editor")) void flushProfile();
  }
  async function flushProfile({ create = false } = {}) {
    const session = activeProfile();
    if (!session) return true;
    cancelProfileTimer(session);
    if (session.flight) return session.flight;
    const { draft, projectId } = session;
    session.flight = (async () => {
      while (activeProfile() === session && (editedProfile(session) || (create && !session.saved.id))) {
        const snapshot = structuredClone(draft);
        const form = document.querySelector(".physical-profile-editor");
        if (!trimmed(snapshot.name) || (form && !form.checkValidity())) {
          showProfileStatus(session, "error", uiText("Completá o corregí los campos de la ficha para guardar."));
          return false;
        }
        showProfileStatus(session, "saving");
        try {
          const attributes = { ...snapshot.attributes };
          for (const key of profileFields) attributes[key] = trimmed(attributes[key]);
          if (["address", "locality", "province"].some(key => attributes[key] !== trimmed(session.saved.attributes?.[key]))) {
            delete attributes.address_lookup_status;
            delete attributes.address_lookup_point;
          }
          if (!session.subscription) session.id ||= snapshot.id || window.crypto.randomUUID();
          const saved = session.subscription
            ? await invoke("save_project_profile", {
                projectId, id: session.saved.id || null, revision: session.saved.revision,
                name: trimmed(snapshot.name),
                attributes: Object.fromEntries([...sharedProfileFields]
                  .filter(key => key === "status" || attributes[key] !== trimmed(session.saved.attributes?.[key]))
                  .map(key => [key, attributes[key]])),
              })
            : await invoke("save_management_record", { record: {
            id: session.id, kind: "project_profile", name: trimmed(snapshot.name), code: trimmed(snapshot.code),
            revision: session.saved.revision, company_id: company() || snapshot.company_id || null,
            parent_id: snapshot.parent_id || null, project_id: projectId,
            client_id: snapshot.client_id || currentProject()?.client_id || null, attributes,
          }});
          if (activeProfile() !== session) return false;
          session.saved = saved;
          const project = currentProject();
          if (project) {
            project.name = saved.name;
            const contextName = document.querySelector("[data-project-context-name]");
            if (contextName && contextName.textContent !== saved.name) contextName.textContent = saved.name;
          }
          draft.id = saved.id;
          draft.revision = saved.revision;
          draft.attributes = { ...saved.attributes, ...Object.fromEntries(profileFields.map(key => [key, draft.attributes[key] ?? ""])) };
          if (draft.code === snapshot.code) {
            draft.code = saved.code;
            const code = document.querySelector('.physical-profile-editor [name="code"]');
            if (code && code.value === (snapshot.code ?? "")) code.value = saved.code;
          }
          const records = model.catalogs.project_profile || [];
          model.catalogs.project_profile = [...records.filter(record => record.id !== saved.id), saved];
          model.records = visibleRecords();
          showProfileStatus(session, editedProfile(session) ? "pending" : "saved");
        } catch (error) {
          if (activeProfile() === session) showProfileStatus(session, "error", uiText("No se pudo guardar la ficha. {0}", [String(localizedError(error, state.language))]));
          return false;
        }
      }
      return true;
    })();
    try { return await session.flight; }
    finally { session.flight = null; }
  }
  async function refresh() {
    const projectId = state.projectId;
    const remoteProject = state.remoteProject;
    const kinds = Object.keys(directoryKinds);
    const values = await Promise.all(
      kinds.map((kind) =>
        invoke("list_management_records", { kind, projectId: null }),
      ),
    );
    model.catalogs = Object.fromEntries(
      kinds.map((kind, index) => [kind, values[index]]),
    );
    if (projectId && state.projectId === projectId && !remoteProject && !state.remoteProject) {
      state.projects = projectsWithProfileNames(state.projects, model.catalogs.project_profile);
    }
    model.records = visibleRecords();
    state.units = model.catalogs.unit;
    state.trades = model.catalogs.trade;
    if (scoped()) await dashboard.refresh();
  }
  const belongs = (r) =>
    !organization() ||
    (r.kind === "company"
      ? r.id === company()
      : !r.company_id || r.company_id === company());
  const options = (kind) => [
    ["", "Seleccionar"],
    ...(model.catalogs[kind] || [])
      .filter(belongs)
      .map((record) => [record.id, record.name]),
  ];
  function profileEditor(item) {
    const autosave = activeProfile();
    const attrs = item.attributes || {},
      main = [
        "building_type",
        "estimated_area",
        "estimated_dimensions",
        "address",
        "locality",
        "province",
        "start_date",
        "end_date",
      ];
    const input = ([key, label, type]) =>
      type === "textarea"
        ? `<label class="field profile-description"><span>${uiHtml(label)}</span><textarea name="attr-${e(key)}" rows="3" maxlength="20000">${e(attrs[key] || "")}</textarea></label>`
        : Array.isArray(type)
          ? select(uiText(label), "attr-" + key, type.map(([value, text]) => [value, uiText(text)]), attrs[key])
          : field(
              uiText(label),
              "attr-" + key,
              attrs[key] || "",
              type === "date" ? 'type="date"' : "",
            );
    return `<main class="feature-page physical-profile-page"><div class="feature-toolbar"><button class="btn" data-action="manage-dashboard">${uiHtml("← Tablero de obra")}</button><h1>${uiHtml("Ficha de la obra")}</h1></div><form id="management-form" class="physical-profile-editor"><div class="profile-main-grid">${field(uiText("Nombre"), "name", item.name || "", 'required maxlength="500"')}${fields.project_profile
      .filter(([key]) => main.includes(key))
      .map(input)
      .join(
        "",
      )}</div>${input(["description", "Memoria descriptiva", "textarea"])}<details><summary>${uiHtml("Datos adicionales y parámetros económicos")}</summary><div class="profile-main-grid">${fields.project_profile
      .filter(([key]) => !main.includes(key) && key !== "description")
      .map(input)
      .join(
        "",
      )}${field(uiText("Código"), "code", item.code || "")}</div></details><input type="hidden" name="company_id" value="${e(item.company_id || "")}"><input type="hidden" name="parent_id" value="${e(item.parent_id || "")}"><input type="hidden" name="client_id" value="${e(item.client_id || currentProject()?.client_id || "")}"><div class="compact-editor-actions">${autosave ? `<span class="profile-save-status" data-profile-save-status data-status="${autosave.status}" role="status">${e(profileMessage(autosave))}</span><button class="btn" type="button" data-action="manage-cancel" data-profile-discard ${autosave.status === "error" ? "" : "hidden"}>${uiHtml("Descartar pendientes")}</button>` : `<button class="btn" type="button" data-action="manage-cancel">${uiHtml("Cancelar")}</button>`}<button class="btn primary" type="submit">${uiHtml("Guardar ficha")}</button></div><p class="feature-error" role="alert"></p></form></main>`;
  }
  function markup() {
    const item = model.editing;
    if (scoped() && model.kind === "project_profile" && item)
      return profileEditor(item);
    if (
      scoped() &&
      model.kind === "project_profile" &&
      !item &&
      model.mode === "directories"
    )
      model.mode = "dashboard";
    if (scoped() && model.mode === "dashboard") {
      const last = lastWorkedEstimate();
      return `<main class="feature-page"><div class="feature-toolbar"><h1>${uiHtml("Proyecto")}</h1>${last ? `<button class="btn primary" data-action="manage-dashboard-budget" data-id="${e(last.id)}">${uiHtml("Ir al presupuesto: {0}", [last.title])}</button>` : ""}<button class="btn primary" data-action="manage-dashboard-profile">${mayEdit(state, "project_data") ? uiHtml("Editar proyecto") : uiHtml("Consultar ficha")}</button>${state.remoteProject ? "" : entityActions("project",state.projectId,state.projects.find(p=>p.id===state.projectId)?.name||"obra")}</div>${dashboard.markup(model.catalogs)}</main>`;
    }
    return `<main class="feature-page"><div class="feature-toolbar">${scoped() ? ("<button class=\"btn\" data-action=\"manage-dashboard\">" + uiHtml("← Tablero de obra") + "</button>") : ""}<h1>${scoped() ? uiHtml("Datos de la obra") : organization() ? uiHtml("Directorios de {0}", [e(organization().name)]) : uiHtml("Directorios")}</h1>${select(
      uiText("Directorio"),
      "management-kind",
      Object.entries(directoryKinds).filter(([kind]) =>
        scoped()
          ? projectKinds.includes(kind)
          : !["company", "supplier", "client_profile"].includes(kind),
      ),
      model.kind,
    )}<button class="btn primary" data-action="manage-new">${uiHtml("Nuevo registro")}</button>${scoped() || state.organizationId ? "" : ("<button class=\"btn\" data-action=\"manage-audit\">" + uiHtml("Historial de cambios") + "</button>")}</div>
      <div class="feature-columns"><section><table class="data-grid"><thead><tr><th>${uiHtml("Código")}</th><th>${uiHtml("Nombre")}</th><th></th></tr></thead><tbody>${model.records.map((record) => `<tr><td>${e(record.code)}</td><td>${e(record.name)}</td><td><button class="btn" data-action="manage-edit" data-id="${e(record.id)}">${uiHtml("Editar")}</button></td></tr>`).join("") || ("<tr><td colspan=\"3\">" + uiHtml("Sin registros. Creá el primero con el botón superior.") + "</td></tr>")}</tbody></table></section>
      ${
        item
          ? `<form id="management-form" class="feature-editor"><h2>${item.id ? uiHtml("Editar") : uiHtml("Nuevo")} · ${e(directoryKinds[model.kind])}</h2>${field(uiText("Nombre"), "name", item.name, "required maxlength=500")}${field(uiText("Código"), "code", item.code)}
        ${company() ? `<p>${uiHtml("Organización:")} <strong>${e(organization()?.name)}</strong></p>` : model.kind !== "company" ? select(uiText("Empresa"), "company_id", options("company"), item.company_id) : ""}
        ${scoped() ? `<p>${uiHtml("Obra:")} <strong>${e(state.projects.find((p) => p.id === state.projectId)?.name)}</strong></p>` : select(uiText("Obra relacionada"), "project_id", [["", uiText("Sin obra")], ...state.projects.map((project) => [project.id, project.name])], item.project_id)}
        ${select(uiText("Cliente relacionado"), "client_id", [["", uiText("Sin cliente")], ...state.clients.map((client) => [client.id, client.name])], item.client_id)}
        ${select(
          uiText("Registro superior / entidad del contacto"),
          "parent_id",
          [
            ["", uiText("Sin superior")],
            ...Object.values(model.catalogs)
              .flat()
              .filter(
                (record) =>
                  record.id !== item.id &&
                  belongs(record) &&
                  (!scoped() ||
                    !record.project_id ||
                    record.project_id === state.projectId),
              )
              .map((record) => [record.id, record.name]),
          ],
          item.parent_id,
        )}
        ${(fields[model.kind] || []).map(([key, label, type]) => (Array.isArray(type) ? select(uiText(label), "attr-" + key, type.map(([value, text]) => [value, uiText(text)]), item.attributes[key]) : ["user", "establishment", "category"].includes(type) ? select(label, "attr-" + key, options(type), item.attributes[key]) : type === "textarea" ? `<label class="field"><span>${uiHtml(label)}</span><textarea name="attr-${e(key)}" rows="5" maxlength="20000">${e(item.attributes[key] || "")}</textarea></label>` : field(uiText(label), "attr-" + key, item.attributes[key] || "", type === "date" ? 'type="date"' : ""))).join("")}
        <button class="btn primary" type="submit">${uiHtml("Guardar ficha")}</button><button class="btn" type="button" data-action="manage-cancel">${uiHtml("Cancelar")}</button><p class="feature-error" role="alert"></p>
      </form>`
          : `<aside class="feature-editor"><h2>${scoped() ? uiHtml("Datos de esta obra") : uiHtml("Directorio central")}</h2><p>${scoped() ? uiHtml("Las fichas mostradas pertenecen a la obra abierta. Administrá clientes y catálogos generales desde Inicio.") : uiHtml("Se muestran registros de esta organización y registros generales sin empresa asignada. Los datos públicos y el logotipo se editan desde su ficha.")}</p></aside>`
      }</div>
      ${model.events.length ? `<section><h2>${uiHtml("Historial de cambios")}</h2><table class="data-grid"><thead><tr><th>${uiHtml("Fecha")}</th><th>${uiHtml("Entidad")}</th><th>${uiHtml("Operación")}</th><th>${uiHtml("Identificador")}</th></tr></thead><tbody>${model.events.map((event) => `<tr><td>${e(event.occurred_at)}</td><td>${e(event.entity_type)}</td><td>${e(event.operation)}</td><td>${e(event.entity_id)}</td></tr>`).join("")}</tbody></table></section>` : ""}</main>`;
  }
  async function act(button) {
    const action = button.dataset.action;
    if (
      ["manage-dashboard", "manage-directories"].includes(action) &&
      state.pageDirty
    ) {
      if (
        !window.confirm(
          uiText("¿Descartar los cambios sin guardar antes de cambiar de vista?"),
        )
      )
        return;
      state.pageDirty = false;
      dashboard.resetTransient();
    }
    if (
      action.startsWith("manage-map-") ||
      action.startsWith("manage-attachment-") ||
      action.startsWith("manage-dashboard-")
    ) {
      await dashboard.act(button);
      return;
    }
    if (action === "manage-dashboard") {
      if (!(await flushProfile())) return;
      model.mode = "dashboard";
      closeProfile();
      await dashboard.refresh();
    }
    if (action === "manage-directories") model.mode = "directories";
    if (action === "open-management") {
      dashboard.resetTransient();
      state.view =
        state.organizationId && !state.projectId
          ? "organizations"
          : "management";
      model.mode = "dashboard";
      dashboard.model.mapExpanded = false;
      model.kind = scoped() ? "project_profile" : "establishment";
      closeProfile();
      model.events = [];
      model.records = [];
      model.catalogs = {};
      await refresh();
    }
    if (action === "manage-new") {
      dashboard.resetTransient();
      model.mode = "directories";
      model.editing = {
        attributes: {},
        revision: 0,
        project_id: state.projectId,
      };
    }
    if (action === "manage-edit")
      model.editing = structuredClone(
        model.records.find((record) => record.id === button.dataset.id),
      );
    if (action === "manage-cancel") {
      const session = activeProfile();
      if (
        (session ? editedProfile(session) : state.pageDirty) &&
        !window.confirm(session ? uiText("¿Descartar los cambios pendientes de la ficha?") : uiText("¿Descartar los cambios de la ficha?"))
      )
        return;
      closeProfile();
      state.pageDirty = false;
      if (scoped()) model.mode = "dashboard";
    }
    if (action === "manage-audit" && !state.organizationId)
      model.events = await invoke("list_change_events", { after: 0 });
    render();
  }
  async function change(target) {
    if (target.name === "attachment-description") {
      dashboard.model.attachmentDescription = target.value;
      return;
    }
    if (target.name !== "management-kind") return;
    if (
      state.pageDirty &&
      !window.confirm(
        uiText("¿Descartar los cambios de la ficha antes de cambiar de directorio?"),
      )
    ) {
      target.value = model.kind;
      return;
    }
    state.pageDirty = false;
    model.mode = "directories";
    model.kind = target.value;
    model.editing = null;
    model.records = visibleRecords();
    render();
  }
  async function submit(form) {
    if (form.id === "project-attachment-form") return dashboard.submit(form);
    if (activeProfile()) {
      for (const target of form.elements) profileInput(target);
      if (!(await flushProfile({ create: true }))) return;
      closeProfile();
      model.mode = "dashboard";
      state.message = uiText("Ficha guardada");
      await dashboard.refresh();
      render();
      return;
    }
    const data = new FormData(form),
      value = (key) => String(data.get(key) || "").trim();
    const attributes = {
      ...(model.editing.attributes || {}),
      ...Object.fromEntries(
        (fields[model.kind] || []).map(([key]) => [key, value("attr-" + key)]),
      ),
    };
    if (
      model.kind === "project_profile" &&
      ["address", "locality", "province"].some(
        (key) => attributes[key] !== model.editing.attributes?.[key],
      )
    ) {
      delete attributes.address_lookup_status;
      delete attributes.address_lookup_point;
    }
    const record = {
      id: model.editing.id || window.crypto.randomUUID(),
      kind: model.kind,
      name: value("name"),
      code: value("code"),
      revision: model.editing.revision,
      company_id: company() || value("company_id") || null,
      parent_id: value("parent_id") || null,
      project_id: scoped() ? state.projectId : value("project_id") || null,
      client_id: value("client_id") || null,
      attributes,
    };
    await invoke("save_management_record", { record });
    await refresh();
    model.editing = null;
    if (scoped()) model.mode = "dashboard";
    state.message = uiText("Ficha guardada");
    render();
  }
  return {
    markup,
    act,
    change,
    submit,
    profileInput,
    profileFocusout,
    flushProfile,
    refreshProjectProfile,
    model,
    afterRender() {
      dashboard.afterRender();
      if (activeProfile()) {
        const rename = document.querySelector('[data-action="edit-project"]');
        if (rename) rename.disabled = true;
      }
    },
    wheel: dashboard.wheel,
    pointerDown: dashboard.pointerDown,
    pointerMove: dashboard.pointerMove,
    pointerUp: dashboard.pointerUp,
    cancelPointer: dashboard.cancelPointer,
  };
}
