import { mayEdit } from "../services/collaboration.js";
import { appendSuggestedTasks, durationFromAcu } from "../services/ai-form-proposals.js";
import { weekdayName } from "../services/calendar.js";
import { displayDate, uiText, uiHtml } from "../services/interface-language.js";
import { exportGantt, exportPert } from "../services/workspace-exports.js";
import {
  criticalWalk,
  fitViewport,
  worldPoint,
  automaticPositions,
  withDependency,
  expectedPertDuration,
} from "../services/pert.js";
import { createGantt } from "./gantt.js";
import { createCalendarPicker } from "./calendar-picker.js";
import { e, field, select, dateToday } from "./helpers.js";
import {
  splitTask,
  taskPercent,
  allocatedPercent,
} from "../services/task-segments.js";
import { money, numeric, percentageOf, sumDecimals } from "../decimal.js";

export function createPlanningWorkspace({
  invoke,
  live,
  state,
  render,
  document,
  window,
  FormData,
}) {
  const model = {
    tab: "pert",
    calendarOpen: false,
    financeOpen: false,
    overview: [],
    generalCalendar: {
      revision: 0,
      nonworking_weekdays: [5, 6],
      exceptions: {},
    },
    cutMode: false,
    viewport: { x: 40, y: 40, zoom: 1 },
    splitting: null,
    erasing: null,
    connectFrom: null,
    pertQuery: "",
    revision: 0,
    history: [],
    historyRevision: "",
    projectId: null,
    plan: null,
    schedule: null,
    baselines: [],
    baselineId: "",
    editing: null,
    crews: [],
    asOf: dateToday(),
    dirty: false,
  };
  let drag = null;
  const uuid = () => window.crypto.randomUUID();
  const empty = () => ({
    calendar_overrides: { nonworking_weekdays: null, exceptions: {} },
    calendar: {
      start_date: dateToday(),
      nonworking_weekdays: [5, 6],
      holidays: [],
      exceptions: {},
    },
    finance: {
      cut_dates: [],
      collection_delay_days: 0,
      opening_cash: "0",
      retention_percent: "0",
      advance_recovery_percent: "0",
    },
    segments: {},
    presentation: {},
    tasks: [],
  });
  function applyCalendar() {
    if (!model.plan?.calendar_overrides) return;
    const local = model.plan.calendar_overrides;
    model.plan.calendar.nonworking_weekdays =
      local.nonworking_weekdays || model.generalCalendar.nonworking_weekdays;
    model.plan.calendar.exceptions = {
      ...model.generalCalendar.exceptions,
      ...local.exceptions,
    };
    for (const [date, x] of Object.entries(local.exceptions)) {
      const general = model.generalCalendar.exceptions[date];
      if (
        general &&
        general.description &&
        !x.description.includes(general.description)
      )
        model.plan.calendar.exceptions[date] = {
          ...x,
          description: [...(general.description + " · " + x.description)]
            .slice(0, 500)
            .join(""),
        };
    }
    model.plan.calendar.holidays = [];
  }
  async function refresh() {
    if (!model.projectId) {
      model.plan = empty();
      model.schedule = null;
      return;
    }
    const [saved, baselines, crews, history, general] = await Promise.all([
      invoke("get_project_plan", { projectId: model.projectId }),
      invoke("list_plan_baselines", { projectId: model.projectId }),
      invoke("list_management_records", { kind: "crew", projectId: null }),
      invoke("list_plan_revisions", { projectId: model.projectId }),
      invoke("get_general_calendar"),
    ]);
    model.generalCalendar = general || model.generalCalendar;
    model.plan = saved?.plan || empty();
    if (!model.plan.calendar_overrides)
      model.plan.calendar_overrides = {
        nonworking_weekdays:
          JSON.stringify(model.plan.calendar.nonworking_weekdays) ===
          JSON.stringify(model.generalCalendar.nonworking_weekdays)
            ? null
            : model.plan.calendar.nonworking_weekdays,
        exceptions: {
          ...model.plan.calendar.exceptions,
          ...Object.fromEntries(
            (model.plan.calendar.holidays || []).map((d) => [
              d,
              model.plan.calendar.exceptions?.[d] || {
                description: "Feriado previo",
                working: false,
              },
            ]),
          ),
        },
      };
    applyCalendar();
    model.plan.finance ||= {
      cut_dates: [],
      collection_delay_days: 0,
      opening_cash: "0",
      retention_percent: "0",
      advance_recovery_percent: "0",
    };
    model.plan.presentation ||= {};
    model.plan.segments ||= {};
    model.revision = saved?.revision || 0;
    model.baselines = baselines;
    model.history = history;
    model.crews = crews.filter(
      (c) => !c.project_id || c.project_id === model.projectId,
    );
    model.editing = null;
    model.dirty = false;
    model.overview = [];
    model.schedule = await invoke("calculate_schedule", {
      plan: model.plan,
      asOf: model.asOf,
    });
  }
  async function save() {
    model.dirty = true;
    applyCalendar();
    const saved = await invoke("save_project_plan", {
      projectId: model.projectId,
      revision: model.revision,
      plan: model.plan,
      asOf: model.asOf,
    });
    model.plan = saved.plan;
    model.revision = saved.revision;
    model.dirty = false;
    state.message = "";
    model.history = await invoke("list_plan_revisions", {
      projectId: model.projectId,
    }).catch(() => model.history);
    model.overview = [];
    model.schedule = await invoke("calculate_schedule", {
      plan: model.plan,
      asOf: model.asOf,
    }).catch((error) => {
      state.message = "Plan guardado. No se pudo actualizar la vista: " + error;
      return null;
    });
    render();
  }
  const options = (exclude = null) =>
    model.plan.tasks
      .filter((task) => task.id !== exclude)
      .map((task) => [task.id, task.name]);
  function chart() {
    const curve = model.schedule?.curve || [];
    if (!curve.length) return "";
    const total = Number(model.schedule.budget) || 1;
    const path = curve
      .map(
        (point, index) =>
          `${index ? "L" : "M"}${curve.length === 1 ? 500 : (index / (curve.length - 1)) * 1000},${200 - (Number(point.cumulative_cost) / total) * 180}`,
      )
      .join(" ");
    return `<section class="curve-panel"><h2>${uiHtml("Curva S · Costo planificado acumulado")}</h2><svg viewBox="0 0 1000 220" role="img" aria-label="${uiHtml("Curva de costos acumulados")}"><path d="${path}" fill="none" stroke="#1976a3" stroke-width="3"/><path d="M0,200 L1000,200" stroke="#bbb"/></svg><div class="curve-dates"><span>${e(curve[0].date)}</span><b>${money(model.schedule.budget)}</b><span>${e(curve.at(-1).date)}</span></div><details><summary>${uiHtml("Flujo previsto por día laborable")}</summary><table class="data-grid"><thead><tr><th>${uiHtml("Fecha")}</th><th>${uiHtml("Período")}</th><th>${uiHtml("Acumulado")}</th></tr></thead><tbody>${curve.map((point) => `<tr><td>${e(point.date)}</td><td>${money(point.period_cost)}</td><td>${money(point.cumulative_cost)}</td></tr>`).join("")}</tbody></table></details></section>`;
  }
  const calendarPicker = createCalendarPicker({ state, document });
  const ganttView = createGantt({
    state,
    model,
    document,
    save: () => save(),
    async createTask(range) {
      await openNewTask(range);
      render();
    },
    render,
  });
  function gantt() {
    return ganttView.markup();
  }

  const positions = () => {
    const defaults = automaticPositions(model.plan.tasks);
    return Object.fromEntries(
      model.plan.tasks.map((t) => [
        t.id,
        { ...defaults[t.id], ...model.plan.presentation?.[t.id] },
      ]),
    );
  };
  function pertEdges(pos) {
    return model.plan.tasks
      .flatMap((t) =>
        t.predecessors.map((d) => {
          if (!pos[d.task_id] || !pos[t.id]) return "";
          const a = pos[d.task_id],
            b = pos[t.id],
            x = a.x + 230,
            y = a.y + 48,
            tx = b.x,
            ty = b.y + 48,
            curve = Math.max(55, Math.abs(tx - x) / 2);
          const critical =
            model.schedule?.tasks.find((v) => v.id === t.id)?.critical &&
            model.schedule?.tasks.find((v) => v.id === d.task_id)?.critical;
          return `<g data-action="plan-erase-edge" data-from="${e(d.task_id)}" data-to="${e(t.id)}" class="pert-edge ${critical ? "critical" : ""}"><path d="M${x},${y} C${x + curve},${y} ${tx - curve},${ty} ${tx},${ty}" marker-end="url(#pert-arrow)"/><text x="${(x + tx) / 2}" y="${(y + ty) / 2 - 7}">${e(d.kind)}${d.lag_days ? " " + d.lag_days + " d" : ""}</text></g>`;
        }),
      )
      .join("");
  }
  function pert() {
    const pos = positions();
    const available = (model.lines || []).filter(
      (l) =>
        Number(allocatedPercent(model.plan, l.id)) < 100 &&
        l.description.toLowerCase().includes(model.pertQuery.toLowerCase()),
    );
    return `<section class="pert-workspace"><aside class="pert-palette"><h2>${uiHtml("Partidas del presupuesto")}</h2><p>${uiHtml("Arrastrá una partida al lienzo o usá «Añadir». Podés distribuir una partida entre varios tramos sin superar su cantidad.")}</p>${field(uiText("Buscar partida para PERT"), "pert-query", model.pertQuery, 'type="search"')}<div class="pert-source-list">${
      available
        .slice(0, 200)
        .map(
          (l) =>
            `<div class="pert-source" draggable="${mayEdit(state, "planning")}" data-pert-line="${e(l.id)}"><span>${e(l.description)}</span><button class="btn tiny" data-action="plan-add-line" data-id="${e(l.id)}">${uiHtml("Añadir")}</button></div>`,
        )
        .join("") || ("<p>" + uiHtml("No hay partidas disponibles.") + "</p>")
    }</div><p>${available.length} ${uiHtml("partidas disponibles")}</p></aside><section><div class="feature-toolbar"><p id="pert-instructions" role="status">${model.connectFrom ? uiHtml("Elegí la entrada de la tarea sucesora, o cancelá la conexión.") : uiHtml("Mové los nodos desde su cabecera. Arrastrá una salida hacia una entrada para conectar tareas (fin → inicio).")}</p><button class="btn ${model.erasing ? "primary" : ""}" data-action="plan-connect-cancel" aria-pressed="${Boolean(model.erasing)}">${model.erasing ? uiHtml("Listo") : uiHtml("Quitar")}</button>${model.erasing ? ("<button class=\"btn\" data-action=\"plan-erase-cancel\">" + uiHtml("Cancelar") + "</button><span>" + uiHtml("Tocá nodos o líneas para quitarlos. Listo guarda los cambios.") + "</span>") : ""}<button class="btn" data-action="plan-arrange">${uiHtml("Organizar nodos")}</button><div class="pert-camera" role="group" aria-label="${uiHtml("Vista del PERT")}"><button class="btn" data-action="plan-zoom-out" aria-label="${uiHtml("Alejar PERT")}">−</button><output data-pert-zoom>${Math.round(model.viewport.zoom * 100)} %</output><button class="btn" data-action="plan-zoom-in" aria-label="${uiHtml("Acercar PERT")}">+</button><button class="btn" data-action="plan-center">${uiHtml("Centrar / ver todo")}</button></div></div><div class="pert-scroll ${model.erasing ? "erasing" : ""}" data-pert-viewport aria-label="${uiHtml("Lienzo PERT, arrastrá el fondo para desplazar")}"><div class="pert-canvas" data-pert-canvas style="transform:translate(${model.viewport.x}px,${model.viewport.y}px) scale(${model.viewport.zoom})"><svg class="pert-connections" width="1" height="1" aria-label="${uiHtml("Conexiones de precedencia")}"><defs><marker id="pert-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#547387"/></marker></defs><g class="pert-edge-layer">${pertEdges(pos)}</g><path class="pert-wire-preview" hidden fill="none" stroke="#fb8a27" stroke-width="3"/></svg>${model.plan.tasks
      .map((t) => {
        const p = pos[t.id],
          scheduled = model.schedule?.tasks.find((v) => v.id === t.id);
        return `<article class="pert-node ${scheduled?.critical ? "critical" : ""}" data-pert-node="${e(t.id)}" style="left:${p.x}px;top:${p.y}px"><header data-pert-handle="${e(t.id)}" tabindex="0" aria-label="${uiHtml("Mover nodo {0}", [t.name])}">⋮⋮ ${e(t.name)}</header><div><span>${t.duration_days} ${uiHtml("días")} ${model.plan.segments?.[t.id] ? uiHtml("· {0} % de la partida", [numeric(taskPercent(model.plan, t.id))]) : ""} ${p.estimates ? uiHtml("· estimación PERT") : ""}</span><small>${e(scheduled?.start || "")} → ${e(scheduled?.finish || "")}</small><button class="btn tiny" data-action="plan-edit" data-id="${e(t.id)}">${uiHtml("Ver / editar tarea")}</button></div><button class="pert-port in" data-action="plan-connect-to" data-id="${e(t.id)}" data-pert-in="${e(t.id)}" aria-label="${uiHtml("Entrada de {0}", [t.name])}" title="${uiHtml("Entrada: conectar predecesora")}">●</button><button class="pert-port out" data-action="plan-connect-from" data-id="${e(t.id)}" data-pert-out="${e(t.id)}" aria-label="${uiHtml("Salida de {0}", [t.name])}" title="${uiHtml("Salida: conectar sucesora")}">●</button></article>`;
      })
      .join("")}</div></div></section></section>`;
  }
  async function connect(from, to) {
    const previous = structuredClone(model.plan);
    model.connectFrom = null;
    model.plan = withDependency(model.plan, from, to);
    try {
      await save();
    } catch (error) {
      model.plan = previous;
      render();
      throw error;
    }
  }
  async function addLine(id, x = 35, y = 35) {
    if (!mayEdit(state, "planning") || model.dirty) return;
    const line = model.lines.find((l) => l.id === id);
    if (!line || Number(allocatedPercent(model.plan, id)) >= 100)
      throw new Error(uiText("La partida no está disponible o ya tiene una tarea."));
    const project = model.projectId, revision = model.revision;
    const remaining = sumDecimals(["100", "-" + allocatedPercent(model.plan, id)]);
    const detail = line.analysis_id
      ? await invoke("get_analysis_details", {analysisId:line.analysis_id}).catch(() => null) : null;
    if (model.projectId !== project || model.revision !== revision || model.dirty || state.view !== "planning") return;
    const estimated = durationFromAcu(percentageOf(line.quantity || "0", remaining), detail?.components);
    const previous = structuredClone(model.plan),
      task = {
        id: uuid(),
        name: line.name || line.description,
        parent_id: null,
        estimate_line_id: id,
        duration_days: estimated?.days ?? 1,
        predecessors: [],
        assignments: [],
        not_before: null,
        finish_by: null,
        budget: line.total || "0",
        actual_progress: "0",
      };
    const sibling = model.plan.tasks.find((t) => t.estimate_line_id === id);
    if (sibling) {
      model.plan.segments ||= {};
      model.plan.segments[task.id] = {
        group_id: model.plan.segments[sibling.id].group_id,
        percent: remaining,
        base_budget: model.plan.segments[sibling.id].base_budget,
      };
    }
    model.plan.tasks.push(task);
    model.plan.presentation ||= {};
    model.plan.presentation[task.id] = {
      x,
      y,
    };
    try {
      await save();
    } catch (error) {
      model.plan = previous;
      model.dirty = false;
      render();
      throw error;
    }
  }
  function editor() {
    const task = model.editing;
    if (!task) return "";
    const range = task._ganttRange;
    const title = range ? (range.duration ? uiText("Nueva tarea") : uiText("Nuevo hito")) : uiText("Editar tarea / hito");
    const resources = [
      ...state.resources.map((resource) => [resource.id, resource.description]),
      ...model.crews.map((crew) => [crew.id, crew.name]),
    ];
    // A shared project may omit the owner’s global catalog and crews.
    // Keep the selected IDs even when a label isn't in this copy.
    if (state.remoteProject) {
      for (const { resource_id: id } of task.assignments)
        if (!resources.some(([key]) => key === id)) resources.push([id, id]);
    }
    return `<div class="modal-overlay task-editor-overlay"><section class="dialog-shell task-editor-dialog" role="dialog" aria-modal="true" aria-label="${range ? e(title) : uiHtml("Editar tarea o hito")}"><form id="planning-task-form"><div class="dialog-header"><h2>${e(title)}</h2><button class="close-dialog" type="button" data-action="plan-cancel" aria-label="${uiHtml("Cerrar editor de tarea")}">×</button></div><div class="compact-editor-body">${range ? `<p class="gantt-selection-dates">${range.duration ? uiHtml("Tramo marcado: {0} → {1}", [displayDate(range.start), displayDate(range.finish)]) : uiHtml("Fecha del hito: {0}", [displayDate(range.start)])}</p>` : ""}<div class="task-basic-grid">${field(uiText("Nombre"), "name", task.name, "required")}${select(uiText("Tarea superior"), "parent_id", [["", uiText("Sin superior")], ...options(task.id)], task.parent_id)}${select(uiText("Partida presupuestaria"), "estimate_line_id", [["", uiText("Sin partida vinculada")], ...(model.lines || []).map((line) => [line.id, line.description])], task.estimate_line_id)}${field(uiText("Duración en días laborables (0 = hito)"), "duration_days", task.duration_days, 'type="number" min="0" max="36500" required')}${field(uiText("No iniciar antes de"), "not_before", task.not_before || "", 'type="date"')}${field(uiText("Fecha límite de finalización"), "finish_by", task.finish_by || "", 'type="date"')}${field(uiText("Costo previsto (se toma de la partida cuando hay vínculo)"), "budget", task.budget, 'type="number" min="0" step="any" required')}${field(uiText("Avance real %"), "actual_progress", task.actual_progress, ("type=\"number\" min=\"0\" max=\"100\" step=\"any\" readonly title=\"" + uiHtml("Se actualiza al emitir certificados en Gestión de obra") + "\""))}
</div>${model.plan.segments?.[task.id] ? `<p class="segment-summary">${uiHtml("Tramo:")} ${numeric(taskPercent(model.plan, task.id))} %${task.estimate_line_id ? uiHtml(" · Cantidad: {0} {1}", [numeric(percentageOf(model.lines.find((l) => l.id === task.estimate_line_id)?.quantity || "0", taskPercent(model.plan, task.id))), e(model.lines.find((l) => l.id === task.estimate_line_id)?.unit || "")]) : ""}${uiHtml(". El costo se distribuye automáticamente.")}</p>` : ""}<details class="task-advanced" ${model.plan.presentation?.[task.id]?.estimates ? "open" : ""}><summary>${uiHtml("Estimación PERT (opcional)")}</summary><fieldset class="pert-estimates"><legend>${uiHtml("Estimación PERT (opcional)")}</legend><label><input type="checkbox" name="pert-estimated" ${task._pert || model.plan.presentation?.[task.id]?.estimates ? "checked" : ""}> ${uiHtml("Calcular duración con tres estimaciones")}</label><div class="form-grid">${["Optimista", "Probable", "Pesimista"].map((label, i) => field(label + " (días)", "pert-estimate-" + i, (task._pert || model.plan.presentation?.[task.id]?.estimates)?.[i] ?? task.duration_days, 'type="number" min="0" max="36500" step="1"')).join("")}</div><p>${uiHtml("Duración = (optimista + 4 × probable + pesimista) / 6, redondeada hacia arriba a días laborables.")}</p></fieldset></details><details class="task-advanced" ${task.predecessors.length ? "open" : ""}><summary>${uiHtml("Dependencias y desfases")}</summary>${task.predecessors
      .map(
        (dep, index) =>
          `<div class="dependency-row">${select(uiText("Tarea"), "predecessor-" + index, options(task.id), dep.task_id)}${select(
            uiText("Relación"),
            "dependency-kind-" + index,
            [
              ["FS", uiText("Fin → inicio")],
              ["SS", uiText("Inicio → inicio")],
              ["FF", uiText("Fin → fin")],
              ["SF", uiText("Inicio → fin")],
            ],
            dep.kind,
          )}${field(uiText("Desfase laborable"), "lag-" + index, dep.lag_days, 'type="number" min="-36500" max="36500"')}<button type="button" class="btn" data-action="plan-remove-dependency" data-index="${index}">${uiHtml("Quitar")}</button></div>`,
      )
      .join(
        "",
      )}<button class="btn" type="button" data-action="plan-add-dependency">${uiHtml("Agregar dependencia")}</button></details><details class="task-advanced" ${task.assignments.length ? "open" : ""}><summary>${uiHtml("Cuadrillas, equipos y recursos")}</summary>${task.assignments
      .map(
        (assignment, index) =>
          `<div class="dependency-row">${select(uiText("Recurso"), "assignment-" + index, resources, assignment.resource_id)}${select(
            uiText("Tipo"),
            "assignment-kind-" + index,
            [
              ["crew", uiText("Cuadrilla")],
              ["equipment", uiText("Equipo")],
              ["resource", uiText("Recurso")],
            ],
            assignment.kind,
          )}${field(uiText("Unidades por día"), "units-" + index, assignment.units_per_day, 'type="number" min="0" step="any"')}<button type="button" class="btn" data-action="plan-remove-assignment" data-index="${index}">${uiHtml("Quitar")}</button></div>`,
      )
      .join(
        "",
      )}<button class="btn" type="button" data-action="plan-add-assignment">${uiHtml("Asignar recurso")}</button></details><p class="feature-error" role="alert"></p></div><div class="compact-editor-actions"><button class="btn" type="button" data-action="plan-split" data-id="${e(task.id)}" ${model.plan.tasks.some((t) => t.id === task.id) ? "" : "disabled"}>${uiHtml("Dividir en tramos")}</button><button class="btn primary" type="submit">${uiHtml("Guardar tarea y recalcular")}</button><button class="btn" type="button" data-action="plan-cancel">${uiHtml("Cancelar")}</button><button class="btn" type="button" data-action="plan-delete">${uiHtml("Eliminar tarea")}</button></div></form></section></div>`;
  }
  function splitEditor() {
    const t = model.splitting;
    if (!t) return "";
    return `<div class="modal-overlay"><section class="dialog-shell split-task-dialog" role="dialog" aria-modal="true" aria-label="${uiHtml("Dividir tarea en tramos")}"><form id="planning-split-form"><div class="dialog-header"><h2>${uiHtml("Dividir {0}", [t.name])}</h2><button class="close-dialog" type="button" data-action="plan-split-cancel" aria-label="${uiHtml("Cerrar división")}">×</button></div><div class="compact-editor-body"><p>${uiHtml("Se reparte la cantidad y el costo de esta tarea. Cada tramo tendrá su duración, dependencias y avance. Podés volver a dividir cualquier tramo.")}</p><div class="task-basic-grid">${field(uiText("Nombre del primer tramo"), "first-name", t.name + " · tramo 1", "required")}${field(uiText("Nombre del segundo tramo"), "second-name", t.name + " · tramo 2", "required")}${field(uiText("Porcentaje para el primer tramo"), "first-share", "50", 'type="number" min="0.000001" max="99.999999" step="any" required')}${field(uiText("Duración del primer tramo"), "first-days", Math.max(1, Math.ceil(t.duration_days / 2)), 'type="number" min="0" max="36500" required')}${field(uiText("Duración del segundo tramo"), "second-days", Math.max(1, Math.floor(t.duration_days / 2)), 'type="number" min="0" max="36500" required')}</div><p>${uiHtml("El segundo recibe el porcentaje restante. Se conectan fin → inicio; después podés separar sus etapas editando fechas o precedencias.")}</p><p class="feature-error" role="alert"></p></div><div class="compact-editor-actions"><button class="btn" type="button" data-action="plan-split-cancel">${uiHtml("Cancelar")}</button><button class="btn primary" type="submit">${uiHtml("Dividir tarea")}</button></div></form></section></div>`;
  }
  function criticalExplanation() {
    const walk = criticalWalk(model.plan, model.schedule);
    const tasks = model.plan.tasks.filter((t) =>
      model.schedule?.tasks.some((s) => s.id === t.id && s.critical),
    );
    return `<details class="planning-options"><summary>${uiHtml("Cómo se calcula la duración · camino crítico")}</summary>${walk.simple ? `<p class="critical-walk"><strong>${uiHtml("Un recorrido crítico:")}</strong> ${walk.tasks.map((t) => e(t.name) + " (" + t.duration_days + " d)").join(" → ")} = <strong>${model.schedule.duration_days} ${uiHtml("días laborables")}</strong>.</p>` : ""}<p>${uiHtml("Las ramas en paralelo no se suman entre sí. El plazo incluye calendario, desfases y restricciones. Una tarea desconectada no retrasa a las demás salvo que termine después.")}</p><ul>${tasks.map((t) => `<li>${e(t.name)} · ${t.duration_days} ${uiHtml("días")}${t.predecessors.length ? uiHtml(" · depende de {0}", [t.predecessors.map((d) => e(model.plan.tasks.find((p) => p.id === d.task_id)?.name || "") + " (" + e(d.kind) + (d.lag_days ? " " + d.lag_days + " d" : "") + ")").join(", ")]) : ""}</li>`).join("")}</ul><strong>${uiHtml("Total del cronograma:")} ${model.schedule?.duration_days || 0} ${uiHtml("días laborables")}</strong></details>`;
  }
  function markup() {
    const calendar = document.querySelector(".planning-calendar");
    if (calendar) model.calendarOpen = calendar.open;
    if (model.plan)
      calendarPicker.configure(
        {
          ...model.plan.calendar,
          exceptions: model.plan.calendar_overrides?.exceptions || {},
          holidays: [],
        },
        model.projectId + ":" + model.revision,
      );
    return `<main class="feature-page"><div class="feature-toolbar"><h1>${uiHtml("Planificación de obras")}</h1><span class="scope-label">${e(state.projects.find((p) => p.id === state.projectId)?.name)}</span>${state.aiActionsEnabled && state.estimateId && !state.remoteProject && model.tab === "pert" ? `<button class="btn ai-button" data-action="form-ai-open" data-kind="plan" ${model.editing || model.splitting || model.erasing || model.dirty ? "disabled" : ""}>${uiHtml("Proponer tareas con IA")}</button>` : ""}${model.projectId ? ("<button class=\"btn primary\" data-action=\"plan-new\">" + uiHtml("Nueva tarea / hito") + "</button>") : ""}</div>${
      !model.projectId
        ? ("<p>" + uiHtml("Seleccioná una obra para planificar.") + "</p>")
        : `
      <nav class="planning-tabs" aria-label="${uiHtml("Vistas de planificación")}"><button class="btn ${model.tab === "pert" ? "active" : ""}" role="tab" aria-selected="${model.tab === "pert"}" data-action="plan-view" data-view="pert">PERT</button><button class="btn ${model.tab === "gantt" ? "active" : ""}" role="tab" aria-selected="${model.tab === "gantt"}" data-action="plan-view" data-view="gantt">Gantt</button>${model.tab === "gantt" ? ("<label>" + uiHtml("Altura de PDF") + " <select data-gantt-height><option value=\"210\">" + uiHtml("A4 apaisada · 210 mm") + "</option><option value=\"297\">" + uiHtml("A3 apaisada · 297 mm") + "</option><option value=\"420\">" + uiHtml("A2 apaisada · 420 mm") + "</option><option value=\"custom\">" + uiHtml("Personalizada") + "</option></select></label><label data-gantt-custom-field hidden><input type=\"number\" data-gantt-custom-height aria-label=\"" + uiHtml("Altura personalizada en milímetros") + "\" min=\"80\" max=\"5000\" value=\"600\"> " + uiHtml("mm") + "</label>") : ""}<button class="btn" data-action="plan-export-pdf">${uiHtml("Exportar PDF")}</button></nav><div class="planning-overview-row"><details class="planning-options planning-calendar" ${model.calendarOpen ? "open" : ""}><summary>${uiHtml("Calendario de la obra")}</summary><form id="planning-settings" class="feature-toolbar">${field(uiText("Inicio del proyecto"), "start_date", model.plan.calendar.start_date, 'type="date" required')}${field(uiText("Fecha de seguimiento"), "as_of", model.asOf, 'type="date" required')}<p>${uiHtml("Los feriados generales se administran en")} <button type="button" class="link" data-action="open-general-calendar">${uiHtml("Datos generales")}</button>${uiHtml(". Aquí solo modificás esta obra.")}</p><label><input type="checkbox" name="custom_week" ${model.plan.calendar_overrides?.nonworking_weekdays ? "checked" : ""}> ${uiHtml("Personalizar semana laborable de esta obra")}</label><fieldset><legend>${uiHtml("Días laborables (si se personaliza la semana)")}</legend>${Array.from({length: 7}, (_, index) => `<label><input type="checkbox" name="workday" value="${index}" ${model.plan.calendar.nonworking_weekdays.includes(index) ? "" : "checked"}>${e(weekdayName(index))}</label>`).join("")}</fieldset><details><summary>${uiHtml("Feriados heredados del")} <button type="button" class="link" data-action="open-general-calendar">${uiHtml("calendario general")}</button></summary>${
        Object.entries(model.generalCalendar.exceptions || {})
          .sort(([a], [b]) => a.localeCompare(b))
          .map(
            ([date, x]) =>
              `<p>${e(date)} · ${e(x.description)} · ${x.working ? uiHtml("Laborable general") : uiHtml("No laborable general")} <button type="button" class="btn tiny" data-action="plan-calendar-override" data-date="${date}">${calendarPicker.model.exceptions[date] ? uiHtml("Restaurar criterio general") : uiHtml("Cambiar solo en esta obra")}</button></p>`,
          )
          .join("") || uiHtml("Sin feriados generales cargados.")
      }</details><div data-calendar-picker>${calendarPicker.markup()}</div><button class="btn primary" type="submit">${uiHtml("Guardar calendario")}</button><p class="feature-error" role="alert"></p></form></details>
      <div class="planning-metrics"><span>${uiHtml("Duración")} <b>${model.schedule?.duration_days || 0} ${uiHtml("días laborables")}</b></span><span>${uiHtml("Fin previsto")} <b>${e(model.schedule?.finish)}</b></span><span>${uiHtml("Planificado")} <b>${numeric(model.schedule?.planned_progress)} %</b></span><span>${uiHtml("Real")} <b>${numeric(model.schedule?.actual_progress)} %</b></span><span>${model.dirty ? uiHtml("Cambios sin guardar") : uiHtml("Revisión {0}", [model.revision])}</span></div></div>
      ${model.schedule?.warnings.map((warning) => `<p class="feature-error">${e(warning)}</p>`).join("") || ""}${criticalExplanation()}${editor()}${splitEditor()}${model.tab === "pert" ? pert() : gantt()}<div class="feature-columns"></div>`
    }</main>`;
  }
  async function loadLines() {
    const estimates = await invoke("list_project_estimates", {
      projectId: model.projectId,
    });
    const arrays = await Promise.all(
      estimates.map(async (estimate) =>
        (await invoke("list_estimate_lines", { estimateId: estimate.id })).map(
          (line) => ({
            ...line,
            name: line.description,
            description:
              line.description +
              " · " +
              estimate.title +
              (estimate.issued ? " (emitido)" : " (borrador)"),
          }),
        ),
      ),
    );
    model.lines = arrays.flat();
  }
  async function applyAiTasks(tasks, existing, origin) {
    const valid = () => !state.remoteProject && model.projectId === origin.projectId
      && state.estimateId === origin.estimateId && origin.revision === model.revision
      && !model.editing && !model.splitting && !model.erasing && !model.dirty && !state.pageDirty;
    if (!valid()) throw new Error(uiText("Cambió la planificación. Volvé a preparar la propuesta."));
    const lines = await invoke("list_estimate_lines", {estimateId:origin.estimateId});
    const active = new Map(lines.map(line => [line.id, line]));
    for (const task of tasks) {
      if (!task.line) continue;
      const line = active.get(task.line.id);
      if (!line || line.analysis_id !== task.line.analysis_id || line.quantity !== task.line.quantity
          || line.unit !== task.line.unit || model.plan.tasks.some(row => row.estimate_line_id === line.id))
        throw new Error(uiText("Cambió una partida de la propuesta. Volvé a prepararla."));
    }
    if (!valid()) throw new Error(uiText("Cambió la planificación. Volvé a preparar la propuesta."));
    const previous = model.plan;
    const tab = model.tab;
    model.plan = appendSuggestedTasks(previous, tasks, existing, uuid);
    model.tab = "pert";
    try {
      await save();
      const viewport = document.querySelector("[data-pert-viewport]");
      if (viewport) {
        model.viewport = fitViewport({...automaticPositions(model.plan.tasks),...model.plan.presentation}, viewport.clientWidth, viewport.clientHeight);
        syncViewport();
      }
    } catch (error) {
      model.plan = previous;
      model.tab = tab;
      model.dirty = false;
      throw error;
    }
  }

  async function openNewTask(range = null) {
    const projectId = model.projectId;
    await loadLines();
    if (state.view !== "planning" || model.projectId !== projectId) return;
    await live?.acquire("planning");
    model.editing = {
      id: uuid(),
      name: range?.duration === 0 ? uiText("Nuevo hito") : uiText("Nueva tarea"),
      parent_id: null,
      estimate_line_id: null,
      duration_days: range?.duration ?? 1,
      predecessors: [],
      assignments: [],
      not_before: range?.start ?? null,
      finish_by: null,
      budget: "0",
      actual_progress: "0",
      _ganttRange: range,
    };
  }

  function readTask(form) {
    const data = new FormData(form),
      value = (name) => String(data.get(name) || "").trim();
    const task = {
      ...model.editing,
      name: value("name"),
      parent_id: value("parent_id") || null,
      estimate_line_id: value("estimate_line_id") || null,
      duration_days: Number(value("duration_days")),
      not_before: value("not_before") || null,
      finish_by: value("finish_by") || null,
      budget: value("budget"),
      actual_progress:
        model.plan.tasks.find((t) => t.id === model.editing.id)
          ?.actual_progress || "0",
    };
    task.predecessors = task.predecessors.map((_, index) => ({
      task_id: value("predecessor-" + index),
      kind: value("dependency-kind-" + index),
      lag_days: Number(value("lag-" + index)),
    }));
    task.assignments = task.assignments.map((_, index) => ({
      resource_id: value("assignment-" + index),
      kind: value("assignment-kind-" + index),
      units_per_day: value("units-" + index),
    }));

    if (data.get("pert-estimated")) {
      task._pert = [0, 1, 2].map((i) => Number(value("pert-estimate-" + i)));
      task.duration_days = expectedPertDuration(...task._pert);
    } else task._pert = null;
    return task;
  }
  async function act(button) {
    const action = button.dataset.action;
    if (action === "plan-export-pdf") {
      const title = state.projects.find(p => p.id === state.projectId)?.name || "Obra";
      if (model.tab === "pert") await exportPert(invoke, title, model.plan, model.schedule, positions());
      else {
        const height = document.querySelector("[data-gantt-height]").value;
        const millimeters = Number(height === "custom" ? document.querySelector("[data-gantt-custom-height]").value : height);
        const baseline = model.baselines.find(item => item.id === model.baselineId);
        await exportGantt(invoke, title, model.plan, model.schedule, millimeters, baseline?.schedule);
      }
      return;
    }
    if (
      model.erasing &&
      !["plan-connect-cancel", "plan-erase-cancel", "plan-erase-edge"].includes(
        action,
      )
    ) {
      if (action === "open-planning") model.erasing = null;
      else return;
    }
    if (
      state.pageDirty &&
      ["plan-finance-mark", "plan-cut-date"].includes(action)
    ) {
      if (
        !window.confirm(
          uiText("¿Descartar los cambios del formulario antes de marcar cortes?"),
        )
      )
        return;
      state.pageDirty = false;
    }
    if (action === "plan-finance-mark") {
      model.cutMode = !model.cutMode;
      render();
      return;
    }
    if (action === "plan-cut-date") {
      if (
        model.movedCut?.date === button.dataset.date &&
        Date.now() - model.movedCut.at < 600
      )
        return;
      const previous = structuredClone(model.plan);
      model.plan.finance ||= {
        cut_dates: [],
        collection_delay_days: 0,
        opening_cash: "0",
        retention_percent: "0",
        advance_recovery_percent: "0",
      };
      const date = button.dataset.date,
        cuts = model.plan.finance.cut_dates;
      model.plan.finance.cut_dates = cuts.includes(date)
        ? cuts.filter((d) => d !== date)
        : [...cuts, date].sort();
      try {
        await save();
        render();
      } catch (error) {
        model.plan = previous;
        model.dirty = false;
        throw error;
      }
      return;
    }
    if (
      state.pageDirty &&
      ["plan-finance-conditions", "plan-overview-refresh"].includes(action)
    ) {
      window.alert(
        uiText("Guardá primero los cambios del formulario para conservarlos antes de actualizar esta vista."),
      );
      return;
    }
    if (action === "plan-finance-conditions") {
      model.financeOpen = !model.financeOpen;
      render();
      return;
    }
    if (action === "plan-overview-refresh") {
      model.overview =
        (await invoke("certification_overview", {
          projectId: model.projectId,
          estimateId: state.estimateId,
          asOf: model.asOf,
        })) || [];
      render();
      return;
    }
    if (action === "plan-calendar-override") {
      model.calendarOpen = true;
      const entries = calendarPicker.value(),
        date = button.dataset.date;
      if (entries[date]) delete entries[date];
      else {
        const base = model.generalCalendar.exceptions[date];
        entries[date] = {
          description: base.description,
          working: !base.working,
        };
      }
      calendarPicker.model.exceptions = entries;
      state.pageDirty = true;
      render();
      return;
    }
    if (action.startsWith("plan-calendar-")) {
      model.calendarOpen = true;
      calendarPicker.act(button);
      return;
    }
    if (action.startsWith("plan-gantt-")) {
      ganttView.act(action);
      return;
    }
    if (["plan-zoom-in", "plan-zoom-out", "plan-center"].includes(action)) {
      const viewport = document.querySelector("[data-pert-viewport]");
      if (!viewport) return;
      if (action === "plan-center")
        model.viewport = fitViewport(
          positions(),
          viewport.clientWidth,
          viewport.clientHeight,
        );
      else {
        const old = model.viewport,
          z = Math.max(
            0.1,
            Math.min(3, old.zoom * (action === "plan-zoom-in" ? 1.25 : 0.8)),
          ),
          cx = viewport.clientWidth / 2,
          cy = viewport.clientHeight / 2;
        model.viewport = {
          x: cx - ((cx - old.x) * z) / old.zoom,
          y: cy - ((cy - old.y) * z) / old.zoom,
          zoom: z,
        };
      }
      syncViewport();
      if (action === "plan-center")
        viewport.scrollIntoView({ block: "center" });
      return;
    }
    if (action === "plan-split") {
      if (state.pageDirty) {
        throw new Error(
          uiText("Guardá o cancelá la edición antes de dividir la tarea."),
        );
      }
      if (!model.editing) await live?.acquire("planning");
      model.splitting = structuredClone(
        model.plan.tasks.find((t) => t.id === button.dataset.id),
      );
      model.editing = null;
      render();
      return;
    }
    if (action === "plan-split-cancel") {
      if (
        state.pageDirty &&
        !window.confirm(uiText("¿Descartar la división sin guardar?"))
      )
        return;
      model.splitting = null;
      await live?.release("planning");
      state.pageDirty = false;
      render();
      return;
    }
    if (
      state.pageDirty &&
      [
        "plan-add-line",
        "plan-arrange",
        "plan-connect-from",
        "plan-connect-to",
      ].includes(action)
    ) {
      if (
        !window.confirm(
          uiText("¿Descartar los cambios de la tarea antes de modificar el diagrama?"),
        )
      )
        return;
      model.editing = null;
      await live?.release("planning");
      state.pageDirty = false;
    }
    if (
      !mayEdit(state, "planning") &&
      ![
        "open-planning",
        "plan-view",
        "plan-edit",
        "plan-cancel",
        "plan-erase-cancel",
        "plan-connect-cancel",
      ].includes(action)
    )
      throw new Error(uiText("La obra externa es de solo lectura."));
    if (action === "plan-view") {
      if (
        state.pageDirty &&
        !window.confirm(
          uiText("¿Descartar los cambios de la tarea antes de cambiar de vista?"),
        )
      )
        return;
      model.tab = button.dataset.view;
      model.editing = null;
      await live?.release("planning");
      state.pageDirty = false;
      model.connectFrom = null;
    }
    if (action === "plan-add-line") {
      const host = document.querySelector("[data-pert-viewport]"),
        rect = host?.getBoundingClientRect();
      const point = rect
        ? worldPoint(
            model.viewport,
            rect,
            rect.left + host.clientWidth / 2,
            rect.top + host.clientHeight / 2,
          )
        : { x: 150, y: 100 };
      await addLine(button.dataset.id, point.x - 115, point.y - 48);
      return;
    }
    if (action === "plan-arrange") {
      const auto = automaticPositions(model.plan.tasks);
      for (const t of model.plan.tasks) {
        model.plan.presentation[t.id] = {
          ...model.plan.presentation[t.id],
          ...auto[t.id],
        };
      }
      await save();
      return;
    }
    if (action === "plan-connect-from") {
      model.connectFrom = button.dataset.id;
    }
    if (action === "plan-connect-to") {
      if (model.connectFrom) {
        await connect(model.connectFrom, button.dataset.id);
        return;
      }
    }
    if (action === "plan-connect-cancel") {
      model.connectFrom = null;
      if (model.erasing) {
        await save();
        await live?.release("planning");
        model.erasing = null;
        state.pageDirty = false;
      } else if (mayEdit(state, "planning")) {
        await live?.acquire("planning");
        model.erasing = structuredClone(model.plan);
      }
      render();
      return;
    }
    if (action === "plan-erase-cancel") {
      model.plan = model.erasing || model.plan;
      await live?.release("planning");
      model.erasing = null;
      model.dirty = false;
      state.pageDirty = false;
      render();
      return;
    }
    if (action === "plan-erase-edge") {
      if (model.erasing) {
        const task = model.plan.tasks.find((t) => t.id === button.dataset.to);
        task.predecessors = task.predecessors.filter(
          (d) => d.task_id !== button.dataset.from,
        );
        model.dirty = true;
        state.pageDirty = true;
        render();
      }
      return;
    }
    if (
      (action.startsWith("plan-add-") || action.startsWith("plan-remove-")) &&
      model.editing
    ) {
      const form = document.querySelector("#planning-task-form");
      if (form) model.editing = readTask(form);
    }
    if (action === "open-planning") {
      calendarPicker.reset();
      state.view = "planning";
      if (!state.projectId) throw new Error(uiText("Abrí una obra desde Inicio"));
      if (model.projectId !== state.projectId)
        model.viewport = { x: 40, y: 40, zoom: 1 };
      model.projectId = state.projectId;
      model.splitting = null;
      model.baselineId = "";
      model.historyRevision = "";
      model.erasing = null;
      model.plan = empty();
      model.schedule = null;
      model.baselines = [];
      model.history = [];
      model.lines = [];
      model.editing = null;
      await refresh();
      await loadLines();
    }
    if (action === "plan-new") await openNewTask();
    if (action === "plan-edit") {
      await loadLines();
      const task = model.plan.tasks.find((task) => task.id === button.dataset.id);
      if (!task) return;
      if (mayEdit(state, "planning")) await live?.acquire("planning");
      model.editing = structuredClone(task);
    }
    if (action === "plan-cancel") {
      if (
        state.pageDirty &&
        !window.confirm(uiText("¿Descartar los cambios de la tarea?"))
      )
        return;
      model.editing = null;
      await live?.release("planning");
      state.pageDirty = false;
    }
    if (action === "plan-delete") {
      if (
        model.plan.tasks.some(
          (task) =>
            task.parent_id === model.editing.id ||
            task.predecessors.some((dep) => dep.task_id === model.editing.id),
        )
      )
        throw new Error(uiText("Quitá primero las dependencias o tareas hijas"));
      if (
        !window.confirm(
          uiText("¿Eliminar la tarea del cronograma actual? Las revisiones y líneas base anteriores se conservan."),
        )
      )
        return;
      const previous = structuredClone(model.plan);
      delete model.plan.presentation?.[model.editing.id];
      delete model.plan.segments?.[model.editing.id];
      model.plan.tasks = model.plan.tasks.filter(
        (task) => task.id !== model.editing.id,
      );
      try {
        await save();
        await live?.release("planning");
        model.editing = null;
      } catch (error) {
        model.plan = previous;
        throw error;
      }
    }
    if (action === "plan-recover") {
      const previous = model.history.find(
        (saved) => String(saved.revision) === model.historyRevision,
      );
      if (!previous) throw new Error(uiText("Seleccioná una revisión"));
      if (
        !window.confirm(
          uiText("¿Recuperar esta revisión? Se guardará como una nueva versión; el historial se conserva."),
        )
      )
        return;
      const current = structuredClone(model.plan);
      model.plan = structuredClone(previous.plan);
      try {
        await save();
      } catch (error) {
        model.plan = current;
        throw error;
      }
    }
    if (action === "plan-add-dependency" && options(model.editing.id).length)
      model.editing.predecessors.push({
        task_id: options(model.editing.id)[0][0],
        kind: "FS",
        lag_days: 0,
      });
    if (action === "plan-remove-dependency")
      model.editing.predecessors.splice(Number(button.dataset.index), 1);
    if (action === "plan-add-assignment") {
      const id = state.resources[0]?.id || model.crews[0]?.id;
      if (id)
        model.editing.assignments.push({
          resource_id: id,
          kind: state.resources.length ? "resource" : "crew",
          units_per_day: "1",
        });
    }
    if (action === "plan-remove-assignment")
      model.editing.assignments.splice(Number(button.dataset.index), 1);
    if (action === "plan-baseline") {
      const name = window.prompt(
        uiText("Nombre de la línea base"),
        "Línea base " + (model.baselines.length + 1),
      );
      if (!name) return;
      await save();
      await invoke("create_plan_baseline", {
        projectId: model.projectId,
        name,
        asOf: model.asOf,
      });
      model.baselines = await invoke("list_plan_baselines", {
        projectId: model.projectId,
      });
    }
    render();
  }
  async function change(target) {
    if (target.matches?.("[data-gantt-height]")) {
      document.querySelector("[data-gantt-custom-field]").hidden = target.value !== "custom";
      return;
    }
    if (calendarPicker.change(target)) return;
    if (target.name === "pert-query") {
      model.pertQuery = target.value;
      render();
      return;
    }
    if (target.name === "planning-history")
      model.historyRevision = target.value;
    if (target.name === "planning-baseline") {
      model.baselineId = target.value;
      render();
    }
  }
  async function submit(form) {
    if (model.erasing) throw new Error(uiText("Confirmá con Listo o cancelá el modo Quitar antes de guardar otro formulario."));
    const data = new FormData(form),
      value = (name) => String(data.get(name) || "").trim();
    if (form.id === "planning-finance") {
      const previous = structuredClone(model.plan);
      model.plan.finance = {
        cut_dates: [
          ...new Set(
            [...data.getAll("cut_date").map(String), value("new_cut")].filter(
              Boolean,
            ),
          ),
        ].sort(),
        collection_delay_days: Number(value("collection_delay_days")),
        opening_cash: value("opening_cash"),
        cash_currency: value("cash_currency"),
        retention_percent: value("retention_percent"),
        advance_recovery_percent: value("advance_recovery_percent"),
      };
      try {
        await save();
        render();
      } catch (error) {
        model.plan = previous;
        model.dirty = false;
        throw error;
      }
      return true;
    }
    if (form.id === "planning-split-form") {
      const previous = structuredClone(model.plan);
      model.plan = splitTask(model.plan, model.splitting.id, {
        newId: uuid(),
        firstName: value("first-name"),
        secondName: value("second-name"),
        share: value("first-share"),
        firstDays: Number(value("first-days")),
        secondDays: Number(value("second-days")),
      });
      try {
        await save();
        await live?.release("planning");
        model.splitting = null;
        render();
      } catch (error) {
        model.plan = previous;
        model.dirty = false;
        throw error;
      }
      return;
    }
    if (form.id === "planning-settings") {
      const previous = structuredClone(model.plan),
        previousAsOf = model.asOf;
      model.calendarOpen = Boolean(form.closest("details")?.open);
      model.plan.calendar.start_date = value("start_date");
      const exceptions = calendarPicker.value();
      model.plan.calendar_overrides = {
        exceptions,
        nonworking_weekdays: data.has("custom_week")
          ? [0, 1, 2, 3, 4, 5, 6].filter(
              (day) => !data.getAll("workday").includes(String(day)),
            )
          : null,
      };
      applyCalendar();
      model.asOf = value("as_of");
      try {
        await save();
      } catch (error) {
        model.plan = previous;
        model.asOf = previousAsOf;
        model.dirty = false;
        throw error;
      }
      return;
    } else {
      const { _ganttRange, ...task } = readTask(form);
      const previous = structuredClone(model.plan);
      model.plan.presentation ||= {};
      model.plan.presentation[task.id] = {
        ...(positions()[task.id] || {
          x: 35,
          y:
            Math.max(-110, ...Object.values(positions()).map((p) => p.y)) + 145,
        }),
        estimates: task._pert,
      };
      delete task._pert;
      const index = model.plan.tasks.findIndex((old) => old.id === task.id);
      if (index < 0) model.plan.tasks.push(task);
      else model.plan.tasks[index] = task;
      try {
        await save();
        await live?.release("planning");
        model.editing = null;
        render();
      } catch (error) {
        model.plan = previous;
        model.editing = { ...task, _ganttRange };
        model.dirty = false;
        throw error;
      }
      return;
    }
    await save();
  }
  function pointerDown(event) {
    if (ganttView.pointerDown(event)) return;
    if (event.button !== 0) return;
    if (model.erasing) {
      const node = event.target.closest?.("[data-pert-node]");
      if (node) {
        event.preventDefault();
        const id = node.dataset.pertNode;
        model.plan.tasks = model.plan.tasks.filter((t) => t.id !== id);
        for (const task of model.plan.tasks) {
          task.predecessors = task.predecessors.filter((d) => d.task_id !== id);
          if (task.parent_id === id) task.parent_id = null;
        }
        delete model.plan.presentation[id];
        delete model.plan.segments[id];
        model.dirty = true;
        state.pageDirty = true;
        render();
      }
      return;
    }
    const background = event.target.closest?.("[data-pert-viewport]");
    if (background && !event.target.closest?.("[data-pert-node]")) {
      event.preventDefault();
      drag = {
        type: "pan",
        x: event.clientX,
        y: event.clientY,
        start: { ...model.viewport },
      };
      return;
    }
    if (!mayEdit(state, "planning") || state.pageDirty) return;
    const out = event.target.closest?.("[data-pert-out]");
    if (out) {
      const canvas = out.closest("[data-pert-canvas]");
      drag = {
        type: "wire",
        id: out.dataset.pertOut,
        x: event.clientX,
        y: event.clientY,
        canvas,
      };
      return;
    }
    const handle = event.target.closest?.("[data-pert-handle]");
    if (handle) {
      event.preventDefault();
      const id = handle.dataset.pertHandle,
        p = positions()[id];
      drag = {
        type: "node",
        id,
        x: event.clientX,
        y: event.clientY,
        start: p,
        positions: positions(),
        node: handle.closest("[data-pert-node]"),
      };
      return;
    }
  }
  function pointerMove(event) {
    if (ganttView.pointerMove(event)) return;
    if (!drag) return;
    if (drag.type === "pan") {
      model.viewport = {
        ...drag.start,
        x: drag.start.x + event.clientX - drag.x,
        y: drag.start.y + event.clientY - drag.y,
      };
      syncViewport();
      return;
    }
    if (drag.type === "wire") {
      const rect = document
          .querySelector("[data-pert-viewport]")
          .getBoundingClientRect(),
        p = positions()[drag.id],
        path = drag.canvas.querySelector(".pert-wire-preview");
      if (path) {
        path.hidden = false;
        path.removeAttribute("hidden");
        path.setAttribute(
          "d",
          `M${p.x + 230},${p.y + 48} L${worldPoint(model.viewport, rect, event.clientX, event.clientY).x},${worldPoint(model.viewport, rect, event.clientX, event.clientY).y}`,
        );
      }
      return;
    }
    if (drag.type === "node") {
      const x = drag.start.x + (event.clientX - drag.x) / model.viewport.zoom,
        y = drag.start.y + (event.clientY - drag.y) / model.viewport.zoom;
      drag.position = { x, y };
      drag.node.style.left = x + "px";
      drag.node.style.top = y + "px";
      drag.positions[drag.id] = { ...drag.start, x, y };
      const layer = document.querySelector(".pert-edge-layer");
      if (layer) layer.innerHTML = pertEdges(drag.positions);
      return;
    }
  }
  async function pointerUp(event) {
    if (await ganttView.pointerUp(event)) return;
    if (!drag) return;
    if (drag.type === "pan") {
      drag = null;
      return;
    }
    if (drag.type === "wire") {
      const item = drag;
      drag = null;
      const target = event.target.closest?.("[data-pert-in]");
      const preview = document.querySelector(".pert-wire-preview");
      if (preview) preview.setAttribute("hidden", "");
      if (
        target &&
        Math.hypot(event.clientX - item.x, event.clientY - item.y) > 3
      ) {
        await connect(item.id, target.dataset.pertIn);
      }
      return;
    }
    if (drag.type === "node") {
      const item = drag;
      drag = null;
      if (
        !item.position ||
        Math.hypot(event.clientX - item.x, event.clientY - item.y) < 3
      ) {
        render();
        return;
      }
      const previous = structuredClone(model.plan);
      model.plan.presentation ||= {};
      model.plan.presentation[item.id] = { ...item.start, ...item.position };
      try {
        await save();
      } catch (error) {
        model.plan = previous;
        render();
        throw error;
      }
      return;
    }
  }
  function dragStart(event) {
    const source = event.target.closest?.("[data-pert-line]");
    if (!source) return false;
    if (!mayEdit(state, "planning")) {
      event.preventDefault();
      return true;
    }
    event.dataTransfer.setData(
      "application/x-cpobras-pert-line",
      source.dataset.pertLine,
    );
    event.dataTransfer.effectAllowed = "copy";
    return true;
  }
  function dragOver(event) {
    if (!event.dataTransfer?.types.includes("application/x-cpobras-pert-line"))
      return false;
    const canvas = event.target.closest?.("[data-pert-canvas]");
    if (canvas && mayEdit(state, "planning")) {
      event.preventDefault();
      canvas.classList.add("drop-section");
    }
    return true;
  }
  async function drop(event) {
    if (!event.dataTransfer?.types.includes("application/x-cpobras-pert-line"))
      return false;
    event.preventDefault();
    const canvas = event.target.closest?.("[data-pert-canvas]");
    if (canvas && mayEdit(state, "planning")) {
      canvas.classList.remove("drop-section");
      const rect = document
          .querySelector("[data-pert-viewport]")
          .getBoundingClientRect(),
        point = worldPoint(model.viewport, rect, event.clientX, event.clientY);
      await addLine(
        event.dataTransfer.getData("application/x-cpobras-pert-line"),
        point.x,
        point.y,
      );
    }
    return true;
  }
  function syncViewport() {
    const view = document.querySelector("[data-pert-viewport]"),
      world = document.querySelector("[data-pert-canvas]");
    if (!view || !world) return;
    const v = model.viewport;
    world.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.zoom})`;
    view.style.backgroundPosition = `${v.x}px ${v.y}px`;
    view.style.backgroundSize = `${18 * v.zoom}px ${18 * v.zoom}px`;
    const label = document.querySelector("[data-pert-zoom]");
    if (label) label.textContent = Math.round(v.zoom * 100) + " %";
  }
  const afterRender = () => {
    syncViewport();
    ganttView.afterRender();
  };
  const cancelPointer = () => {
    ganttView.cancel();
    if (drag) {
      drag = null;
      render();
    }
  };
  const dragEnd = () =>
    document
      .querySelectorAll("[data-pert-canvas].drop-section")
      .forEach((c) => c.classList.remove("drop-section"));
  return {
    markup,
    applyAiTasks,
    async doubleClick(event) {
      const id=ganttView.editTarget(event);
      if(id===null)return false;
      if(id===false)return true;
      if(state.pageDirty&&!window.confirm(uiText("¿Descartar los cambios del formulario antes de editar la tarea?")))return true;
      state.pageDirty=false;
      await act({dataset:{action:"plan-edit",id}});
      return true;
    },
    act,
    change,
    submit,
    afterRender,
    wheel: (event) => {
      const host = event.target.closest?.("[data-pert-viewport]");
      if (!host) return ganttView.wheel(event);
      event.preventDefault();
      const rect = host.getBoundingClientRect();
      const anchor = worldPoint(
        model.viewport,
        rect,
        event.clientX,
        event.clientY,
      );
      const zoom = Math.max(
        0.15,
        Math.min(2.5, model.viewport.zoom * Math.exp(-event.deltaY * 0.002)),
      );
      model.viewport = {
        zoom,
        x: event.clientX - rect.left - anchor.x * zoom,
        y: event.clientY - rect.top - anchor.y * zoom,
      };
      syncViewport();
      return true;
    },
    pointerDown,
    cancelPointer,
    pointerMove,
    pointerUp,
    dragStart,
    dragOver,
    drop,
    dragEnd,
    model,
    refreshOverview: async () => {},
  };
}
