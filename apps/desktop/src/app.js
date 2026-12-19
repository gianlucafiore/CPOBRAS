import { uiText, uiHtml } from "./services/interface-language.js";
import {createHomeCash} from "./components/home-cash.js";
import {createAcuInsertPicker} from "./components/acu-insert-picker.js";
import {createAiFormActions} from "./components/ai-form-actions.js";
import {createAiContextHelp} from "./components/ai-context-help.js";
import {optionsMarkup} from "./components/app-options.js";
import {createReminders} from "./components/reminders.js";
import {createClearSearch} from "./components/clear-search.js";
import { createAiAssistant } from "./components/ai-assistant.js";
import { createAiResourceImport } from "./components/ai-resource-import.js";
import { createEntityActions } from "./components/entity-actions.js";
import { createResourceImport } from "./components/resource-import.js";
import { createAdjustmentAgreement } from "./components/adjustment-agreement.js";
import { createSystemSettings } from "./components/system-settings.js";
import {createRemoteInvoke,protectRemoteControls,remoteActionAllowed} from "./services/remote-workspace.js";
import {createCollaboration, editorResource} from "./services/collaboration.js";
import { createSharing } from "./components/sharing.js";
import { createPersons } from "./components/persons.js";
import { createOrganizations } from "./components/organizations.js";
import { createPrintProfile } from "./components/print-profile.js";
import {createBudgetPresentation} from "./services/budget-presentation.js";
import {memoryEditorAction,memoryEditorInput,memoryEditorKeydown} from "./components/memory-editor.js";
import { createBudgetPrinting } from "./components/budget-printing.js";
import { createBudgetLineExports } from "./components/budget-line-export.js";
import {syncDailyOutputUnit} from "./components/resource-productivity.js";
import { createPriceDetermination } from "./components/price-determination.js";
import { createBudgetPatterns } from "./components/budget-patterns.js";
import { createUnitPicker } from "./components/unit-picker.js";
import { createOperationsWorkspace } from "./components/operations.js";
import { createResourcePicker } from "./components/resource-picker.js";
import { createBudgetInteractions } from "./controllers/budget-interactions.js";
import { createBudgetTools } from "./components/budget-tools.js";
import { createCostingWorkspace } from "./components/costing.js";
import { createPlanningWorkspace } from "./components/planning.js";
import { createManagementWorkspace } from "./components/management.js";
import { createState, createSelectors } from "./state/workspace.js";
import { createWorkspaceService } from "./services/workspace.js";
import { createViews } from "./components/views.js";
import { createModalRenderer } from "./components/modal.js";
import { createActions } from "./controllers/actions.js";
import { e } from "./components/helpers.js";
import { exportResources } from "./services/workspace-exports.js";
import { createAppearance } from "./services/appearance.js";
import { createInterfaceLanguage, dialogLocalization, localizedError } from "./services/interface-language.js";

