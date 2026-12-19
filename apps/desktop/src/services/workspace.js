import { uiText } from "./interface-language.js";
import {dateToday} from "../components/helpers.js";
import {certificateReminderLead} from "../components/reminders.js";
import {budgetResourceTotals,loadBudgetAnalyses} from "./budget-resources.js";
import { budgetSectionSummary, linesInBudgetSection } from "./budget-section-summary.js";
import { mayRead } from "./remote-workspace.js";
import { sumDecimals } from "../decimal.js";

export function projectsWithProfileNames(projects, profiles) {
  const names = new Map(profiles.map(profile => [profile.project_id, profile.name?.trim()]));
  return projects.map(project => {
    const name = names.get(project.id);
    return name && name !== project.name ? { ...project, name } : project;
  });
}

export function createWorkspaceService({ invoke,globalInvoke=invoke, live, state, currentLine, render, window = globalThis.window }) {
  const lastWorkedBudgets = new Map();
  let panelRequest = 0;

  function budgetHistoryKey() {
    const scope = state.database?.scope;
    const remote = state.remoteProject;
    const database = scope ? `${scope}:` : "";
    const share = remote ? `external:${remote.id}:` : "";
    return `cpobras:last-budget:${database}${share}${state.projectId}`;
  }

  function lastWorkedEstimate() {
    const key = budgetHistoryKey();
    let id = lastWorkedBudgets.get(key);
    if (!id) {
      try { id = window?.localStorage?.getItem(key); } catch {}
    }
    return state.estimates.find(estimate => estimate.id === id);
  }

  async function loadLocalProjects() {
    // Older local databases can have a different name in the saved profile.
    const [projects, profiles] = await Promise.all([
      globalInvoke("list_projects"),
      globalInvoke("list_management_records", { kind: "project_profile", projectId: null }).catch(() => []),
    ]);
    return projectsWithProfileNames(projects, profiles);
  }

  async function loadCollections() {
    if(state.remoteProject){
      const remote=state.remoteProject,d=remote.data;
      state.projects=[{...d.project,organization_id:d.organization.id,organization_name:d.organization.name,organization_locked:true,read_only:true}];
      state.clients=d.client?[d.client]:[];state.personClients=state.clients;state.personSuppliers=d.suppliers||[];
      state.organizations=[{...d.organization,ownership:'external',owner_peer_id:remote.owner,is_default:false}];
      state.resources=await invoke('list_resources');state.analyses=await invoke('list_analyses');
      state.units=(d.records||[]).filter(r=>r.kind==='unit');state.trades=(d.records||[]).filter(r=>r.kind==='trade');return;
    }
    const reminderScope=state.database?.scope||"local",reminderToday=dateToday();
    if(state.remindersScope!==reminderScope){state.remindersData=null;state.remindersScope=reminderScope;}
    [
      state.clients,
      state.projects,
      state.resources,
      state.analyses,
      state.units,
      state.trades,
      state.organizations,
      state.personClients,
      state.personSuppliers,
      state.externalProjects,
      state.remindersData,
    ] = await Promise.all([
      globalInvoke("list_clients"),
      loadLocalProjects(),
      globalInvoke("list_resources"),
      globalInvoke("list_analyses"),
      globalInvoke("list_management_records", { kind: "unit", projectId: null }),
      globalInvoke("list_management_records", { kind: "trade", projectId: null }),
      globalInvoke("list_organizations"),
      globalInvoke("list_persons", { role: "client" }),
      globalInvoke("list_persons", { role: "supplier" }),
      globalInvoke("p2p_projects").catch(error=>{state.externalProjectError=String(error);return [];}),
      globalInvoke("list_reminders",{today:reminderToday,page:state.remindersData?.page||0,leadDays:certificateReminderLead(window,reminderScope)}).then(result=>{if(!result?.items)throw new Error(uiText("Respuesta inválida"));state.remindersError="";state.remindersToday=reminderToday;return result;}).catch(error=>{state.remindersError=String(error);return state.remindersData||{items:[],page:0,total:0,page_size:20};}),
    ]);
  }
  async function loadEstimates() {
    state.estimates = state.projectId
      ? await invoke("list_project_estimates", { projectId: state.projectId })
      : [];
  }
  async function loadEstimate() {
    if (!state.estimateId) {
      state.lines = [];
      state.sections = [];
      state.assignments = {};
      state.rates = null;
      state.totals = null;
      state.detail = null;
      state.takeoffs = [];
      state.sectionSummary = null;
      render();
      return;
    }
    const id = state.estimateId;
    const historyKey = budgetHistoryKey();
    const [lines, sections, assignments, rates, totals, measured, pricing] = await Promise.all([
      invoke("list_estimate_lines", { estimateId: id }),
      invoke("list_budget_sections", { estimateId: id }),
      invoke("list_line_sections", { estimateId: id }),
      invoke("get_estimate_pricing", { estimateId: id }),
      invoke("priced_estimate_total", { estimateId: id }).catch((error) => ({
        pricing_error: String(error),
        total: null,
      })),
      invoke("list_measured_lines",{estimateId:id}),
      invoke("get_price_definition",{estimateId:id}).then(value=>value||{}).catch(error=>({calculation_error:String(error)})),
    ]);
    if (state.estimateId !== id) return;
    state.lines = lines;
    state.estimateRequiredResourceIds = [];
    state.estimateResourceTotals = [];
    state.measuredLineIds=measured;
    state.sections = sections;
    state.assignments = Object.fromEntries(
      assignments.map((item) => [item.line_id, item.section_id]),
    );
    if (totals.pricing_error)
      totals.direct = sumDecimals(lines.map((l) => l.total));
    state.rates = rates;
    state.priceDefinition = pricing.definition || null;
    state.totals = pricing.calculation
      ? {...pricing.calculation.breakdown,rows:pricing.calculation.rows}
      : {...totals,...(pricing.calculation_error && !state.remoteProject ? {pricing_error:pricing.calculation_error} : {})};
    const selectedSection = sections.some(section => section.id === state.selectedSectionId);
    if (!selectedSection) state.selectedSectionId = null;
    if ((!selectedSection || state.selectedLineId) && !lines.some(line => line.id === state.selectedLineId))
      state.selectedLineId = state.lines[0]?.id || null;
    await loadPanel();
    if (state.estimateId === id && budgetHistoryKey() === historyKey) {
      lastWorkedBudgets.set(historyKey, id);
      try { window?.localStorage?.setItem(historyKey, id); } catch {}
    }
    render();
  }
  async function loadPanel() {
    const request = ++panelRequest;
    const line = currentLine(), sectionId = state.selectedSectionId;
    if (state.panel === "section" && (line || !sectionId))
      state.panel = mayRead(state, "resources") ? "acu" : "takeoffs";
    const { panel, estimateId } = state;
    const current = () =>
      panelRequest === request &&
      state.selectedLineId === (line?.id || null) &&
      state.selectedSectionId === sectionId &&
      state.panel === panel &&
      state.estimateId === estimateId;
    state.detail = null;
    state.takeoffs = [];
    state.sectionSummary = null;
    if (panel === "section" && estimateId) {
      const lines = linesInBudgetSection(sectionId, state.sections, state.lines, state.assignments);
      const total = sumDecimals(lines.map(line => line.total));
      if (!mayRead(state, "resources")) {
        state.sectionSummary = { sectionId, status: "restricted", total };
        return;
      }
      state.sectionSummary = { sectionId, status: "loading", total };
      try {
        const [analyses, prices] = await Promise.all([
          loadBudgetAnalyses(invoke, lines),
          lines.some(line => line.analysis_id) ? invoke("get_estimate_resource_prices", { estimateId }) : {},
        ]);
        if (current()) state.sectionSummary = {
          sectionId,
          status: lines.length ? "ready" : "empty",
          ...budgetSectionSummary(lines, analyses, state.resources, prices),
        };
      } catch {
        if (current()) state.sectionSummary = { sectionId, status: "error", total };
      }
      return;
    }
    if (["acu", "resources"].includes(panel) && estimateId) {
      const prices = await invoke("get_estimate_resource_prices", {
        estimateId,
      });
      if (current()) state.estimateResourcePrices = prices;
    }
    if (panel === "resources" && estimateId) {
      const [analyses,pricing] = await Promise.all([loadBudgetAnalyses(invoke,state.lines),invoke("get_price_definition",{estimateId})]);
      if (current()) {
        state.estimateResourceTotals = budgetResourceTotals(state.lines,analyses,state.resources,state.estimateResourcePrices,pricing.definition);
        state.estimateRequiredResourceIds = state.estimateResourceTotals.map(r=>r.resource_id);
      }
    }
    if (["acu", "resources"].includes(panel) && line?.analysis_id) {
      try {
        const detail = await invoke("get_analysis_details", {
          analysisId: line.analysis_id,
        });
        if (current()) state.detail = detail;
      } catch {
        if (current()) state.detail = null;
      }
    }
    if (state.panel === "takeoffs" && line) {
      const rows = await invoke("list_takeoffs", {
        estimateId,
        lineId: line.id,
      });
      if (current()) state.takeoffs = rows;
    }
  }
  function clearBudget() {
    Object.assign(state, {
      estimateId: null,
      lines: [],
      sections: [],
      assignments: {},
      rates: null,
      totals: null,
      detail: null,
      takeoffs: [],
      sectionSummary: null,
      selectedLineId: null,
      selectedSectionId: null,
      pricePreview: null,
      priceDefinition: null,
      estimateResourcePrices: {},
      comparison: null,
      costComparison: null,
    });
  }
  async function openProject(id) {
    if (!state.projects.some((p) => p.id === id))
      throw new Error(uiText("Obra inexistente"));
    clearBudget();
    state.estimates = [];
    state.selectedSectionId = null;
    state.projectId = id;
    await live?.enter(id);
    state.view = "management";
    state.panel = state.remoteProject?.data.permissions?.resources===false?"takeoffs":"acu";
    state.selectedLineId = null;
    await loadEstimates();
    state.search = "";
    await loadEstimate();
  }
  async function openEstimate(id, selectedLineId = null) {
    if (id && !state.estimates.some((e) => e.id === id))
      throw new Error(uiText("El presupuesto no pertenece a la obra abierta"));
    clearBudget();
    state.selectedSectionId = null;
    state.estimateId = id || null;
    state.view = "workspace";
    state.selectedLineId = selectedLineId;
    state.panel = "acu";
    await loadEstimate();
  }
  async function reloadCatalog() {
    [state.resources, state.analyses] = await Promise.all([
      invoke("list_resources"),
      invoke("list_analyses"),
    ]);
  }
  async function refreshResource() {
    state.history = state.selectedResourceId
      ? await invoke("list_price_history", {
          resourceId: state.selectedResourceId,
        })
      : [];
  }
  async function refreshAnalysis() {
    state.detail = state.selectedAnalysisId
      ? await invoke("get_analysis_details", {
          analysisId: state.selectedAnalysisId,
        })
      : null;
  }
  return {
    loadCollections,
    loadEstimates,
    loadEstimate,
    loadPanel,
    clearBudget,
    lastWorkedEstimate,
    openProject,
    openEstimate,
    reloadCatalog,
    refreshResource,
    refreshAnalysis,
  };
}