export function createWorkspaceApp({
  invoke,
  document = globalThis.document,
  window = globalThis.window,
  FormData = globalThis.FormData,
  databaseSwitching = false,
  aiEnabled = true,
  aiActionsEnabled = false,
  aiHelpEnabled = false,
}) {
  const root = document.querySelector("#app");
  createClearSearch({document,window});
  const state = createState();
  state.aiEnabled = aiEnabled;
  state.aiActionsEnabled = aiActionsEnabled;
  const appearance = createAppearance(document, window);
  const language = createInterfaceLanguage(document, window);
  state.language = language.current;
  const originalInvoke = invoke;
  let pendingCommands = 0;
  let switchingDatabase = false;
  const nativeInvoke = async (command, args) => {
    if (switchingDatabase) throw new Error(uiText("Se está cambiando la base de datos"));
    pendingCommands++;
    try {
      return await originalInvoke(command, dialogLocalization(state.language, command, args));
    } catch (error) {
      throw localizedError(error, state.language);
    } finally {
      pendingCommands--;
    }
  };
  const live = createCollaboration({
    state, nativeInvoke, window, document, render, root,
    refresh: refreshLiveProject,
    canRefresh: canRefreshLive,
  });
  invoke=createRemoteInvoke(nativeInvoke,state,live);
  const selectors = createSelectors(state);
  const service = createWorkspaceService({
    invoke,
    state,
    currentLine: selectors.currentLine,
    globalInvoke:nativeInvoke, live,
    render,
    window,
  });
  const context = {
    invoke, live,
    state,
    ...selectors,
    ...service,
    render,
    renderSelection,
    openModal,
    closeModal,
    openExternalProject,
    refreshExternalSession,
    document,
    window,
    FormData,
  };
  let resourceLibraryOrigin = null, resourceLibraryBrief = "";
  const aiAssistant = aiEnabled ? createAiAssistant({...context,invoke:nativeInvoke,openResourceLibrary}) : null;
  const aiResourceImport = aiEnabled ? createAiResourceImport({...context,invoke:nativeInvoke,onSaved:async()=>{render();},onConfigure:()=>aiAssistant.configure(),isChatBusy:()=>aiAssistant.isBusy()}) : null;
  const unitPicker = createUnitPicker(context);
  const resourcePicker = createResourcePicker(context);
  const resourceImport = createResourceImport(context);
  const entityActions = createEntityActions({...context,onArchived:async kind=>{
    if (kind === "project" && !state.projectId) live.leave();
    if (kind === "nested_analysis") await costing.refresh();
  }});
  const acuInsertPicker = createAcuInsertPicker({state, invoke, render, document});
  const modalMarkup = createModalRenderer({...context, acuPickerMarkup:acuInsertPicker.markup});
  const operations = createOperationsWorkspace(context);
  const management = createManagementWorkspace(context);
  const planning = createPlanningWorkspace(context);
  const systemSettings = createSystemSettings(context);
  const agreement = createAdjustmentAgreement({...context,onSaved:async()=>{if(state.view==="planning")await planning.refreshOverview();}});
  const costing = createCostingWorkspace(context);
  const patterns = createBudgetPatterns(context);
  const pricing = createPriceDetermination(context);
  const presentation = createBudgetPresentation(context);
  const aiForms = createAiFormActions({
    ...context, invoke:nativeInvoke, planning, presentation,
    onStatus:status=>aiHelp?.setStatus(status),
  });
  const aiHelp = aiHelpEnabled ? createAiContextHelp({
    invoke:nativeInvoke, state, document, window,
    configure:()=>aiForms.act({dataset:{action:"form-ai-open",kind:"settings"}}),
  }) : null;
  const budgetTools = createBudgetTools({...context,presentation});
  const printProfile = createPrintProfile(context);
  const people = createPersons(context);
  const sharing = createSharing(context);
  const organizations = createOrganizations({
    ...context,
    profile: printProfile,
    management,
  });
  const printing = createBudgetPrinting({...context,presentation});
  const budgetLineExports = createBudgetLineExports(context);
  const homeCash = createHomeCash({...context,invoke:nativeInvoke});
  const reminders = createReminders({...context,invoke:nativeInvoke});
  const { workspace, listViews, chrome, detailTabs, detailContent } = createViews({
    ...context,
    modalMarkup,
    costingMarkup: costing.markup,
    remindersMarkup: reminders.markup,
    homeCashMarkup: homeCash.markup,
    directCostsMarkup: pricing.directPane,
    memoryMarkup: presentation.markup,
  });
  const { act: runAction, handleSubmit } = createActions({ ...context, refreshProjectProfile: management.refreshProjectProfile });
  // Keyboard shortcuts, double clicks and the context menu all use this path.
  async function act(button) {
    const action = button.dataset.action;
    const resource = editorResource(state, action);
    if (!resource) return runAction(button);
    if (state.busy || state.modal || !remoteActionAllowed(state, button)) return;
    const home = action === "edit-project" && !state.projectId;
    try {
      state.busy = true;
      if (home) await live.enter(button.dataset.id);
      await live.acquire(resource);
      await runAction(button, { openingDialog: true });
      if (state.modal) state.modal.resource = resource;
    } finally {
      state.busy = false;
      if (!state.modal) releaseDialog(resource);
    }
  }
  function releaseDialog(resource) {
    if (!resource) return;
    void live.release(resource);
    if (!state.projectId) live.leave();
  }
  const interactions = createBudgetInteractions({ ...context, act });
  const { loadCollections, openEstimate } = service;
  function renderSelection() {
    const detail = document.querySelector(".detail-content");
    if (!detail) {
      render();
      return;
    }
    document
      .querySelectorAll(".line-row")
      .forEach((row) =>
        row.classList.toggle(
          "selected",
          row.dataset.id === state.selectedLineId,
        ),
      );
    document
      .querySelectorAll(".section-row[data-id]")
      .forEach((row) =>
        row.classList.toggle(
          "selected",
          row.dataset.id === state.selectedSectionId,
        ),
      );
    const tabs = document.querySelector(".detail-tab-groups");
    if (tabs) tabs.innerHTML = detailTabs();
    detail.innerHTML = detailContent();
    protectRemoteControls(detail.parentElement, state);
    if (state.remoteProject) {
      const remove = root.querySelector('[data-action="delete-line"]');
      if (remove) remove.disabled = !remoteActionAllowed(state, remove);
    }
  }
  const history = [];
  let historyIndex = -1, restoringHistory = false;
  const historyActions = {
    management: "open-management", planning: "open-planning", operations: "open-operations",
    "price-determination": "open-price-determination", "budget-printing": "open-budget-printing",
    "budget-tools": "open-budget-tools", organizations: "open-organizations",
    "system-settings": "open-system-settings", sharing: "open-sharing", costing: "open-costing",
    portfolio: "open-portfolio",
  };
  async function restoreHistory(step) {
    const target = history[historyIndex + step];
    if (!target || !(await protectContext())) return;
    restoringHistory = true;
    state.navigating = true;
    try {
      if (target.remote && state.remoteProject?.id !== target.remote) {
        await openExternalProject(target.remote);
      } else if (!target.remote && state.remoteProject) {
        live.leave();
        state.projectId = null;
        state.remoteProject = null;
        await service.loadCollections();
      }
      if (target.projectId && state.projectId !== target.projectId) await service.openProject(target.projectId);
      if (!target.projectId) {
        live.leave();
        service.clearBudget();
        state.projectId = null;
        state.estimates = [];
      } else if (target.estimateId) {
        await service.openEstimate(target.estimateId, target.lineId);
      } else {
        service.clearBudget();
      }
      state.organizationId = target.organizationId;
      state.search = "";
      state.view = "";
      const action = historyActions[target.view];
      if (action === "open-operations") await operations.act({dataset:{action}});
      else if (action === "open-planning") await planning.act({dataset:{action}});
      else if (action === "open-management") await management.act({dataset:{action}});
      else if (action === "open-price-determination") await pricing.act({dataset:{action}});
      else if (action === "open-budget-printing") await printing.act({dataset:{action}});
      else if (action === "open-budget-tools") await budgetTools.act({dataset:{action}});
      else if (action === "open-organizations") await organizations.act({dataset:{action}});
      else if (action === "open-system-settings") await systemSettings.act({dataset:{action}});
      else if (action === "open-sharing") await sharing.act({dataset:{action}});
      else if (action === "open-costing") await costing.act({dataset:{action}});
      else if (action === "open-portfolio") await operations.act({dataset:{action}});
      else state.view = target.view;
      if (target.view === "projects") await service.loadCollections();
      historyIndex += step;
    } finally {
      state.navigating = false;
      restoringHistory = false;
      render();
    }
  }
  let renderedContext='';
  function render() {
    aiForms.beforeRender();
    aiHelp?.syncView();
    if (state.navigating) {
      root.innerHTML = chrome(
        ("<main class=\"feature-page\" role=\"status\">" + uiHtml("Cargando los datos de la sección seleccionada…") + "</main>"),
      );
      aiAssistant?.syncContext();
      return;
    }
    const contextKey=[state.view,state.projectId,state.estimateId].join(':');
    if (!restoringHistory && history[historyIndex]?.key !== contextKey) {
      history.splice(historyIndex + 1);
      history.push({
        key:contextKey, view:state.view, projectId:state.projectId, estimateId:state.estimateId,
        organizationId:state.organizationId, lineId:state.selectedLineId, remote:state.remoteProject?.id,
      });
      if (history.length > 60) history.shift();
      historyIndex = history.length - 1;
    } else if (history[historyIndex]) {
      history[historyIndex].lineId = state.selectedLineId;
    }
    state.canGoBack = historyIndex > 0;
    state.canGoForward = historyIndex + 1 < history.length;
    const scrollSelectors=['.feature-page','.table-scroll','.gantt-scroll','.pert-source-list','.app'];
    const offsets=renderedContext===contextKey?scrollSelectors.flatMap(selector=>Array.from(root.querySelectorAll(selector)).map((el,index)=>({selector,index,top:el.scrollTop,left:el.scrollLeft}))):[];
    const top = document.querySelector(".table-scroll");
    const position = top?.scrollTop || 0;
    root.innerHTML = ["clients", "suppliers"].includes(state.view)
      ? chrome(people.markup())
      : state.view === "app-options" ? chrome(optionsMarkup(state, appearance.preference))
      : state.view === "system-settings" ? chrome(systemSettings.markup() + costing.markup("system-settings"))
      : state.view === "sharing" ? chrome(sharing.markup())
      : state.view === "organizations"
        ? chrome(organizations.markup())
        : state.view === "budget-printing"
          ? chrome(printing.markup())
          : state.view === "price-determination"
            ? chrome(pricing.markup())
            : ["operations", "portfolio"].includes(state.view)
              ? chrome(operations.markup())
              : state.view === "budget-tools"
                ? chrome(budgetTools.markup())
                : state.view === "costing"
                  ? chrome(costing.markup())
                  : state.view === "planning"
                    ? chrome(planning.markup())
                    : state.view === "management"
                      ? chrome(management.markup())
                      : state.view === "workspace"
                        ? workspace()
                        : listViews();
    if (state.view === "resources" && resourceLibraryOrigin) root.querySelector('.list-top')?.insertAdjacentHTML('afterend',`<aside class="acu-library-return"><p>${uiHtml("Tu preparación de ACU sigue disponible. Cargá los insumos faltantes y volvé para elegirlos y revisar sus consumos.")}</p><div class="heading-actions"><button class="btn tiny" data-action="ai-resource-open">${uiHtml("Preparar faltantes con IA")}</button><button class="btn tiny primary" data-action="acu-library-return">${uiHtml("Volver al ACU")}</button></div></aside>`);
    if (state.view === "projects" && homeCash.model.draft) root.innerHTML += homeCash.editor();
    homeCash.afterRender();
    if (state.aiActionsEnabled) {
      root.insertAdjacentHTML("beforeend", aiForms.markup());
      aiForms.afterRender();
    }
    if (resourceImport.model.open) root.innerHTML += resourceImport.markup();
    if (agreement.model.open) root.innerHTML += agreement.markup();
    if (patterns.model.active) {
      root.innerHTML += patterns.markup();
      patterns.afterRender();
    }
    if (state.view === "workspace" && state.panel === "direct-costs" && pricing.model.modal) root.innerHTML += pricing.modalMarkup();
    if (state.view === "price-determination" || (state.view === "workspace" && state.panel === "direct-costs")) pricing.afterRender();
    if(state.view==='planning')planning.afterRender();
    if(state.view==='management')management.afterRender();
    for(const item of offsets){const el=root.querySelectorAll(item.selector)[item.index];if(el){el.scrollTop=item.top;el.scrollLeft=item.left;}}
    renderedContext=contextKey;
    protectRemoteControls(root,state);
    live.paint();
    const restored = document.querySelector(".table-scroll");
    if (restored) restored.scrollTop = position;
    if (state.search) filterRows(state.search);
    aiAssistant?.syncContext();
    aiResourceImport?.syncScope();
    if (state.modal)
      document.querySelector(".dialog-shell input:not([type=hidden])")?.focus();
  }
  function filterRows(text) {
    const term = text.toLowerCase().trim();
    document.querySelectorAll("[data-searchable]").forEach((row) => {
      row.classList.toggle(
        "search-hidden",
        Boolean(term) && !row.dataset.searchable.includes(term),
      );
    });
  }
  function openModal(kind, record = null, onSaved = null) {
    state.contextMenu = null;
    state.modalDirty = Boolean(kind === "analysis" && record?.aiWarnings);
    state.modal = { kind, record, onSaved };
    state.acuComponents =
      ["analysis", "line-resources"].includes(kind) && record?.components
        ? record.components.map((row) => ({
            resourceId: row.resource_id,
            quantity: row.quantity,
            unitPrice: row.price_pending ? "" : row.unit_price,
            pricePending: row.price_pending,
            dailyOutput: row.daily_output,
          }))
        : [];
    state.comparison = null;
    state.costComparison = null;
    render();
    if (kind === "from-acu") void acuInsertPicker.select(state.analyses[0]?.id);
  }
  function closeModal() {
    if (state.busy) return false;
    if (
      state.modalDirty &&
      !window.confirm(uiText("Tenés cambios sin guardar. ¿Descartarlos y cerrar?"))
    )
      return false;
    releaseDialog(state.modal?.resource);
    state.modal = null;
    state.modalDirty = false;
    render();
    return true;
  }
  const routeViews = {
    "go-home": "projects",
    backups: "backups",
    navigate: null,
    "open-project": "management",
    "open-project-dashboard": "management",
    "manage-dashboard-budget": "workspace",
    "open-workspace": "workspace",
    "open-operations": "operations",
    "open-portfolio": "portfolio",
    "open-planning": "planning",
    "open-management": "management",
    "open-costing": "costing",
    "open-price-determination": "price-determination",
    "open-budget-tools": "budget-tools",
    "open-organizations": "organizations",
    "open-sharing": "sharing",
    "open-system-settings": "system-settings",
    "open-general-calendar": "system-settings",
    "open-external-project": "workspace",
    "open-budget-printing": "budget-printing",
  };
  async function protectContext() {
    if (state.busy || state.navigating) return false;
    if (!(await management.flushProfile())) return false;
    try{await presentation.flush();}catch(error){state.message=String(localizedError(error, state.language));render();return false;}
    if (state.modal && !closeModal()) return false;
    if ((state.view === "price-determination" || (state.view === "workspace" && state.panel === "direct-costs")) && !(await pricing.leave())) return false;
    if (state.view === "operations" && !(await operations.protect())) return false;
    const pending =
      state.pageDirty || (state.view === "planning" && planning.model.dirty);
    if (
      pending &&
      !window.confirm(
        uiText("Tenés cambios sin guardar en esta sección. ¿Descartarlos y continuar?"),
      )
    )
      return false;
    if (state.view === "planning") await live.release("planning");
    if (state.view === "management") await live.release("project_data");
    state.pageDirty = false;
    return true;
  }
  async function switchDatabase({create, importCopy, recentPath}) {
    if (!databaseSwitching || switchingDatabase || state.projectId || state.view !== "app-options") return;
    if (pendingCommands || aiAssistant?.isBusy() || resourceImport.model.busy ||
        aiResourceImport?.isBusy() || operations.isSaving()) {
      state.databaseError="Esperá a que termine la operación en curso antes de cambiar de base.";
      render();
      return;
    }
    const unsaved = state.modalDirty || state.pageDirty || planning.model.dirty ||
      pricing.model.dirty || pricing.model.modal?.dirty || operations.hasUnsaved() ||
      people.model.modal?.dirty || agreement.model.dirty || resourceImport.model.rows.length ||
      patterns.model.active || aiAssistant?.hasDraft() || aiResourceImport?.hasDraft() ||
      Array.from(document.querySelectorAll("form input, form textarea, form select")).some(field => {
        if (field.disabled || field.type === "hidden") return false;
        if (field.type === "checkbox" || field.type === "radio") {
          return field.checked !== field.defaultChecked;
        }
        if (field.options) {
          const options = Array.from(field.options);
          const defaults = options.filter(option => option.defaultSelected);
          if (field.multiple) return options.some(option => option.selected !== option.defaultSelected);
          return field.value !== (defaults.at(-1) ?? options[0])?.value;
        }
        return field.value !== field.defaultValue;
      });
    if (unsaved && !window.confirm(
      uiText("Tenés cambios sin guardar. Si cambiás de base, se perderán. ¿Continuar?"),
    )) return;

    const menu = document.querySelector(".database-menu");
    if (menu) menu.open = false;
    switchingDatabase = true;
    document.body.inert = true;
    try {
      state.databaseError="";
      const result=await originalInvoke("switch_database", dialogLocalization(state.language, "switch_database", {create, ...(importCopy ? {importCopy} : {}), ...(recentPath ? {recentPath} : {})}));
      if(result==="unchanged")state.message=uiText("La base seleccionada ya está activa.");
      if(result==="cancelled")state.message=uiText("No se seleccionó un archivo. La base activa se conserva.");
    } catch (error) {
      state.databaseError=(create ? "No se pudo crear la base de datos. " : importCopy ? "No se pudo importar la base de datos. " : "No se pudo abrir la base de datos. ") + String(localizedError(error, state.language));
    } finally {
      document.body.inert = false;
      switchingDatabase = false;
      render();
    }
  }
  async function openResourceLibrary({brief=""}={}) {
    if(state.remoteProject)throw new Error(uiText("Abrí una obra propia para preparar insumos"));
    if(!(await protectContext()))return false;
    if(state.projectId){
      resourceLibraryOrigin={projectId:state.projectId,estimateId:state.estimateId,lineId:state.selectedLineId};
      await route({dataset:{action:'go-home'}});
    }
    resourceLibraryBrief=String(brief).slice(0,6000);
    state.view='resources';state.search='';await service.reloadCatalog();render();return true;
  }
  async function returnToAcu() {
    const origin=resourceLibraryOrigin;if(!origin||!(await protectContext()))return;
    state.navigating=true;root.inert=true;render();
    try{
      await service.openProject(origin.projectId);
      if(origin.estimateId)await service.openEstimate(origin.estimateId,origin.lineId);
      else await management.act({dataset:{action:'open-management'}});
      resourceLibraryOrigin=null;resourceLibraryBrief='';
    }finally{state.navigating=false;root.inert=false;render();}
    await aiAssistant?.resumeAcuFromLibrary();
  }
  async function route(button) {
    const action = button.dataset.action;
    if (!(action in routeViews)) return false;
    const openingProject = ["open-project", "open-project-dashboard"].includes(action);
    const destination =
      action === "navigate" ? button.dataset.view : routeViews[action];
    if (
      action !== "go-home" &&
      !openingProject &&
      destination === state.view
    )
      return true;
    if (
      state.projectId &&
      [
        "navigate",
        "open-costing",
        "open-project",
        "open-project-dashboard",
        "open-portfolio",
        "open-organizations",
        "open-sharing",
        "open-system-settings",
      ].includes(action)
    )
      throw new Error(
        uiText("Volvé a Inicio para administrar datos base o abrir otra obra"),
      );
    if (
      !state.projectId &&
      [
        "open-workspace",
        "open-operations",
        "open-planning",
        "open-price-determination",
        "open-budget-tools",
        "open-budget-printing",
      ].includes(action)
    )
      throw new Error(uiText("Abrí una obra desde Inicio"));
    if (!(await protectContext())) return true;
    state.message = "";
    if (destination !== "organizations") state.organizationId = null;
    state.navigating = true;
    root.inert = true;
    render();
    try {
      if (action === "go-home" || action === "open-general-calendar") {
        live.leave();
        if(state.remoteProject){state.remoteProject=null;state.projects=[];state.clients=[];state.resources=[];state.analyses=[];state.organizations=[];}

        Object.assign(state, {
          projectId: null,
          estimateId: null,
          estimates: [],
          lines: [],
          sections: [],
          assignments: {},
          selectedLineId: null,
          selectedSectionId: null,
          totals: null,
          rates: null,
          detail: null,
          takeoffs: [],
          pricePreview: null,
          view: "projects",
          search: "",
          contextMenu: null,
        });
        await service.loadCollections();
        if (action === "open-general-calendar") await systemSettings.act({dataset:{action:"open-system-settings"}});
        render();
      } else if (action === "open-workspace") {
        state.view = "workspace";
        await service.loadEstimate();
      } else if (["open-operations", "open-portfolio"].includes(action))
        await operations.act(button);
      else if (action === "open-planning") await planning.act(button);
      else if (action === "open-management") {
        service.clearBudget();
        await management.act(button);
      } else if (openingProject) {
        await service.openProject(button.dataset.id);
        const estimate = action === "open-project"
          ? service.lastWorkedEstimate() ?? state.estimates[0]
          : null;
        if (estimate) await service.openEstimate(estimate.id);
        else await management.act({dataset:{action:"open-management"}});
      } else if (action === "manage-dashboard-budget") {
        await service.openEstimate(button.dataset.id);
        state.view = "workspace";
      }
      else if (action === "open-costing") {
        costing.model.editing = null;
        await costing.act(button);
      } else if (action === "open-price-determination")
        await pricing.act(button);
      else if (action === "open-external-project") await openExternalProject(button.dataset.id);
      else if (action === "open-sharing") await sharing.act(button);
      else if (action === "open-system-settings") await systemSettings.act(button);
      else if (action === "open-organizations") await organizations.act(button);
      else if (action === "open-budget-printing") await printing.act(button);
      else if (action === "open-budget-tools") await budgetTools.act(button);
      else await act(button);
    } finally {
      state.navigating = false;
      root.inert = false;
      render();
    }
    return true;
  }
  async function showExternalView(view){
    const p=state.remoteProject?.data.permissions||{};
    if(view==='price-determination'&&p.price!==false)await pricing.act({dataset:{action:'open-price-determination'}});
    else if(view==='operations'&&(p.operations!==false||p.accounting!==false))await operations.act({dataset:{action:'open-operations'}});
    else if(view==='planning'&&p.planning!==false)await planning.act({dataset:{action:'open-planning'}});
    else if(view==='management'&&p.project_data!==false)await management.act({dataset:{action:'open-management'}});
    else if(p.budget!==false)state.view='workspace';
    else if(p.price!==false)await pricing.act({dataset:{action:'open-price-determination'}});
    else if(p.operations!==false||p.accounting!==false)await operations.act({dataset:{action:'open-operations'}});
    else if(p.planning!==false)await planning.act({dataset:{action:'open-planning'}});
    else await management.act({dataset:{action:'open-management'}});
  }
  async function openExternalProject(id){
    const remote=await nativeInvoke('p2p_read',{id});state.remoteProject={...remote,id};
    await service.loadCollections();await service.openProject(remote.data.project.id);
    await service.openEstimate(state.estimates[0]?.id || null);
    await showExternalView('workspace');render();
  }
  function canRefreshLive() {
    return state.projectId && !state.busy && !state.navigating && !state.pageDirty &&
      !state.modal && !state.contextMenu && !document.querySelector('[role=dialog]') &&
      !pricing.model.dirty && (state.view !== "planning" || !planning.model.dirty) &&
      (state.view !== "operations" || !operations.hasUnsaved()) &&
      !document.activeElement?.matches?.('input,textarea,select,[contenteditable=true]');
  }

  async function refreshExternalSession() {
    // Preserve the slower snapshot-only protocol for older owners.
    const before = state.remoteProject;
    if (!before || state.live?.active || !canRefreshLive()) return;
    const links = await nativeInvoke("p2p_projects");
    const link = links.find(p => p.id === before.id);
    if (!link || state.live?.active || state.remoteProject !== before || !canRefreshLive()) return;
    if (link.revision !== before.revision || link.received_at !== before.received_at ||
        link.revoked !== before.revoked || (link.error || null) !== (before.error || null))
      await refreshLiveProject();
  }

  async function refreshLiveProject() {
    const before = state.remoteProject, view = state.view;
    const estimateId = state.estimateId, lineId = state.selectedLineId;
    state.busy = true;
    root.inert = true;
    try {
      if (before) {
        const remote = await nativeInvoke("p2p_read", { id: before.id });
        state.remoteProject = { ...remote, id: before.id };
      }
      await service.loadCollections();
      await service.loadEstimates();
      state.estimateId = state.estimates.some(e => e.id === estimateId)
        ? estimateId : state.estimates[0]?.id || null;
      state.selectedLineId = lineId;
      await service.loadEstimate();
      if (view === "budget-tools" && (!before || remoteActionAllowed(state, {dataset:{action:"open-budget-tools"}})))
        await budgetTools.act({dataset:{action:"open-budget-tools"}});
      else if (before && view !== "budget-printing") await showExternalView(view);
      else if (view === "operations") await operations.act({dataset:{action:"open-operations"}});
      else if (view === "planning") await planning.act({dataset:{action:"open-planning"}});
      else if (view === "management") await management.act({dataset:{action:"open-management"}});
      else if (view === "price-determination") await pricing.act({dataset:{action:"open-price-determination"}});
      else if (view === "budget-printing") await printing.act({dataset:{action:"open-budget-printing"}});
      render();
    } finally {
      state.busy = false;
      root.inert = false;
    }
  }
  async function switchEstimate(id) {
    if (state.busy || state.navigating) return;
    const previous = state.estimateId,
      target = state.estimates.find((e) => e.id === id);
    if (id === previous) return;
    const picker = document.querySelector('[name="estimate-picker"]');
    if (!target) {
      if (picker) picker.value = previous || "";
      return;
    }
    if (
      !window.confirm(
        uiText("¿Cambiar de presupuesto «{0}» a «{1}» ({2}) dentro de la misma obra? Los informes pasarán a usar la versión elegida.", [selectors.currentEstimate()?.title || "Sin presupuesto", target.title, target.issued ? "emitido" : "borrador"]),
      ) ||
      !(await protectContext())
    ) {
      if (picker) picker.value = previous || "";
      return;
    }
    const view = state.view;
    state.navigating = true;
    root.inert = true;
    render();
    try {
      await openEstimate(id);
      if (view === "operations")
        await operations.act({ dataset: { action: "open-operations" } });
      else if (view === "planning")
        await planning.act({ dataset: { action: "open-planning" } });
      else if (view === "management")
        await management.act({ dataset: { action: "open-management" } });
      else if (view === "price-determination")
        await pricing.act({ dataset: { action: "open-price-determination" } });
      else if (view === "budget-printing")
        await printing.act({ dataset: { action: "open-budget-printing" } });
      else if (view === "budget-tools")
        await budgetTools.act({ dataset: { action: "open-budget-tools" } });
    } catch (error) {
      state.view = "workspace";
      render();
      throw error;
    } finally {
      state.navigating = false;
      root.inert = false;
      render();
    }
  }
  document.addEventListener("click", async (evt) => {
    unitPicker.dismissOutside(evt.target);
    resourcePicker.dismissOutside(evt.target);
    if (evt.target.closest?.('[role="option"]')) evt.preventDefault();
    if (state.contextMenu) {
      state.contextMenu = null;
      if (!evt.target.closest(".app-context-menu")) {
        render();
        return;
      }
    }
    const button = evt.target.closest("[data-action]");
    if (evt.target.matches?.(".unit-search")) unitPicker.toggle(evt.target);
    if (evt.target.matches?.(".resource-search"))
      resourcePicker.toggle(evt.target);
    if (!button || button.disabled || switchingDatabase || state.busy || state.navigating) return;
    if (button.dataset.action === "open-project-link") {
      evt.preventDefault();
      try { await nativeInvoke("open_project_link", { link: button.dataset.link }); }
      catch (error) { state.message = String(localizedError(error, state.language)); render(); }
      return;
    }
    if (button.dataset.action === "app-options-open") {
      if (!state.projectId && await protectContext()) { state.view="app-options"; render(); }
      return;
    }
    if (button.dataset.action === "acu-insert-select") { await acuInsertPicker.select(button.dataset.id); return; }
    if (button.dataset.action === "open-recent-export") {
      evt.preventDefault();
      try {
        await nativeInvoke("open_recent_export", {path:button.dataset.path});
      } catch (error) {
        window.alert(String(localizedError(error, state.language)));
      }
      return;
    }
    if (["database-new", "database-open", "database-import", "database-recent"].includes(button.dataset.action)) {
      await switchDatabase({create:button.dataset.action==="database-new", importCopy:button.dataset.action==="database-import", recentPath:button.dataset.path});
      return;
    }
    if (
      button.dataset.action === "close-modal" &&
      button.classList.contains("modal-overlay")
    )
      return;
    if (
      [
        "plan-add-dependency",
        "plan-remove-dependency",
        "plan-add-assignment",
        "plan-remove-assignment",
        "cost-add-component",
        "cost-remove-component",
        "budget-tools-sort",
        "budget-tools-up",
        "budget-tools-down",
      ].includes(button.dataset.action)
    )
      state.pageDirty = true;
    if (
      [
        "manage-new",
        "manage-edit",
        "plan-new",
        "plan-edit",
        "cost-new-analysis",
        "cost-edit-analysis",
      ].includes(button.dataset.action) &&
      state.pageDirty
    ) {
      if (
        !window.confirm(
          uiText("¿Descartar los cambios del formulario antes de abrir otro registro?"),
        )
      )
        return;
      state.pageDirty = false;
    }
    if (
      ["plan-cancel", "manage-cancel", "cost-cancel"].includes(
        button.dataset.action,
      )
    ) {
      if (
        state.pageDirty &&
        !window.confirm(
          uiText("¿Descartar los cambios sin guardar de este formulario?"),
        )
      )
        return;
      state.pageDirty = false;
    }
    try {
      if (button.dataset.action === "history-back" || button.dataset.action === "history-forward") {
        await restoreHistory(button.dataset.action === "history-back" ? -1 : 1);
        return;
      }
      if(!remoteActionAllowed(state,button))return;
      if (["budget-lines-pdf", "budget-lines-xlsx"].includes(button.dataset.action)) {
        await budgetLineExports.act(button.dataset.action);
        return;
      }
      if (["budget-resources-xlsx", "budget-resources-pdf"].includes(button.dataset.action)) {
        const format = button.dataset.action.endsWith("xlsx") ? "xlsx" : "pdf";
        const includePrices = format === "xlsx" || Boolean(document.querySelector("[data-resources-export-prices]")?.checked);
        await exportResources(invoke, state, format, includePrices);
        return;
      }
      if (button.dataset.action === "open-certificate-reminder") {
        const reminder = state.remindersData?.items.find(row => row.id === button.dataset.id && row.certificate);
        if (!reminder || !(await protectContext())) return;
        const certificate = reminder.certificate;
        state.navigating = true;
        try {
          await service.openProject(reminder.project_id);
          await service.openEstimate(certificate.estimate_id);
          await operations.act({dataset:{action:"open-operations"}});
          await operations.act({dataset:{action:"ops-tab",tab:certificate.contract_id ? "contracts" : "certificates"}});
          if (certificate.operation_id) {
            if (certificate.contract_id) await operations.act({dataset:{action:"ops-cert-contract",contract:certificate.contract_id}});
            await operations.act({dataset:{action:"ops-cert-pdf",id:certificate.operation_id}});
          } else if (certificate.contract_id) {
            await operations.act({dataset:{action:"ops-cert-contract",contract:certificate.contract_id}});
            await operations.act({dataset:{action:"ops-cert-open",contract:certificate.contract_id,start:certificate.start,cut:certificate.end}});
          } else if (certificate.draft_id) {
            await operations.act({dataset:{action:"ops-cert-resume",id:certificate.draft_id}});
          } else {
            await operations.act({dataset:{action:"ops-cert-next"}});
          }
        } finally {
          state.navigating = false;
          render();
        }
        return;
      }
      if(button.dataset.action.startsWith("form-ai-")){await aiForms.act(button);return;}
      if(memoryEditorAction(button))return;
      if(button.dataset.action==='ai-resource-open'){await aiResourceImport?.open(resourceLibraryBrief);return;}
      if(button.dataset.action==='acu-library-return'){await returnToAcu();return;}
      if(['issue','delete-section-tree'].includes(button.dataset.action)){await presentation.flush();await pricing.flush();}
      if(button.dataset.action==='presentation-save'){await presentation.flush();return;}
      if(['presentation-use-draft','presentation-use-saved'].includes(button.dataset.action)){
        await presentation.resolve(button.dataset.action==='presentation-use-draft');printing.restore();budgetTools.model.options.memory=presentation.model.data.memory;render();return;
      }
      if(button.dataset.action==='panel'||button.dataset.action==='select-section'){
        const panel = button.dataset.action === "select-section" ? "section" : button.dataset.panel;
        await presentation.flush();
        if(state.panel==='direct-costs'&&panel!=='direct-costs'&&!(await pricing.leave()))return;
        if(panel==='memory'){await presentation.open();state.panel='memory';render();return;}
        if(panel==='direct-costs'){await pricing.openDirect();return;}
      }
      if (await entityActions.act(button)) return;
      if (await route(button)) return;
      if (button.dataset.action.startsWith("resource-import-")) {await resourceImport.act(button);return;}
      if (button.dataset.action.startsWith("share-")) {await sharing.act(button);return;}
      if (button.dataset.action.startsWith("person-")) {
        await people.act(button);
        return;
      }
      if (button.dataset.action.startsWith("organization-")) {
        await organizations.act(button);
        return;
      }
      if (button.dataset.action.startsWith("print-profile-")) {
        await printProfile.act(button);
        return;
      }
      if (button.dataset.action.startsWith("printing-")) {
        await printing.act(button);
        return;
      }
      if (
        button.dataset.action === "modal-rates" ||
        button.dataset.action.startsWith("price-")
      ) {
        await pricing.act(
          button.dataset.action === "modal-rates"
            ? { dataset: { action: "open-price-determination" } }
            : button,
        );
        return;
      }
      if(button.dataset.action.startsWith("home-cash-")){if(button.dataset.action==="home-cash-new" && !(await protectContext()))return;await homeCash.act(button);return;}
      if(button.dataset.action.startsWith("reminder-")){await reminders.act(button);return;}
      if(button.dataset.action.startsWith("agreement-")){await agreement.act(button);return;}
      if (button.dataset.action === "open-system-settings" || button.dataset.action.startsWith("system-") || (state.view==="system-settings" && button.dataset.action.startsWith("plan-calendar-"))) {await systemSettings.act(button);return;}
      if (button.classList?.contains("resource-search")) return;
      if (
        button.dataset.action === "open-patterns" ||
        button.dataset.action.startsWith("pattern-")
      ) {
        await patterns.act(button);
        return;
      }
      if (await unitPicker.act(button)) return;
      if (await resourcePicker.act(button)) return;
      if (
        button.dataset.action === "open-operations" ||
        button.dataset.action.startsWith("ops-")
      ) {
        await operations.act(button);
        return;
      }
      if (
        button.dataset.action === "open-budget-tools" ||
        button.dataset.action.startsWith("budget-tools-")
      )
        await budgetTools.act(button);
      else if (
        button.dataset.action === "open-costing" ||
        button.dataset.action.startsWith("cost-")
      )
        await costing.act(button);
      else if (
        button.dataset.action === "open-planning" ||
        button.dataset.action.startsWith("plan-")
      )
        await planning.act(button);
      else if (
        button.dataset.action === "open-management" ||
        button.dataset.action.startsWith("manage-")
      )
        await management.act(button);
      else await act(button);
    } catch (error) {
      state.message = "Error: " + String(localizedError(error, state.language));
      render();
    }
  });
  document.addEventListener("submit", async (evt) => {
    if (["ai-form-settings","ai-form-proposal"].includes(evt.target.id)) {
      evt.preventDefault();
      await aiForms.submit(evt.target);
      return;
    }
    const groups = [
      [agreement, ["adjustment-agreement-form"]],
      [systemSettings, ["system-calendar", "system-index"]],
      [people, ["person-form"]],
      [sharing, ["p2p-invite-form", "p2p-join-form", "p2p-access-form"]],
      [organizations, ["organization-create-form","organization-indirect-form"]],
      [printProfile, ["print-profile-form"]],
      [printing, ["budget-print-form"]],
      [budgetLineExports, ["budget-lines-pdf-form"]],
      [reminders, ["reminder-form"]],
      [homeCash, ["home-cash-form"]],
      [
        pricing,
        ["price-item-form", "price-direct-form", "price-indirect-form", "price-template-form", "price-export-form"],
      ],
      [operations, ["operation-form", "warehouse-form", "certificate-workflow-form", "quotation-request-form", "workflow-cash-form", "site-book-form","site-book-print-form","quotation-award-form","quotation-receive-form","quotation-payment-form","supplier-movement-form","certificate-payment-form"]],
      [
        budgetTools,
        [
          "budget-bulk-form",
          "line-formula-form",
          "budget-export-form",
          "budget-exchange-form",
          "budget-import-form",
          "budget-template-save",
          "budget-template-apply",
        ],
      ],
      [
        costing,
        [
          "price-list-form",
          "scoped-price-form",
          "nested-analysis-form",
          "nested-calculate-form",
          "fx-quote-form",
          "fx-convert-form",
          "selective-reprice-form",
          "copy-base-analysis-form",
        ],
      ],
      [planning, ["planning-task-form", "planning-settings","planning-finance","planning-agreement","planning-split-form"]],
      [management, ["management-form","project-attachment-form"]],
    ];
    if (evt.target.id === "unit-create-form") {
      evt.preventDefault();
      await unitPicker.submit(evt.target);
      return;
    }
    if (evt.target.querySelector?.(".unit-search")) {
      try {
        unitPicker.validate(evt.target);
      } catch (error) {
        evt.preventDefault();
        const feedback = evt.target.querySelector(
          ".modal-error,.feature-error",
        );
        if (feedback) feedback.textContent = String(localizedError(error, state.language));
        return;
      }
    }
    if (evt.target.id === "quick-resource-form") {
      evt.preventDefault();
      await resourcePicker.submit(evt.target);
      return;
    }
    const form = evt.target,
      group = groups.find(([, ids]) => ids.includes(form.id));
    if (!group && form.id !== "dialog-form") return;
    evt.preventDefault();
    if (state.busy) return;
    const resource = form.id === "dialog-form" && state.modal?.resource;
    const submit = form.querySelector('[type="submit"]');
    state.busy = true;
    form.inert = true;
    if (submit) submit.disabled = true;
    try {
      if (group) await group[0].submit(form);
      else { if (form.dataset.kind === "from-acu" && !state.modal?.pickerReady) throw new Error(uiText("Seleccioná un ACU con insumos disponibles.")); await handleSubmit(form); }
      if (
        [
          "organization-create-form",
          "print-profile-form",
          "budget-print-form",
          "management-form",
          "project-attachment-form",
          "planning-task-form",
          "planning-split-form",
          "planning-settings",
          "planning-finance",
          "planning-agreement",
          "budget-bulk-form",
          "line-formula-form",
          "nested-analysis-form",
          "price-list-form",
          "scoped-price-form",
        ].includes(form.id)
      )
        state.pageDirty = false;
    } catch (error) {
      const feedback =
        form.isConnected === false
          ? null
          : form.querySelector(group ? ".feature-error" : ".modal-error");
      if (feedback) feedback.textContent = String(localizedError(error, state.language));
      else {
        state.message = String(localizedError(error, state.language));
        render();
      }
    } finally {
      state.busy = false;
      if (!state.modal && resource) {
        state.modalDirty = false;
        releaseDialog(resource);
      }
      if (form.isConnected) form.inert = false;
      if (submit?.isConnected) submit.disabled = false;
    }
  });
  document.addEventListener("toggle",evt=>{
    if(evt.target.isConnected && evt.target.matches?.(".planning-calendar")) planning.model.calendarOpen=evt.target.open;
  },true);
  document.addEventListener("change", async (evt) => {
    if (management.profileInput(evt.target)) return;
    if (budgetLineExports.change(evt.target)) return;
    if (aiForms.change(evt.target)) return;
    if (appearance.change(evt.target)) return;
    if (evt.target.name === "interface-language") {
      await language.select(evt.target.value);
      state.language = language.current;
      render();
      root.querySelector('[name="interface-language"]')?.focus();
      return;
    }
    if (evt.target.name === "analysis-action") {
      const { value: action, dataset: { id, label } } = evt.target;
      evt.target.value = "";
      if (!action || state.busy || state.navigating || state.modal || switchingDatabase) return;
      const button = { dataset: { action, id, label, kind: "analysis" } };
      try {
        if (!(await entityActions.act(button))) await act(button);
      } catch (error) {
        state.message = String(localizedError(error, state.language));
        render();
      }
      return;
    }
    if (evt.target.name === "estimate-status") {
      const desired=evt.target.value;
      try {if (await protectContext()) await act({dataset:{action:desired==="issued" ? "issue" : "reopen-estimate"}});}catch(error){state.message=String(localizedError(error, state.language));}finally{render();}
      return;
    }
    if (
      evt.target.closest?.(
        "#p2p-invite-form,#p2p-join-form,#p2p-access-form,#organization-create-form,#print-profile-form,#management-form,#project-attachment-form,#planning-task-form,#planning-split-form,#planning-settings,#planning-finance,#planning-agreement,#system-calendar,#system-index,#budget-bulk-form,#line-formula-form,#nested-analysis-form,#price-list-form,#scoped-price-form,#fx-quote-form",
      )
    )
      if(evt.target.name!=="calendar-month")state.pageDirty = true;
    organizations.input(evt.target);
    syncDailyOutputUnit(evt.target);
    agreement.change(evt.target);
    if(state.view === "system-settings") systemSettings.change(evt.target);
    if (state.modal && state.modal.kind !== "from-acu" && evt.target.closest?.("#dialog-form"))
      state.modalDirty = true;
    if (evt.target.name === "library-trade") {
      const trade = state.trades.find((row) => row.id === evt.target.value),
        form = evt.target.closest("form");
      if (trade && form) {
        form.querySelector('[name="code"]').value = trade.code;
        form.querySelector('[name="title"]').value = trade.name;
      }
    }
    try {
      if (state.modal?.kind === "from-acu" && evt.target.name === "sectionId") state.modal.sectionId=evt.target.value;
      homeCash.change(evt.target);
      await reminders.change(evt.target);
      await people.change(evt.target);
      await resourceImport.change(evt.target);
      await pricing.change(evt.target);
      await patterns.change(evt.target);
      await operations.change(evt.target);
      await printProfile.change(evt.target);
      await printing.change(evt.target);
      await management.change(evt.target);
      await planning.change(evt.target);
      await costing.change(evt.target);
      await budgetTools.change(evt.target);
    } catch (error) {
      state.message = String(localizedError(error, state.language));
      render();
    }
    if (
      evt.target.name === "resource" &&
      evt.target.closest(".component-row")
    ) {
      const row = evt.target.closest(".component-row");
      const price = row.querySelector('input[name="unitPrice"]');
      const selected = state.resources.find((r) => r.id === evt.target.value);
      if (
        price &&
        state.modal?.kind === "line-resources" &&
        selectors.currentEstimate()?.currency === "USD"
      )
        price.value = "";
      else if (price && selected?.price != null) price.value = selected.price;
    }
    if (evt.target.name === "estimate-picker") {
      try {
        await switchEstimate(evt.target.value);
      } catch (error) {
        state.message = String(localizedError(error, state.language));
        render();
      }
    }
  });
  document.addEventListener("focusout", (evt) => {
    management.profileFocusout(evt.target);
    operations.focusout(evt.target);
    if(evt.target.closest?.("#budget-print-form") || evt.target.name==="budget-memory" || evt.target.closest?.("#budget-export-form"))
      presentation.flush().catch(()=>{});
  });
  document.addEventListener("focusin", (evt) => {
    homeCash.focus(evt.target);
    unitPicker.focus(evt);
    resourcePicker.focus(evt);
  });
  document.addEventListener("input", (evt) => {
    if (management.profileInput(evt.target)) return;
    if (aiForms.input(evt.target)) return;
    if (
      evt.target.closest?.(
        "#p2p-invite-form,#p2p-join-form,#p2p-access-form,#organization-create-form,#print-profile-form,#management-form,#project-attachment-form,#planning-task-form,#planning-split-form,#planning-settings,#planning-finance,#planning-agreement,#system-calendar,#system-index,#budget-bulk-form,#line-formula-form,#nested-analysis-form,#price-list-form,#scoped-price-form,#fx-quote-form",
      )
    )
      if(evt.target.name!=="calendar-month")state.pageDirty = true;
    acuInsertPicker.input(evt.target);
    homeCash.input(evt.target);
    reminders.input(evt.target);
    people.input(evt.target);
    organizations.input(evt.target);
    syncDailyOutputUnit(evt.target);
    printing.input(evt.target);
    presentation.input(evt.target);
    memoryEditorInput(evt.target);
    budgetTools.input(evt.target);
    pricing.input(evt.target);
    patterns.input(evt.target);
    unitPicker.input(evt);
    resourcePicker.input(evt);
    operations.input(evt.target);
    if (state.modal && state.modal.kind !== "from-acu" && evt.target.closest?.("#dialog-form"))
      state.modalDirty = true;
    if (!evt.target.matches("[data-search]")) return;
    state.search = evt.target.value;
    filterRows(state.search);
  });
  document.addEventListener("contextmenu", (evt) => {
    if (people.hasModal()) {
      evt.preventDefault();
      return;
    }
    interactions.contextMenu(evt).catch((error) => {
      state.message = String(localizedError(error, state.language));
      render();
    });
  });
  document.addEventListener("dblclick", (evt) => {
    (async () => {
      if (await planning.doubleClick(evt)) return;
      if (await pricing.doubleClick(evt)) return;
      await interactions.doubleClick(evt);
    })().catch((error) => {
      state.message = String(localizedError(error, state.language));
      render();
    });
  });
  document.addEventListener("dragstart", (evt) => {
    if(planning.dragStart(evt))return;
    if (!pricing.dragStart(evt)) interactions.dragStart(evt);
  });
  document.addEventListener("dragover", (evt) => {
    if(planning.dragOver(evt))return;
    if (!pricing.dragOver(evt)) interactions.dragOver(evt);
  });
  document.addEventListener("dragend", () => {
    planning.dragEnd();
    pricing.dragEnd();
    interactions.dragEnd();
  });
  document.addEventListener("drop", (evt) => {
    (async () => {
      if(await planning.drop(evt))return;
      if (await pricing.drop(evt)) return;
      await interactions.drop(evt);
    })().catch((error) => {
      state.message = String(localizedError(error, state.language));
      render();
    });
  });
  document.addEventListener("pointerdown", (evt) => {if(!management.pointerDown(evt))planning.pointerDown(evt);});
  document.addEventListener("wheel",event=>management.wheel(event) || planning.wheel(event),{passive:false});
  document.addEventListener("pointermove",evt=>{if(!management.pointerMove(evt))planning.pointerMove(evt);});
  document.addEventListener("pointercancel",()=>{planning.cancelPointer();management.cancelPointer();});
  document.addEventListener("pointerup", async (evt) => {
    try {
      if(!management.pointerUp(evt))await planning.pointerUp(evt);
    } catch (error) {
      state.message = String(localizedError(error, state.language));
      render();
    }
  });
  document.addEventListener("keydown", (evt) => {
    if (evt.target.closest?.(".ai-action-dialog")) return;
    if(memoryEditorKeydown(evt))return;
    if(homeCash.keydown(evt))return;
    if(evt.key === "Escape" && resourceImport.model.open){evt.preventDefault();resourceImport.act({dataset:{action:"resource-import-close"}});return;}
    if(evt.key==='Escape' && agreement.model.open){evt.preventDefault();agreement.act({dataset:{action:'agreement-close'}}).catch(error=>{state.message=String(localizedError(error, state.language));render();});return;}
    if(evt.key==='Escape'&&state.view==='planning'&&(document.querySelector('#planning-task-form')||document.querySelector('#planning-split-form'))){evt.preventDefault();const action=document.querySelector('#planning-split-form')?'plan-split-cancel':'plan-cancel';planning.act({dataset:{action}}).catch(error=>{state.message=String(localizedError(error, state.language));render();});return;}
    if (people.keyDown(evt)) return;
    if (patterns.keyDown(evt)) return;
    if (unitPicker.keyDown(evt)) return;
    if (pricing.keyDown(evt)) return;
    if (resourcePicker.keyDown(evt)) return;
    if (operations.keyDown(evt)) return;
    if (interactions.keyDown(evt)) return;
    if (evt.key === "Escape" && state.modal) {
      evt.preventDefault();
      closeModal();
    }
    if (
      (evt.key === "Enter" || evt.key === " ") &&
      evt.target.matches("tr[data-action]")
    ) {
      evt.preventDefault();
      evt.target.click();
    }
  });

  const ready = (async () => {
    try {
      await language.ready;
      state.language = language.current;
      if (databaseSwitching) {
        state.database = await nativeInvoke("active_database");
        if (state.database.warning) state.message = state.database.warning;
      }
      await loadCollections();
      render();
    } catch (error) {
      root.innerHTML = `<div class="startup-error"><h2>${uiHtml("No se pudo abrir la base de datos local")}</h2><p>${e(error)}</p><button data-action="retry-startup">${uiHtml("Reintentar")}</button></div>`;
    }
  })();

  async function flushPending(){
    try {
      if (!(await management.flushProfile())) return false;
      await presentation.flush();
      await pricing.flush();
      if (pricing.hasUnsavedForm()) {
        state.message = uiText("Terminá o cerrá la ventana de edición antes de salir.");
        render();
        return false;
      }
      if ((state.live?.active || state.remoteProject) && !(await protectContext())) return false;
      await live.leave();
      return true;
    }
    catch(error){state.message='No se pudo guardar antes de cerrar: '+String(localizedError(error, state.language));render();return false;}
  }
  return { state, ready, render, flushPending };
}
