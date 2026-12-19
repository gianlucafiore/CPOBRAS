import { test, expect } from "@playwright/test";

async function bridge(page, options={}) {
 await page.clock.install({time:new Date(options.now||'2026-11-05T12:00:00Z')});
 await page.route("https://tile.openstreetmap.org/**",route=>route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e2ecd9"/><path d="M0 120 L256 100 M120 0 L130 256" stroke="#fff" stroke-width="8"/></svg>'}));
 await page.route('https://nominatim.openstreetmap.org/reverse**',route=>options.geocodeFails?route.fulfill({status:503,body:'unavailable'}):route.fulfill({contentType:'application/json',body:JSON.stringify({address:{road:'Avenida de prueba',house_number:'123',city:'Rosario',state:'Santa Fe',country_code:'ar'}})}));
 await page.addInitScript((fixture) => {
  const project = { id: "10000000-0000-4000-8000-000000000001", name: "Obra de prueba", client_id: "client-1", currency: "Ars", organization_id:"org-own",organization_name:"Mi organización",organization_locked:true,read_only:false };
  const line = { id: "10000000-0000-4000-8000-000000000002", description: "Hormigón", unit: "m³", quantity: fixture.lineQuantity || "2", unit_cost: "100", total: "200", analysis_id: null };
  const lines=[line]; if(fixture.twoLines)lines.push({...line,id:"10000000-0000-4000-8000-000000000003",description:"Revoque"});
  const sections=fixture.twoLines?[{id:"10000000-0000-4000-8000-000000000004",code:"01",title:"Preliminares",parent_id:null,position:0}]:[];
  if(fixture.sectionDrag){sections.push({id:'20000000-0000-4000-8000-000000000001',code:'REG-002',title:'Estructura',parent_id:null,position:1},{id:'20000000-0000-4000-8000-000000000002',code:'REG-003',title:'Cubierta',parent_id:null,position:2},{id:'20000000-0000-4000-8000-000000000003',code:'SUB-1',title:'Zapatas',parent_id:'10000000-0000-4000-8000-000000000004',position:0});}
  const sharedStatus={enabled:false,peer_id:'owner-key',shares:[],subscriptions:[],network_error:null,activity:fixture.p2pActivity};
  const sharedDoc={version:1,project:{...project,name:'Obra remota de María'},organization:{id:'remote-org',name:'Estudio de María',profile:{company_name:'Estudio de María',logo_png:[],email:'maria@example.test'}},client:{name:'Cliente remoto'},suppliers:[],budgets:[{estimate:{id:'remote-estimate',title:'Presupuesto remoto',currency:'ARS',issued:Boolean(fixture.remoteIssued)},document:{lines:[{...line,unit_cost_snapshot:'100'}],sections:[],assignments:[],line_analyses:[],takeoffs:[]},resource_prices:{},pricing:{direct:'200',definition:{rows:[]},calculation:{rows:[],breakdown:{direct:'200',total:'242',general_expenses:'0',financial_expenses:'0',profit:'0',discount:'0',taxable_subtotal:'200',taxes:'42'}}}}],planning:{revision:1,plan:{calendar:{start_date:'2026-11-07',nonworking_weekdays:[5,6],holidays:[]},tasks:[{id:'remote-task',name:'Replanteo remoto',duration_days:3,actual_progress:'25',parent_id:null,estimate_line_id:null,predecessors:[],assignments:[],budget:'0',not_before:null,finish_by:null}]}},schedule:{Ok:{tasks:[{id:'remote-task',start:'2026-11-07',finish:'2026-11-10'}]}},baselines:[],operations:[],records:[],stock:[],warehouses:[],parties:[],resources:[]};
  sharedDoc.permissions={budget:true,price:true,resources:true,operations:true,accounting:true,planning:true,project_data:true,...(fixture.remotePermissions||{})};
  const assignments=fixture.sectionDrag?[{line_id:line.id,section_id:'20000000-0000-4000-8000-000000000003'}]:[];const lineDetails={};
  let backupSettings={directory:'/data/CPOBRAS/backups',enabled:false,interval_minutes:60,last_success:null,last_file:null,last_error:null};const backupCopies=[];

  const estimate = { id: "estimate-1", title: "Presupuesto inicial", currency: "ARS", issued: Boolean(fixture.issued) };
  const archivedEstimateIds = new Set();
  const totals = { direct: "200", general_expenses: "0", financial_expenses: "0", profit: "0", discount: "0", taxable_subtotal: "200", taxes: "0", total: "200" };
  const makePriceRow=(label,kind,role,percent='0')=>({id:crypto.randomUUID(),label,kind,role,enabled:true,subtract:false,percent,amount:'0',detail_mode:'reference',reference_percent:percent,items:[]});
  let priceDefinition={rows:[makePriceRow('Gastos generales','detailed','overhead'),makePriceRow('Beneficio','percent_direct','profit'),makePriceRow('Subtotal','subtotal','other'),makePriceRow('IVA','percent_subtotal','tax')]},priceRevision=0;const priceTemplates=[];
  if (fixture.remoteEditors?.includes('certificates')) {
    const budget = sharedDoc.budgets[0];
    budget.certificate_drafts = [{
      id:'remote-draft', project_id:project.id, estimate_id:budget.estimate.id,
      kind:'certificate', revision:1, progress:[],
      operation:{kind:'certificate',period_start:'2026-11-01',period_end:'2026-11-05',date:'2026-11-05',notes:'Borrador original'},
    }];
  }
  if (fixture.remoteEditors?.includes('price')) {
    priceDefinition.rows[0].detail_mode = "items";
    Object.assign(sharedDoc.budgets[0].pricing, {definition: priceDefinition, revision: 0});
  }
  if (fixture.indirectCosts) priceDefinition.rows[0].label = 'Gastos indirectos';
  if (fixture.directCostCount) {
    const row = makePriceRow('Gastos Directos', 'detailed', 'direct_costs');
    row.detail_mode = 'items';
    row.items = Array.from({length: fixture.directCostCount}, (_, index) => ({
      id: crypto.randomUUID(), description: `Insumo ${index + 1}`, unit: 'kg',
      quantity: '1', unit_price: '100', participation_percent: '100', months: null,
    }));
    priceDefinition.rows.unshift(row);
  }
  function calculatePrice(definition){let running=Number(totals.direct),profit=0;const rows=[];for(const row of definition.rows){const item_totals={};let detail=0;for(const i of row.items.filter(i=>!i.group)){const v=Number(i.quantity)*Number(i.unit_price)*Number(i.participation_percent)/100*Number(i.months??1);detail+=v;item_totals[i.id]=String(v);let parent=i.parent_id;while(parent){item_totals[parent]=String(Number(item_totals[parent]||0)+v);parent=row.items.find(i=>i.id===parent)?.parent_id;}}const base=row.kind==='percent_direct'?Number(totals.direct):row.kind==='percent_profit'?profit:running;const reference=Number(totals.direct)*Number(row.reference_percent)/100;const raw=row.kind==='subtotal'?running:row.kind==='fixed'?Number(row.amount):row.kind==='detailed'?row.detail_mode==='items'?detail:row.detail_mode==='manual'?Number(row.amount):reference:base*Number(row.percent)/100;const amount=row.enabled?raw*(row.subtract?-1:1):0;if(row.enabled&&row.kind!=='subtotal'){running+=amount;if(row.role==='profit')profit+=amount;}rows.push({...row,base:String(base),amount:String(amount),running_total:String(running),detail_total:String(detail),reference_total:String(reference),item_totals});}return {rows,breakdown:{...totals,total:String(running)}};}
  let takeoffMeasured=Boolean(fixture.measured||fixture.restorableTakeoff);
  const takeoffRows=fixture.restorableTakeoff?[{id:"takeoff-1",line_id:line.id,estimate_id:estimate.id,note:"Medición de prueba",factor:"1",length:"3",width:"2",height:"1",sign:1,quantity:"6"}]:[];
  if(fixture.restorableTakeoff){line.quantity="6";line.total="600";totals.direct="600";totals.total="600";}
  const resources=[{ id: "resource-1", code: "MAT-1", description: "Acero", unit: "kg", kind: "material", price: "100" }];
  let aiSettings = fixture.aiRecipeRetry ? {configured:true,provider:"lmstudio",model:"local-test"} : {configured:false};
  let recipeTimedOut = false;
  if (fixture.aiRecipeRetry) resources.push({id:"resource-wood",code:"MAD",description:"Madera",unit:"m",kind:"material",price:null});
  const aiLibrary = {id:"library-deck", code:"ACU-DECK", description:"Colocación de deck", unit:"m²"};
  if (fixture.aiForms) lineDetails[aiLibrary.id] = {
    ...aiLibrary, components:[{resource_id:"resource-1", description:"Acero", quantity:"2", daily_output:"8", unit_price:"100"}],
  };
  if(fixture.composition){
   resources.push({id:'resource-sand',code:'MAT-2',description:'Arena',unit:'m³',kind:'material',price:'25'},
    {id:'resource-labor',code:'MO-1',description:'Oficial',unit:'h',kind:'labor',price:'50'});
   lineDetails['composition']={is_line_owned:true,code:'PART',description:'Hormigón',unit:'m³',unit_cost:'400',components:[
    {resource_id:'resource-1',description:'Acero',kind:'material',quantity:'3',unit_price:'100',total:'300'},
    {resource_id:'resource-sand',description:'Arena',kind:'material',quantity:'2',unit_price:'25',total:'50'},
    {resource_id:'resource-labor',description:'Oficial',kind:'labor',quantity:'1',unit_price:'50',total:'50'}]};
   for(const l of lines)l.analysis_id='composition';
  }
  if(fixture.materialRequirement){
   line.analysis_id='material-requirement';
   lineDetails[line.analysis_id]={is_line_owned:true,code:'PART',description:line.description,unit:line.unit,unit_cost:'100',components:[
    {resource_id:'resource-1',description:'Acero',kind:'material',quantity:fixture.materialRequirement,unit_price:'100',total:String(Number(fixture.materialRequirement)*100)}]};
  }
  if(fixture.inclusion){for(const l of lines){l.unit_cost='400';l.total=String(Number(l.quantity)*400);}totals.direct=String(lines.reduce((n,l)=>n+Number(l.total),0));totals.total=totals.direct;}
  const resourcePrices={};const templates=[];
  if (fixture.sectionSummary) {
    sections.push(
      { id: "preliminares", code: "01", title: "Preliminares", parent_id: null, position: 0 },
      { id: "zapatas", code: "01.01", title: "Zapatas", parent_id: "preliminares", position: 0 },
      { id: "estructura", code: "02", title: "Estructura", parent_id: null, position: 1 },
      { id: "cubierta", code: "03", title: "Cubierta", parent_id: null, position: 2 },
    );
    resources[0].price = "20";
    resources.push(
      { id: "labor", code: "MO-1", description: "Oficial", unit: "h", kind: "labor", price: "20" },
      { id: "pump", code: "SUB-1", description: "Bombeo tercerizado", unit: "serv", kind: "subcontract", price: "50" },
      { id: "excavator", code: "EQ-1", description: "Excavadora", unit: "h", kind: "equipment", price: "15" },
      { id: "sand", code: "MAT-2", description: "Arena", unit: "m³", kind: "material", price: "50" },
    );
    const component = (resource, quantity) => ({
      resource_id: resource.id, description: resource.description, unit: resource.unit, kind: resource.kind,
      quantity, unit_price: resource.price, total: String(Number(quantity) * Number(resource.price)),
    });
    const setAnalysis = (item, components) => {
      lineDetails[item.analysis_id] = {
        is_line_owned: true, description: item.description, unit: item.unit, unit_cost: item.unit_cost, components,
      };
    };
    Object.assign(line, { analysis_id: "acu-hormigon", unit_cost: "100", total: "200" });
    const revoque = { ...line, id: "revoque", description: "Revoque", quantity: "3", unit_cost: "20", total: "60", analysis_id: "acu-revoque" };
    const manual = { ...line, id: "manual", description: "Ajuste manual", quantity: "1", unit_cost: "140", total: "140", analysis_id: null };
    const outside = { ...line, id: "other", description: "Relleno", quantity: "1", unit_cost: "100", total: "100", analysis_id: "acu-relleno" };
    lines.push(revoque, manual, outside);
    setAnalysis(line, [component(resources[0], "2"), component(resources[1], "1"), component(resources[2], "0.5"), component(resources[3], "1")]);
    setAnalysis(revoque, [component(resources[0], "1")]);
    setAnalysis(outside, [component(resources[4], "2")]);
    assignments.push(
      { line_id: line.id, section_id: "preliminares" },
      { line_id: revoque.id, section_id: "zapatas" },
      { line_id: manual.id, section_id: "zapatas" },
      { line_id: outside.id, section_id: "estructura" },
    );
    totals.direct = totals.taxable_subtotal = totals.total = "500";
  }
  const sourceProject={...project,id:'source-project',name:'Obra modelo'};
  const sourceDocument={format_version:1,currency:'Ars',title:'Modelo de cómputo',rates:{},line_analyses:[],sections:[{id:'src-parent',parent_id:null,code:'01',title:'Estructura modelo',position:0},{id:'src-child',parent_id:'src-parent',code:'01.01',title:'Terminaciones modelo',position:1},{id:'src-other',parent_id:null,code:'02',title:'Otros modelo',position:2},{id:'src-empty',parent_id:null,code:'03',title:'Rubro vacío',position:3}],lines:[{id:'src-a',description:'Columna modelo',unit:'m³',quantity:'2',unit_cost_snapshot:'10',analysis_id:null},{id:'src-b',description:'Muro modelo',unit:'m²',quantity:'6',unit_cost_snapshot:'20',analysis_id:null},{id:'src-c',description:'Pintura modelo',unit:'m²',quantity:'3',unit_cost_snapshot:'30',analysis_id:null}],assignments:[['src-a','src-parent'],['src-b','src-child'],['src-c','src-other']],formulas:[{line_id:'src-a',expression:'x',variables:{x:'2'}}],takeoffs:[{line_id:'src-b',factor:'2',length:'3',width:'1',height:'1',sign:1,position:0,note:'Pared'}]};
  function patternPart(source,selection){const d=structuredClone(source),sectionIds=new Set(selection.section_ids),lineIds=new Set(selection.line_ids);let previous=-1;while(previous!==sectionIds.size){previous=sectionIds.size;for(const r of d.sections)if(sectionIds.has(r.parent_id))sectionIds.add(r.id);}for(const[l,r]of d.assignments)if(sectionIds.has(r))lineIds.add(l);for(const[l,r]of d.assignments)if(lineIds.has(l))sectionIds.add(r);previous=-1;while(previous!==sectionIds.size){previous=sectionIds.size;for(const r of d.sections)if(sectionIds.has(r.id)&&r.parent_id)sectionIds.add(r.parent_id);}d.lines=d.lines.filter(l=>lineIds.has(l.id));d.sections=d.sections.filter(r=>sectionIds.has(r.id));d.assignments=d.assignments.filter(([l])=>lineIds.has(l));return d;}
  const presentations={};
  let publicPrint={revision:0,profile:{company_name:'',trade_name:'',professional_name:'',qualification:'',tax_id:'',address:'',phone:'',email:'',website:'',footer:'',logo_png:[]}};
  const organizations=[{id:'org-own',name:'Mi organización',ownership:'own',owner_peer_id:null,company_id:null,revision:0,profile:structuredClone(publicPrint.profile),is_default:true}];
  if(fixture.organizations)organizations.push({id:'org-other',name:'Otra propia',ownership:'own',company_id:'org-other',revision:1,profile:{...structuredClone(publicPrint.profile),company_name:'Emisor B'},is_default:false},{id:'org-external',name:'Organización recibida',ownership:'external',owner_peer_id:'remote-owner',company_id:null,revision:3,profile:{...structuredClone(publicPrint.profile),company_name:'Propietario remoto'},is_default:false});
  const projectList=fixture.patterns||fixture.context?[project,sourceProject]:[project];
  const persons=[{id:'client-1',name:'Comitente',cuit:null,code:'',email:'',phone:'',address:'',role:'client',revision:1,supplier_record_id:null},{id:'supplier-1',name:fixture.people?'Corralón García':'Proveedor de prueba',cuit:fixture.people?'30-12345678-9':null,code:'',email:fixture.people?'ventas@garcia.test':'',phone:'',address:'',role:'supplier',revision:1,supplier_record_id:'supplier-1'}];
  const normalizePerson=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
  let generalCalendar=structuredClone(fixture.generalCalendar||{revision:0,nonworking_weekdays:[5,6],exceptions:{}});
  const indexPoints=structuredClone(fixture.indexPoints||[]);let adjustmentAgreement={revision:0,definition:null};
  const operations=structuredClone(fixture.operations || []),warehouses=[];
  const operationReport=()=>({project_id:project.id,name:project.name,as_of:"2026-11-05",estimate_id:estimate.id,summaries:[{currency:"ARS",budget_cost:"200",budget_sale:"200",committed:"0",accrued:"0",paid:"0",collected:"0",payable:"0",receivable:"0",overdue_payable:"0",overdue_receivable:"0",cash:"0",cost_to_finish:"200",expected_result:"0",physical_percent:"0",certified:"0"}],cash_flow:[],production:[],costs:[],quotes:[],needs:[],alerts:[],scheduled_finish:null,planned_percent:null});
  const records = fixture.context?[{id:'center-one',kind:'cost_center',name:'Centro obra de prueba',project_id:project.id,attributes:{},revision:1},{id:'center-two',kind:'cost_center',name:'Centro obra modelo',project_id:sourceProject.id,attributes:{},revision:1}]:[]; const nested = []; const calls = []; let plan = null;
  if (fixture.legacyProfileName) records.push({
    id: 'source-profile', kind: 'project_profile', name: fixture.legacyProfileName,
    project_id: sourceProject.id, company_id: 'org-own', revision: 1,
    attributes: { address: 'Av. Central 123', locality: 'Rosario', province: 'Santa Fe' },
  });
  window.__calls = calls;
  const schedule = current => ({ tasks: current.tasks.map((task, index) => ({ id: task.id, start: fixture.ganttDates?"2026-11-09":"2026-11-05", finish: fixture.ganttDates?"2026-11-16":"2026-11-09", start_day: index, finish_day: index + task.duration_days, float_days: 0, critical: true })), duration_days: current.tasks.reduce((n, task) => n + task.duration_days, 0), finish: "2026-11-09", curve: [{ date: "2026-11-05", period_cost: "100", cumulative_cost: "100" }], budget: "100", planned_progress: "50", actual_progress: current.tasks[0]?.actual_progress || "0", warnings: [] });
  window.__TAURI_INTERNALS__ = { invoke: async (command, args = {}) => {
   calls.push({ command, args: structuredClone(args) });
   if(command==='switch_database')throw new Error('No se puede escribir en la carpeta seleccionada (os error 5)');
   if(command==='active_database')return {name:'Prueba',path:'/tmp/cpobras-test.sqlite',scope:'browser-workflows',warning:null};
   if(command==='list_persons')return structuredClone(persons.filter(p=>p.role===args.role||p.role==='both'));
   if(command==='save_person'){let p=args.id?persons.find(p=>p.id===args.id):null;if((p?.revision||0)!==args.revision)throw new Error('El contacto cambió. Recargá');const tax=normalizePerson(args.person.cuit);if(tax&&persons.some(q=>q.id!==args.id&&normalizePerson(q.cuit)===tax))throw new Error('Ya existe una persona con ese CUIT');if(p){const role=p.role===args.role?p.role:'both';Object.assign(p,args.person,{role,revision:p.revision+1});if(role!=='client')p.supplier_record_id||=p.id;}else{p={id:crypto.randomUUID(),...args.person,role:args.role,revision:1,supplier_record_id:null};if(args.role!=='client')p.supplier_record_id=p.id;persons.push(p);}return structuredClone(p);}
   if(command==='add_person_role'){const p=persons.find(p=>p.id===args.id);if(p.revision!==args.revision)throw new Error('Recargá');p.role=p.role===args.role?p.role:'both';p.revision++;if(p.role!=='client')p.supplier_record_id||=p.id;return structuredClone(p);}
   if(command==='find_similar_persons'){const q=normalizePerson(args.person.name),tax=normalizePerson(args.person.cuit);return structuredClone(persons.filter(p=>p.id!==args.excludeId).map(person=>({person,score:tax&&tax===normalizePerson(person.cuit)?100:q.length>=3&&(normalizePerson(person.name).includes(q)||q.includes(normalizePerson(person.name)))?88:0,reason:tax?'Mismo CUIT':'Nombre parecido'})).filter(m=>m.score>0));}
   if(command==='update_project'){const p=projectList.find(p=>p.id===args.projectId);Object.assign(p,{name:args.projectName,client_id:args.clientId,supplier_ids:args.supplierIds||p.supplier_ids||[]});const profile=records.find(r=>r.kind==='project_profile'&&r.project_id===p.id);if(profile&&profile.name!==p.name){profile.name=p.name;profile.revision++;}return p;}
   if(command==='list_organizations')return structuredClone(organizations);
   if(command==='get_organization')return structuredClone(organizations.find(o=>o.id===args.organizationId));
   if(command==='set_default_organization'){const selected=organizations.find(o=>o.id===args.organizationId);if(selected.ownership!=='own')throw new Error('Solo propia');for(const o of organizations)o.is_default=o.id===args.organizationId;return null;}
   if(command==='create_organization'){const o={id:crypto.randomUUID(),name:args.name,ownership:'own',company_id:null,revision:1,profile:{...structuredClone(publicPrint.profile),company_name:args.name},is_default:false};o.company_id=o.id;organizations.push(o);records.push({id:o.id,kind:'company',name:args.name,attributes:{},revision:1});return structuredClone(o);}
   if(command==='save_organization'){const o=organizations.find(o=>o.id===args.organizationId);if(o.ownership!=='own')throw new Error('Solo lectura');if(o.revision!==args.revision)throw new Error('Recargá');Object.assign(o,{name:args.name,profile:structuredClone(args.profile),company_id:o.company_id||o.id,revision:o.revision+1});if(!records.some(r=>r.id===o.company_id))records.push({id:o.company_id,kind:'company',name:o.name,attributes:{},revision:1});return structuredClone(o);}
   if(command==='create_project'){const o=organizations.find(o=>o.id===(args.organizationId||organizations.find(x=>x.is_default).id));const p={id:crypto.randomUUID(),name:args.projectName,client_id:args.clientId,currency:'Ars',organization_id:o.id,organization_name:o.name,organization_locked:false,read_only:false,supplier_ids:args.supplierIds||[]};projectList.push(p);return p;}
   if(command==='get_print_profile')return structuredClone(publicPrint);
   if(command==='save_print_profile'){if(args.revision!==publicPrint.revision)throw new Error('Recargá');publicPrint={revision:publicPrint.revision+1,profile:structuredClone(args.profile)};return structuredClone(publicPrint);}
   if(command==='save_export_file'){if(typeof args.openAfter!=='boolean')throw new Error('save_export_file requiere openAfter');return fixture.cancelSave?null:{path:'/elegido/'+args.name,open_error:fixture.readerFails?'No hay lector PDF asociado':null};}
   if(command==='available_release')return fixture.releaseTag ? {tag:fixture.releaseTag} : null;
   if(fixture.aiForms && command === "ai_status") return aiSettings;
   if(fixture.aiForms && command === "ai_local_models") return [{id:"local-test-model",name:"Modelo local de prueba",loaded:true}];
   if(fixture.aiForms && command === "ai_configure") return aiSettings = {configured:true, provider:args.provider, model:args.model};
   if(fixture.aiForms && command === "list_analyses") return [aiLibrary];
   if(fixture.aiForms && command === "assisted_acu_context") return {
    currency:"ARS", lines, resources:resources.map(r=>({...r, price_source:r.price == null ? "sin precio" : "catálogo:prueba"})),
   };
   if(fixture.aiForms && command === "ai_chat") {
    if(fixture.aiRecipeRetry && args.mode === "form_items") {
      const items = Array.from({length:12}, (_,i) => ({description:`Colocar madera en sector ${i+1}`,section:"Carpintería",unit:"m²",quantity:null}));
      return {text:JSON.stringify({items})};
    }
    if(fixture.aiRecipeRetry && args.mode === "form_item_recipes") {
      const {targets,resources} = JSON.parse(args.context);
      if(!recipeTimedOut && targets[0].ref === "P5") {
        recipeTimedOut = true;
        throw new Error("El proveedor agotó el tiempo de espera. Revisá el modelo y la conexión.");
      }
      const wood = resources.find(row => row.description === "Madera");
      return {text:JSON.stringify({recipes:targets.map(row => ({item:row.ref,components:[{resource:wood.ref,quantity:"2",unit:"m"}]}))})};
    }
    const value = {
      form_memory:{memory:"## Alcance\nMontaje del deck y revisión final."},
      form_items:{items:[{description:"Colocación de deck", section:"Deck", unit:"m²", quantity:"12", basis:"Medida informada", analysis:"A1"}]},
      form_plan:{tasks:[{key:"P2", name:"Colocar deck", days:20, after:[]}, {key:"N1",name:"Revisión final",days:1,after:[{key:"P2",kind:"FS",lag:0}]}]},
    }[args.mode];
    return {text:JSON.stringify(value)};
   }
   if(fixture.aiForms && command === "apply_reviewed_budget_batch") {
    for (const row of args.batch.creates) {
      const recipe = args.batch.acus.find(change => change.line_id === row.id);
      const analysis_id = recipe ? aiLibrary.id : null;
      lines.push({...row, analysis_id, unit_cost:recipe ? "200" : row.unit_price, total:recipe ? "2400" : "0"});
    }
    return {created:args.batch.creates.length, composed:args.batch.acus.length};
   }
   if(['preview_pdf','open_release','open_project_link'].includes(command))return null;
   if(command==='open_export_pdf'){if(fixture.readerFails)throw new Error('No hay lector PDF asociado');return null;}
   if(command==='get_budget_presentation')return structuredClone(presentations[args.estimateId]||{revision:0,data:{memory:'',print_options:{}}});
   if(command==='save_budget_presentation'){const old=presentations[args.estimateId]||{revision:0};if(args.revision!==old.revision)throw Error('La presentación cambió');return structuredClone(presentations[args.estimateId]={revision:old.revision+1,data:structuredClone(args.data)});}
   if(command==='get_budget_print_data'){const calculation=calculatePrice(priceDefinition),direct=Number(totals.direct),total=Number(calculation.breakdown.total);let cumulative=0,allocated=0,pct=0;const printLines=lines.map(l=>{const cost=Number(l.total);cumulative+=cost;const next=direct?Math.round(cumulative/direct*total*100)/100:0,sale=next-allocated;allocated=next;const nextPct=total?Math.round(next/total*1000000)/10000:0,incidence=nextPct-pct;pct=nextPct;return{id:l.id,direct_total:l.total,sale_total:String(sale),sale_unit:String(Number(l.quantity)?sale/Number(l.quantity):0),incidence_percent:String(incidence),cumulative_percent:String(nextPct)};});return {document:{title:estimate.title,currency:'Ars',lines:lines.map(l=>({...l,unit_cost_snapshot:l.unit_cost})),sections,assignments:assignments.map(a=>[a.line_id,a.section_id])},estimate,project,client:{id:'client-1',name:'Comitente',cuit:null},profile:structuredClone(organizations.find(o=>o.id===project.organization_id).profile),calculation,lines:printLines,final_total:String(total),unallocated_total:direct?'0':String(total)};}
   if (command === "list_clients") return persons.filter(p=>p.role!=="supplier").map(p=>({id:p.id,name:p.name,cuit:p.cuit}));
   if (command === "list_projects") return projectList;
   if (command === "list_resources") return resources;
   if(command==='import_resources'){const imported=args.rows.map(row=>({id:crypto.randomUUID(),...row,code:row.code||"INS-"+String(resources.length+1).padStart(4,"0"),active:true}));resources.push(...imported);return {created:imported.length,resource_ids:imported.map(r=>r.id)};}
   if(command==='create_resource'){const r={id:'resource-'+(resources.length+1),...args,code:args.code||'INS-'+String(resources.length+1).padStart(4,'0')};resources.push(r);return r;}
   if(command==='list_reminders'){
    window.__reminders ||= JSON.parse(localStorage.getItem('test-reminders')||'null')||structuredClone(fixture.reminders||[]);
    const group=r=>r.completed?2:r.due_date<args.today?1:0;
    const all=window.__reminders.slice().sort((a,b)=>group(a)-group(b)||(group(a)===0?a.due_date.localeCompare(b.due_date):b.due_date.localeCompare(a.due_date))||a.id.localeCompare(b.id));
    const page=Math.min(args.page,Math.max(0,Math.ceil(all.length/20)-1));
    return {items:structuredClone(all.slice(page*20,page*20+20)),page,total:all.length,page_size:20};
   }
   if(command==='save_reminder'){
    if(fixture.reminderSaveFails)throw new Error('No se pudo guardar el recordatorio');
    window.__reminders ||= [];const input=args.reminder,old=window.__reminders.find(r=>r.id===input.id);
    if(old&&old.revision!==input.revision)throw new Error('Actualizá la lista');
    const saved={...input,id:input.id||crypto.randomUUID(),revision:(old?.revision||0)+1,project_name:projectList.find(p=>p.id===input.project_id)?.name||'',person_name:persons.find(p=>p.id===input.person_id)?.name||''};
    if(old)window.__reminders.splice(window.__reminders.indexOf(old),1,saved);else window.__reminders.push(saved);
    localStorage.setItem('test-reminders',JSON.stringify(window.__reminders));return structuredClone(saved);
   }
   if(command==='delete_reminder'){window.__reminders=window.__reminders.filter(r=>r.id!==args.id);localStorage.setItem('test-reminders',JSON.stringify(window.__reminders));return null;}
   if(command==='get_general_calendar')return structuredClone(generalCalendar);
   if(command==='save_general_calendar'){if(args.calendar.revision!==generalCalendar.revision)throw new Error('Recargá');generalCalendar={...structuredClone(args.calendar),revision:generalCalendar.revision+1};return structuredClone(generalCalendar);}
   if(command==='list_index_points')return structuredClone(indexPoints);
   if(command==='save_index_point'){indexPoints.push(structuredClone(args.point));return args.point;}
   if(command==='get_adjustment_agreement')return structuredClone(adjustmentAgreement);
   if(command==='save_adjustment_agreement'){if(estimate.issued)throw new Error('Presupuesto emitido');adjustmentAgreement={definition:structuredClone(args.definition),revision:adjustmentAgreement.revision+1};return structuredClone(adjustmentAgreement);}
   if(command==='certification_overview')return fixture.certificationOverview||[{start:'2026-11-01',cut:'2026-11-13',amount:'200',next_expenses:'0',remainder:'200',index_status:'Sin ajuste',collection_date:'2026-11-16',state:'Previsto'},{start:'2026-11-14',cut:'2026-12-04',amount:'0',next_expenses:'0',remainder:'0',index_status:'Sin ajuste',collection_date:'2026-12-07',state:'Previsto'}];
   if(command==='pending_adjustment_differences')return fixture.pendingDifferences||[];
   if(command==='certificate_index_preview')return fixture.indexPreview||null;
   if(command==='list_site_entries'){const rows=(window.__siteEntries||[]).slice().reverse();return {entries:rows.slice(args.page*30,args.page*30+30),total:rows.length,page:args.page};}
   if(command==='save_site_entry'){window.__siteEntries ||= [];let old=window.__siteEntries.find(r=>r.id===args.id);if(old){if(old.confirmed_at)throw new Error('Confirmado');old.description=args.description;old.revision++;return structuredClone(old);}const r={id:crypto.randomUUID(),project_id:args.projectId,number:'PAR-'+String(window.__siteEntries.length+1).padStart(4,'0'),created_at:new Date().toISOString(),confirmed_at:null,description:args.description,revision:1};window.__siteEntries.push(r);return structuredClone(r);}
   if(command==='confirm_site_entry'){const r=window.__siteEntries.find(r=>r.id===args.id);r.confirmed_at=new Date().toISOString();r.revision++;return structuredClone(r);}
   if(command==='print_site_entries')return (window.__siteEntries||[]).filter(r=>r.confirmed_at);
   if(command==='list_supplier_movements')return [];
   if(command==='record_supplier_movement'){const m=args.movement,o=window.__supplierOrders?.find(o=>o.document.id===m.order_id);if(o&&m.kind==='request'){for(const l of o.lines)l.requested=String(Number(l.requested||0)+Number(m.quantities[l.source_id]||0));o.revision++;}return structuredClone(m);}
   if(command==='open_operation_file')return null;
   if(command==='list_supplier_orders')return (window.__supplierOrders||[]).filter(o=>(args.kind==='material')===(o.document.kind==='purchase_order'));
   if(command==='list_quote_responses')return structuredClone((window.__responses||[]).filter(r=>r.request_id===args.requestId&&!(window.__hiddenResponses||[]).includes(r.id)));
   if(command==='get_editable_quotation_request')return {request:structuredClone(window.__quotationRequests.find(r=>r.id===args.id)),revision:window.__requestRevisions?.[args.id]||0};
   if(command==='update_quotation_request'){window.__requestRevisions ||= {};const revision=(window.__requestRevisions[args.request.id]||0)+1;window.__requestRevisions[args.request.id]=revision;window.__quotationRequests[window.__quotationRequests.findIndex(r=>r.id===args.request.id)]=structuredClone(args.request);for(const r of window.__responses||[]){if(r.request_id===args.request.id)r.prices=args.request.items.map(i=>r.prices.find(p=>p.row_id===i.id)||{row_id:i.id,unit_price:null,notes:''});}return {request:args.request,revision};}
   if(command==='hide_quote_response'){window.__hiddenResponses ||= [];window.__hiddenResponses.push(args.id);window.__responses.find(r=>r.id===args.id).revision++;return null;}
   if(command==='add_quote_supplier'){window.__responses ||= [];const old=window.__responses.find(r=>r.request_id===args.requestId&&r.supplier_id===args.supplierId);if(old){window.__hiddenResponses=(window.__hiddenResponses||[]).filter(id=>id!==old.id);old.revision++;return structuredClone(old);}const request=window.__quotationRequests.find(r=>r.id===args.requestId),r={id:crypto.randomUUID(),request_id:args.requestId,supplier_id:args.supplierId,revision:1,reference:'',terms:'',prices:request.items.map(i=>({row_id:i.id,unit_price:null,notes:''}))};window.__responses.push(r);return structuredClone(r);}
   if(command==='save_quote_response'){window.__responses ||= [];const r={...structuredClone(args.response),revision:args.response.revision+1},i=window.__responses.findIndex(p=>p.id===r.id);if(i<0)window.__responses.push(r);else window.__responses[i]=r;return structuredClone(r);}
   if(command==='list_quote_files')return structuredClone(window.__quoteFiles||[]);
   if(command==='attach_quote_file'){window.__quoteFiles ||= [];window.__quoteFiles.push({id:crypto.randomUUID(),response_id:args.responseId,name:args.name,bytes:args.content.length});return window.__quoteFiles.at(-1).id;}
   if(command==='award_balances'){const r=(window.__quotationRequests||[]).find(r=>r.id===args.requestId);return (r?.items||[]).map(i=>({row_id:i.id,quantity:i.quantity}));}
   if(command==='award_quotation'){const r=window.__quotationRequests.find(r=>r.id===args.requestId),response=window.__responses.find(p=>p.id===args.choices[0].response_id),items=args.choices.map(c=>{const row=r.items.find(i=>i.id===c.row_id);return {source_id:row.source_id,description:row.description,quantity:c.quantity,unit_price:response.prices.find(p=>p.row_id===row.id).unit_price,received:'0',remaining:c.quantity};}),doc={id:crypto.randomUUID(),kind:r.kind==='material'?'purchase_order':'subcontract',number:'PED-0001',project_id:r.project_id,estimate_id:r.estimate_id,partner_id:response.supplier_id,currency:r.currency,amount:String(items.reduce((s,l)=>s+Number(l.quantity)*Number(l.unit_price),0)),date:r.date,due_date:args.dueDate,lines:items.map(l=>({...l,resource_id:r.kind==='material'?l.source_id:null,line_id:r.kind==='work'?l.source_id:null}))};window.__supplierOrders ||= [];window.__supplierOrders.push({document:doc,lines:items,paid:'0',pending_payment:doc.amount,payment_state:'Pendiente',delivery_state:'Solicitado',editable:true,revision:0,supplier_credit:'0',files:[]});operations.push(doc);return [doc];}
   if(command==='receive_material_order'||command==='receive_material_order_with_proof'){const o=window.__supplierOrders.find(o=>o.document.id===args.orderId);for(const l of o.lines){l.received=String(Number(l.received)+Number(args.quantities[l.source_id]||0));l.remaining=String(Number(l.quantity)-Number(l.received));l.vendor_stock=String(Math.max(0,Number(l.vendor_stock||0)-Number(args.quantities[l.source_id]||0)));l.requested=String(Math.max(0,Number(l.requested||0)-Number(args.quantities[l.source_id]||0)));}o.delivery_state=o.lines.every(l=>l.remaining==='0')?'Completa':'Parcial';return {};}
   if(command==='list_certificate_drafts')return structuredClone(window.__certDrafts||[]);
   if(command==='available_progress')return fixture.availableProgress||[];
   if(command==='list_quotation_requests')return structuredClone(window.__quotationRequests||[]);
   if(command==='open_certificate_draft'||command==='open_next_client_certificate'){if(command==='open_next_client_certificate')args={...args,start:'2026-11-01',end:'2026-11-13',contractId:null};window.__certDrafts ||= [];let d=window.__certDrafts.find(d=>!d.issued_id&&d.operation.reference_id===(args.contractId||null));if(!d){d={id:crypto.randomUUID(),project_id:project.id,estimate_id:estimate.id,revision:0,kind:args.contractId?'subcertificate':'certificate',issued_id:null,progress:lines.map(l=>({line_id:l.id,accumulated_percent:'0',use_approved:true})),operation:{id:crypto.randomUUID(),project_id:project.id,estimate_id:estimate.id,kind:args.contractId?'subcertificate':'certificate',reference_id:args.contractId||null,date:args.end,period_start:args.start,period_end:args.end,due_date:args.end,currency:'ARS',lines:[],extras:[],reconcile_ids:[],notes:'',amount:'0',calculated:{}}};window.__certDrafts.push(d);}return structuredClone(d);}
   if(command==='save_certificate_draft'){const d=structuredClone(args.draft);d.revision++;d.operation.lines=d.progress.filter(p=>Number(p.accumulated_percent)>0).map(p=>{const l=lines.find(l=>l.id===p.line_id);return {line_id:l.id,description:l.description,quantity:p.accumulated_quantity ?? String(Number(l.quantity)*Number(p.accumulated_percent)/100),unit_price:l.unit_cost};});window.__certDrafts[window.__certDrafts.findIndex(x=>x.id===d.id)]=d;return structuredClone(d);}
   if(['preview_certificate_draft','certificate_editor_sheet','calculate_certificate_preview','issued_certificate_sheet'].includes(command)){const d=command==='calculate_certificate_preview'?args.draft:command==='issued_certificate_sheet'?window.__certDrafts.find(d=>d.issued_id===args.id):window.__certDrafts.find(d=>d.id===args.id),o=structuredClone(d.operation);if(command==='calculate_certificate_preview')o.lines=d.progress.map(p=>({line_id:p.line_id,quantity:p.accumulated_quantity ?? String(Number(lines.find(l=>l.id===p.line_id).quantity)*Number(p.accumulated_percent)/100),unit_price:lines.find(l=>l.id===p.line_id).unit_cost}));o.amount=String(o.lines.reduce((n,l)=>n+Number(l.quantity)*Number(l.unit_price),0)+o.extras.reduce((n,x)=>n+Number(x.amount),0));o.calculated={base_work:o.amount};if(fixture.signedZeroAdvance){o.advance="-0.0000";o.advance_before_index=true;}return {preliminary:command!=='issued_certificate_sheet',project_name:project.name,budget_title:estimate.title,client_name:'Comitente',profile:{company_name:'Empresa',logo_png:[]},operation:o,total_base:'200',physical_percent:'50',rows:lines.map(l=>{const p=d.progress.find(p=>p.line_id===l.id);return{line_id:l.id,item:'01',section:'',description:l.description,unit:l.unit,quantity:l.quantity,unit_price:l.unit_cost,previous:'0',current:'1',accumulated:'1',remaining:'1',previous_percent:'0',current_percent:p?.accumulated_percent||'0',accumulated_percent:p?.accumulated_percent||'0',remaining_percent:String(100-Number(p?.accumulated_percent||0)),period_amount:String(Number(l.quantity)*Number(l.unit_cost)*Number(p?.accumulated_percent||0)/100),contract_total:'200',incidence:'100'};})};}
   if(command==='issue_certificate_draft'){const d=window.__certDrafts.find(d=>d.id===args.id);d.operation.number='CERT-0001';d.operation.date=args.date;d.issued_id=d.operation.id;operations.push(structuredClone(d.operation));return structuredClone(d.operation);}
   if(command==='create_quotation_request'){const r={...structuredClone(args.request),number:'SOL-0001',profile:{company_name:'Empresa',logo_png:[]},project_name:project.name};window.__quotationRequests ||= [];window.__quotationRequests.push(r);return structuredClone(r);}
   if(command==='list_operations')return operations;
   if(command==='list_warehouses')return warehouses;
   if(command==='create_warehouse'){warehouses.push(args.warehouse);return args.warehouse;}
   if(command==='stock_balances')return [];
   if(command==='operations_report')return {...operationReport(),...fixture.financialReport,project_id:args.projectId,name:args.projectId===sourceProject.id?sourceProject.name:project.name,estimate_id:args.estimateId};
   if(command==='operations_portfolio')return [operationReport()];
   if(command==='post_operation'||command==='material_payment_with_proof'){if(fixture.homeCashPostFails)throw Error('No se pudo registrar el movimiento');const o={...args.operation,calculated:{}};operations.push(o);return o;}
   if (command === "list_analyses") return fixture.acuPicker ? [{id:"library-acu",code:"ACU-0001",description:"Estructura de prueba",unit:"m³",unit_cost:"350"},{id:"empty-acu",code:"ACU-0002",description:"Vacío",unit:"m²",unit_cost:"0"}] : [];
   if (command === "set_entity_archived" && args.kind === "estimate") {
     archivedEstimateIds.add(args.id);
     return null;
   }
   if (command === "list_project_estimates") {
     if (fixture.noEstimates) return [];
     if (args.projectId === sourceProject.id) return [{ id: 'source-estimate', title: 'Modelo de cómputo', currency: 'ARS', issued: true }];
     const estimates = fixture.context ? [estimate, { ...estimate, id: 'estimate-2', title: 'Alternativa emitida', issued: true }] : [estimate];
     return estimates.filter(budget => !archivedEstimateIds.has(budget.id));
   }
   if(command==='get_estimate_resource_prices')return resourcePrices;
   if(command==='list_budget_templates')return templates;
   if(command==='get_pattern_document')return args.source.template_id?templates.find(t=>t.id===args.source.template_id).document:sourceDocument;
   if(command==='save_budget_pattern'){const template={id:'template-'+(templates.length+1),name:args.name,document:patternPart(args.source.template_id?templates.find(t=>t.id===args.source.template_id).document:sourceDocument,args.selection)};if(!args.includePrices)for(const l of template.document.lines)l.unit_cost_snapshot='0';templates.push(template);return template;}
   if(command==='apply_budget_pattern'){const d=patternPart(args.source.template_id?templates.find(t=>t.id===args.source.template_id).document:sourceDocument,args.selection),mapping=new Map(d.sections.map(r=>[r.id,'new-'+r.id+'-'+calls.length])),ids=[];for(const r of d.sections)sections.push({...r,id:mapping.get(r.id),parent_id:r.parent_id?mapping.get(r.parent_id):args.parentId});for(const l of d.lines){const id='new-'+l.id+'-'+calls.length,price=args.includePrices?l.unit_cost_snapshot:'0';lines.push({id,description:l.description,unit:l.unit,quantity:l.quantity,unit_cost:price,total:String(Number(price)*Number(l.quantity)),analysis_id:null});ids.push(id);const assignment=d.assignments.find(([line])=>line===l.id);if(assignment)assignments.push({line_id:id,section_id:mapping.get(assignment[1])});}return {line_ids:ids,section_ids:[...mapping.values()],takeoff_count:d.takeoffs.length};}
   if (command === "list_estimate_lines") return fixture.context&&args.estimateId==='source-estimate'?[{...line,id:'other-line',description:'Partida obra modelo',total:'900'}]:lines;

   if(command==='p2p_projects')return sharedStatus.subscriptions.map(s=>({...s,received_at:s.last_sync,organization_name:sharedDoc.organization.name,client_name:sharedDoc.client.name,currency:sharedDoc.project.currency}));
   if(command==='p2p_set_permissions'){Object.assign(sharedStatus.shares.find(s=>s.id===args.id), {permissions:args.permissions, editors:args.editors});return structuredClone(sharedStatus);}
   if(command==='p2p_status')return structuredClone(sharedStatus);
   if(command==='p2p_enable'){sharedStatus.enabled=args.enabled;sharedStatus.lan_only=args.lanOnly;return structuredClone(sharedStatus);}
   if(command==='p2p_invite'){sharedStatus.enabled=true;sharedStatus.shares.push({id:'share-1',project_id:args.projectId,label:args.label,peer:null,revoked:false,last_seen:null,permissions:args.permissions,editors:args.editors});return {invitation:'cpobras1:invitacion-de-prueba'};}
   if(command==='p2p_join'){
    if(args.invitation==='invalida')throw new Error('Invitación inválida');
    sharedStatus.enabled=true;sharedStatus.subscriptions.push({id:'received-1',name:sharedDoc.project.name,owner:'maria-key',project_id:project.id,editors:fixture.remoteEditors,last_sync:1794056400,last_checked:1794056400,error:null,revoked:false,has_snapshot:true});return structuredClone(sharedStatus);
   }
   if(command==='p2p_sync'){if(fixture.p2pOffline)sharedStatus.subscriptions.forEach(s=>s.error='El propietario no está disponible. Se conserva la última copia recibida');return structuredClone(sharedStatus);}
   if (command === 'p2p_live' && fixture.remoteEditors) {
     if (window.ownerOffline) throw new Error('Sin conexión');
     const request = args.request;
     let result;
     if (request.action === 'apply' && request.lease === 'granted') {
       const { command, args: edit } = request;
       if (command === 'update_project') sharedDoc.project.name = edit.projectName;
       if (command === 'calculate_certificate_preview')
         result = {preliminary:true, operation:edit.draft.operation, rows:[]};
       if (command === 'save_certificate_draft') {
         result = {...structuredClone(edit.draft), revision:edit.draft.revision+1};
         sharedDoc.budgets[0].certificate_drafts = [result];
       }
       if (command === 'save_project_profile') {
         sharedDoc.project.name = edit.name;
         result = {
           id: 'profile', project_id: edit.projectId, kind: 'project_profile', name: edit.name,
           attributes: {...sharedDoc.records[0]?.attributes, ...edit.attributes}, revision: edit.revision + 1,
         };
         sharedDoc.records = [result];
       }
       if (command === 'save_project_plan')
         result = sharedDoc.planning = { plan: edit.plan, revision: edit.revision + 1 };
       if (command === 'save_site_entry') {
         result = { id: 'draft', number: 'PAR-0001', description: edit.description, revision: edit.revision + 1 };
         sharedDoc.site_book = [result];
       }
       if (command === 'save_price_definition')
         result = sharedDoc.budgets[0].pricing = {
           definition: edit.definition, revision: edit.revision + 1,
           direct: totals.direct, calculation: calculatePrice(edit.definition),
         };
     }
     return {
       active: true, editors: fixture.remoteEditors, participants: ['María'], locks: [], result,
       revision: sharedDoc.project.name, lease: request.action === 'acquire' ? 'granted' : undefined,
     };
   }
   if(command==='p2p_read')return {data:structuredClone(sharedDoc),editors:fixture.remoteEditors,revision:sharedDoc.project.name,received_at:1794056400,owner:'maria-key',read_only:true,revoked:false,error:sharedStatus.subscriptions[0]?.error||null};
   if(command==='p2p_revoke'){sharedStatus.shares.find(s=>s.id===args.id).revoked=true;return structuredClone(sharedStatus);}
   if(command==='p2p_forget'){sharedStatus.subscriptions=sharedStatus.subscriptions.filter(s=>s.id!==args.id);return structuredClone(sharedStatus);}
   if(command==='get_backup_settings')return structuredClone(backupSettings);
   if(command==='save_backup_settings'){
    if(!args.settings.directory.startsWith('/'))throw new Error('Elegí una ruta absoluta');
    backupSettings={...backupSettings,...args.settings};return structuredClone(backupSettings);
   }
   if(command==='list_backups'){if(fixture.unavailableBackup)throw new Error('Carpeta de respaldo no disponible');return backupCopies;}
   if(command==='create_backup'){
    if(fixture.unavailableBackup)throw new Error('La carpeta de respaldo no está disponible');
    const id=crypto.randomUUID();backupSettings.last_success=1794056400;backupSettings.last_file='cpobras-manual-2026-11-07-'+id+'.sqlite';backupCopies.unshift({id,name:backupSettings.last_file,directory:backupSettings.directory,created_at:1794056400,bytes:1048576});return id;
   }
   if(command==='restore_backup')throw new Error('Restauración de prueba: base activa conservada');
   if(command==='choose_backup_folder')return fixture.cancelFolder?null:'/home/usuario/Nube/Respaldos CPOBRAS';
   if(command==='open_backup_folder'||command==='verify_database')return null;
   if(command==='reopen_estimate'){estimate.issued=false;return null;}
   if(command==='issue_estimate'){estimate.issued=true;return null;}
   if(command==='save_line_as_analysis')return null;
   if(command==='list_measured_lines')return takeoffMeasured?[line.id]:[];
   if(command==='list_takeoffs')return takeoffRows.filter(r=>r.line_id===args.lineId);
   if(command==='delete_takeoff'){takeoffRows.splice(takeoffRows.findIndex(r=>r.id===args.id),1);if(!takeoffRows.length){takeoffMeasured=false;line.quantity='2';line.total='200';totals.direct='200';totals.total='200';}return null;}
   if(command==='get_estimate_metadata')return {created_at:'2026-11-01 10:00:00',issued_at:null};
   if(command==='list_project_attachments')return [];
   if(command==='add_project_attachment'||command==='open_project_attachment'||command==='remove_project_attachment')return null;
   if (command === "list_budget_sections") return sections;
   if (command === "list_line_sections") return assignments;
   if (command === "get_analysis_details") { if(fixture.acuPicker && args.analysisId==='library-acu')return {description:'Estructura de prueba',unit_cost:'350',components:[{resource_id:'resource-1',description:'Acero',unit:'kg',quantity:'3.5',unit_price:'100',total:'350'}]};if(args.analysisId==='empty-acu')return {description:'Vacío',unit_cost:'0',components:[]};return lineDetails[args.analysisId]; }
   if(command==='add_line_from_analysis'){const created={...line,id:'inserted-acu',description:'Estructura de prueba',analysis_id:'library-acu',quantity:args.quantity};lines.push(created);return created;}
   if(command==='move_budget_section'){
    if(estimate.issued)throw Error('Presupuesto emitido');
    const source=sections.find(s=>s.id===args.sectionId),siblings=sections.filter(s=>(s.parent_id||null)===(source.parent_id||null)&&s.id!==source.id).sort((a,b)=>a.position-b.position);
    const index=args.beforeId?siblings.findIndex(s=>s.id===args.beforeId):siblings.length;if(index<0)throw Error('Destino inválido');siblings.splice(index,0,source);siblings.forEach((s,i)=>s.position=i);return null;
   }
   if (command === "move_budget_line"){
    const index=lines.findIndex(row=>row.id===args.lineId),[moving]=lines.splice(index,1);const before=args.beforeId?lines.findIndex(row=>row.id===args.beforeId):lines.length;lines.splice(before,0,moving);
    const assigned=assignments.findIndex(row=>row.line_id===args.lineId);if(assigned>=0)assignments.splice(assigned,1);if(args.sectionId)assignments.push({line_id:args.lineId,section_id:args.sectionId});return null;
   }
   if(command === "delete_estimate_line"){const index=lines.findIndex(row=>row.id===args.lineId);lines.splice(index,1);return null;}
   if(command==='set_line_components_included'){
    if(estimate.issued)throw Error('Presupuesto emitido');
    const l=lines.find(l=>l.id===args.lineId);if(l.analysis_id!==args.analysisId)throw Error('El ACU cambió');
    const original=lineDetails[l.analysis_id],copy=structuredClone(original);copy.components.forEach((c,i)=>{if(args.indices.includes(i))c.included=args.included;c.total=c.included===false?'0':String(Number(c.quantity)*Number(c.unit_price));});copy.unit_cost=String(copy.components.reduce((n,c)=>n+Number(c.total),0));
    l.analysis_id='inclusion-'+calls.length;lineDetails[l.analysis_id]=copy;l.unit_cost=copy.unit_cost;l.total=String(Number(l.quantity)*Number(l.unit_cost));l.has_excluded_components=copy.components.some(c=>c.included===false);totals.direct=String(lines.reduce((n,r)=>n+Number(r.total),0));totals.total=totals.direct;return null;
   }
   if(command==='remove_line_resource'){
    const l=lines.find(l=>l.id===args.lineId),original=lineDetails[l.analysis_id];
    if(original.components[args.componentIndex]?.resource_id!==args.resourceId)throw Error('La composición cambió');
    const components=original.components.filter((_,i)=>i!==args.componentIndex);
    if(components.length){l.analysis_id='removed-'+calls.length;lineDetails[l.analysis_id]={...structuredClone(original),components};}
    else l.analysis_id=null;
    l.unit_cost=String(components.reduce((n,c)=>n+Number(c.total),0));l.total=String(Number(l.quantity)*Number(l.unit_cost));return null;
   }
   if(command === "save_line_resources"){
    const selected=lines.find(row=>row.id===args.lineId);const id="private-"+calls.length;const cost=args.components.reduce((sum,row)=>sum+(row.included===false?0:Number(row.quantity)*Number(row.unitPrice)),0);
    selected.analysis_id=id;selected.unit_cost=String(cost);selected.total=String(cost*Number(selected.quantity));
    for(const row of args.components)resourcePrices[row.resourceId]=row.unitPrice;
    lineDetails[id]={is_line_owned:true,code:"PART",description:selected.description,unit:selected.unit,unit_cost:String(cost),components:args.components.map(row=>({resource_id:row.resourceId,description:resources.find(r=>r.id===row.resourceId)?.description,kind:"material",quantity:row.quantity,unit_price:row.unitPrice,included:row.included!==false,total:row.included===false?"0":String(Number(row.quantity)*Number(row.unitPrice))}))};
    for(const l of lines){const detail=lineDetails[l.analysis_id];if(!detail)continue;for(const c of detail.components){c.unit_price=resourcePrices[c.resource_id];c.total=c.included===false?"0":String(Number(c.quantity)*Number(c.unit_price));}detail.unit_cost=String(detail.components.reduce((n,c)=>n+Number(c.total),0));l.unit_cost=detail.unit_cost;l.total=String(Number(l.quantity)*Number(l.unit_cost));}
    return id;
   }
   if (command === "list_budget_sections" || command === "list_line_sections" || command === "list_backups" || command === "list_budget_templates" || command === "list_plan_revisions" || command === "list_plan_baselines" || command === "list_fx_quotes" || command === "scoped_price_history") return [];
   if (command === "list_management_records") return args.kind==='supplier'?persons.filter(p=>p.role!=='client').map(p=>({id:p.supplier_record_id,kind:'supplier',name:p.name,attributes:{person_id:p.id,person_primary:'true'}})):records.filter(record => record.kind === args.kind && (!args.projectId || record.project_id === args.projectId));
   if (command === "save_management_record") { const record = { ...args.record, revision: args.record.revision + 1 }; const old = records.findIndex(item => item.id === record.id); if (old >= 0) records[old] = record; else records.push(record); if(record.kind==='project_profile'){const project=projectList.find(p=>p.id===record.project_id);if(project)project.name=record.name;} return record; }
   if (command === "list_change_events") return [{ sequence: 1, entity_type: "management_records", entity_id: records[0]?.id, operation: "insert", occurred_at: "2026-11-05 10:00" }];
   if (command === "get_project_plan") return plan;
   if (command === "calculate_schedule") return schedule(args.plan);
   if (command === "save_project_plan") { plan = { project_id: args.projectId, revision: args.revision + 1, plan: args.plan }; return plan; }
   if (command === "get_estimate_pricing") return { general_expenses_percent: "0", financial_expenses_percent: "0", profit_percent: "0", discount_percent: "0", tax_percent: "0" };
   if(command==='get_price_definition'&&fixture.context&&['estimate-2','source-estimate'].includes(args.estimateId)){const direct=args.estimateId==='estimate-2'?'500':'900';return {revision:0,definition:{rows:[]},direct,calculation:{rows:[],breakdown:{...totals,direct,total:direct}},calculation_error:null};}
   if(command==='get_price_definition')return {revision:priceRevision,custom:priceRevision>0,definition:structuredClone(priceDefinition),direct:totals.direct,calculation:calculatePrice(priceDefinition),calculation_error:null};
   if(command==='calculate_price_definition')return calculatePrice(args.definition);
   if(command==='save_price_definition'){if(fixture.priceSaveFails)throw new Error('Disco no disponible');if(estimate.issued)throw new Error('Presupuesto emitido');if(args.revision!==priceRevision)throw new Error('Recargá');priceDefinition=structuredClone(args.definition);priceRevision++;return {revision:priceRevision,calculation:calculatePrice(priceDefinition),direct:totals.direct};}
   if(command==='list_price_templates')return priceTemplates;
   if(command==='save_price_template'){const template={...structuredClone(args),id:crypto.randomUUID()};priceTemplates.push(template);return template;}
   if (command === "priced_estimate_total"&&fixture.context&&['estimate-2','source-estimate'].includes(args.estimateId))return {...totals,direct:args.estimateId==='estimate-2'?'500':'900',total:args.estimateId==='estimate-2'?'500':'900'};
   if (command === "priced_estimate_total") return priceRevision?{...calculatePrice(priceDefinition).breakdown,rows:calculatePrice(priceDefinition).rows}:totals;
   if (command === "export_budget_document") return { format_version: 1, currency: "Ars", title: estimate.title, lines: [{ ...line, estimate_id: estimate.id, position: 0, unit_cost_snapshot: line.unit_cost }], sections: [], assignments: [], rates: {}, takeoffs: [] };
   if (command === "edit_budget_lines") {Object.assign(line,args.changes[0]);return null;}
   if(command === "update_estimate_line"){const selected=lines.find(row=>row.id===args.lineId);Object.assign(selected,{description:args.description,unit:args.unit,quantity:args.quantity,unit_cost:args.unitCost,total:String(Number(args.quantity)*Number(args.unitCost))});return selected;}
   if (command === "set_line_formula") return "5.5";
   if (command === "write_export") return "/data/CPOBRAS/exports/presupuesto." + args.name.split(".").at(-1);
   if (command === "list_price_lists") return [{ id: "list-1", name: "Proveedor", currency: "ARS", zone: "Buenos Aires", valid_from: "2026-11-01" }];
   if (command === "list_nested_analyses") return nested;
   if (command === "save_nested_analysis") { nested.push(args.analysis); return null; }
   if (command === "calculate_nested_cost") return { unit_cost: Object.keys(args.changes).length ? "110" : "100", resource_quantities: { "resource-1": "1" } };
   throw new Error("Comando no previsto en la prueba: " + command);
  } };
 },options);
 await page.goto("/");
 await expect(page.getByText("Obra de prueba", { exact: true }).first()).toBeVisible();
}

test("organizations unify company identity and related establishment directories", async ({ page }) => {
 await bridge(page);await page.getByRole('button',{name:'Organizaciones',exact:true}).click();await page.getByRole('row').filter({hasText:'Mi organización'}).getByRole('button',{name:'Abrir',exact:true}).click();
 await page.getByLabel('Nombre de la organización',{exact:true}).fill('Constructora Sur');await page.getByLabel('Razón social / empresa',{exact:true}).fill('Constructora Sur');await page.getByRole('button',{name:'Guardar organización',exact:true}).click();
 await page.getByRole('button',{name:'Directorios de la organización',exact:true}).click();await page.getByRole('button',{name:'Nuevo registro',exact:true}).click();await page.getByLabel('Nombre',{exact:true}).fill('Sede Buenos Aires');await page.getByLabel('Domicilio',{exact:true}).fill('Av. Central 123');await page.getByRole('button',{name:'Guardar ficha',exact:true}).click();await expect(page.getByRole('cell',{name:'Sede Buenos Aires',exact:true})).toBeVisible();
 const saved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_management_record').at(-1).args.record);expect(saved.company_id).toBe('org-own');expect(saved.attributes.address).toBe('Av. Central 123');
});

test("AI item review preserves finished recipes after a timeout and accepts blank quantities", async ({page}) => {
  await bridge(page,{aiForms:true,aiRecipeRetry:true});
  await page.getByRole("button",{name:"Abrir ›",exact:true}).click();
  await page.getByRole("button",{name:"Proponer partidas con IA",exact:true}).click();
  const dialog = page.locator(".ai-action-dialog");
  await dialog.getByLabel("Descripción o instrucciones").fill("Revestir 12 sectores con madera");
  await dialog.getByRole("button",{name:"Generar propuesta",exact:true}).click();
  await expect(dialog.getByRole("alert")).toContainText("agotó el tiempo");
  await expect(dialog.getByText("Cargar receta propuesta",{exact:true})).toHaveCount(4);
  const all = dialog.getByLabel("Seleccionar todas las partidas");
  const first = dialog.getByLabel("Incluir Colocar madera en sector 1",{exact:true});
  await expect(all).toBeChecked();
  await first.uncheck();
  await expect(all).toBeChecked({indeterminate:true});
  await all.check();
  await all.uncheck();
  await expect(dialog.locator("[data-ai-selection-count]")).toHaveText("0 de 12 partidas seleccionadas");
  await all.check();
  await expect(dialog.getByRole("button",{name:"Incorporar partidas"})).toBeVisible();
  expect(await dialog.locator(".ai-review-scroll").evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  await dialog.getByRole("button",{name:"Preparar ACU pendientes"}).click();
  await expect(dialog.getByText("Cargar receta propuesta",{exact:true})).toHaveCount(12);
  const batches = await page.evaluate(() => window.__calls.filter(call => call.command === "ai_chat" && call.args.mode === "form_item_recipes").map(call => JSON.parse(call.args.context).targets[0].ref));
  expect(batches).toEqual(["P1","P5","P5","P9"]);
  await dialog.getByRole("button",{name:"Incorporar partidas"}).click();
  await expect(dialog).toHaveCount(0);
  const batch = await page.evaluate(() => window.__calls.find(call => call.command === "apply_reviewed_budget_batch").args.batch);
  expect(batch.creates.map(row => row.quantity)).toEqual(Array(12).fill("0"));
  expect(batch.acus).toHaveLength(12);
  expect(batch.acus[0].components[0].expected_resource.price).toBeNull();
});

test("planner saves a task, progress and resource assignment and renders Gantt", async ({ page }) => {
 await bridge(page); await page.getByRole("button", { name: "Abrir ›", exact: true }).first().click(); await page.getByRole("button", { name: "Planificación", exact: true }).click();
 await page.getByRole("button", { name: "Nueva tarea / hito", exact: true }).click();
 await page.getByLabel("Nombre", { exact: true }).fill("Excavación");
 await page.getByLabel("Duración en días laborables (0 = hito)").fill("3");
 await page.getByLabel("Costo previsto (se toma de la partida cuando hay vínculo)").fill("300");
 await expect(page.getByLabel("Avance real %")).not.toBeEditable();
 await page.getByRole("button", { name: "Guardar tarea y recalcular", exact: true }).click();
 await page.getByRole("tab",{name:"Gantt",exact:true}).click();
 await expect(page.locator(".gantt-bar")).toHaveCount(1);
 await expect(page.locator(".gantt-label")).toContainText("Excavación");
 const saved = await page.evaluate(() => window.__calls.filter(call => call.command === "save_project_plan").at(-1).args);
 expect(saved.plan.tasks[0].duration_days).toBe(3); expect(saved.plan.tasks[0].actual_progress).toBe("0");
 await page.locator(".gantt-label").dblclick(); await page.getByText("Cuadrillas, equipos y recursos",{exact:true}).click();await page.getByRole("button", { name: "Asignar recurso", exact: true }).click();
 await page.getByLabel("Unidades por día").fill("2"); await page.getByRole("button", { name: "Guardar tarea y recalcular", exact: true }).click();
 const last = await page.evaluate(() => window.__calls.filter(call => call.command === "save_project_plan").at(-1).args);
 expect(last.plan.tasks[0].assignments[0].units_per_day).toBe("2");
});

test("nested ACU preserves fields when components are added and calculates a scenario", async ({ page }) => {
 await bridge(page); await page.getByRole("button", { name: "ACU", exact: true }).click();
 await page.locator('[data-cost-tools="analyses"] > summary').click();
 await page.getByRole("button", { name: "Nuevo ACU compuesto", exact: true }).click();
 await expect(page.getByLabel("Código", { exact: true })).toHaveAttribute("readonly","");
 await page.getByLabel("Descripción", { exact: true }).fill("Estructura compuesta");
 await page.getByRole("button", { name: "Agregar componente", exact: true }).click();
 await expect(page.getByLabel("Código", { exact: true })).toHaveValue("");
 await page.getByLabel("Consumo o fórmula").fill("largo * ancho");
 await page.getByLabel("Variables (por ejemplo largo=3; ancho=2)").fill("largo=3; ancho=2");
 await page.getByRole("button", { name: "Guardar análisis", exact: true }).click();
 await page.getByRole("button", {name:"Comparar costos",exact:true}).click();
 await page.getByLabel("Variación de precio %").fill("10");
 await page.getByRole("button", { name: "Calcular escenario", exact: true }).click();
 await expect(page.locator(".compare-cards")).toContainText("110,00");
 const saved = await page.evaluate(() => window.__calls.find(call => call.command === "save_nested_analysis").args.analysis);
 expect(saved.components[0].variables).toEqual({ largo: "3", ancho: "2" });
});

test("budget tools submit an atomic bulk edit and generate a PDF", async ({ page }) => {
 await bridge(page); await page.getByRole("button", { name: "Abrir ›", exact: true }).first().click();
 await page.getByRole("button", { name: "Herramientas / exportar", exact: true }).click();
 await expect(page.getByRole("navigation",{name:"Navegación principal"}).getByRole("button",{name:"Presupuesto",exact:true})).toHaveAttribute("aria-current","page");
 await page.getByText("Edición avanzada, intercambio y plantillas",{exact:true}).click();
 const form = page.locator("#budget-bulk-form"); await form.locator('input[name^="description-"]').fill("Hormigón actualizado");
 await form.locator('input[name^="quantity-"]').fill("3.25");
 await page.getByRole("button", { name: "Guardar edición masiva", exact: true }).click();
 const saved = await page.evaluate(() => window.__calls.find(call => call.command === "edit_budget_lines").args);
 expect(saved.changes[0].quantity).toBe("3.25"); expect(saved.order).toHaveLength(1);
 await page.getByRole("combobox", { name: "Formato", exact: true }).selectOption("pdf");
 await page.getByRole("button", { name: "Generar archivo", exact: true }).click();
 await expect(page.getByText("/data/CPOBRAS/exports/presupuesto.pdf", { exact: true })).toBeVisible();
});

test("quick budget exports include all items and the PDF preview can omit amounts", async ({ page }) => {
  await bridge(page, { twoLines: true, sectionDrag: true, issued: true });
  await page.getByRole("button", { name: "Abrir ›", exact: true }).click();
  const toolbar = page.locator(".grid-pane .pane-toolbar");
  await toolbar.getByRole("textbox", { name: "Buscar partida", exact: true }).fill("Hormigón");
  await expect(page.locator(".budget-grid .line-row").filter({ hasText: "Revoque" })).toBeHidden();

  const pdfButton = toolbar.getByRole("button", { name: "Imprimir partidas en PDF", exact: true });
  const dialog = page.getByRole("dialog", { name: "Imprimir partidas en PDF", exact: true });
  const includePrices = dialog.getByRole("checkbox", { name: "Incluir precios e importes", exact: true });
  const priceHeading = dialog.getByRole("columnheader", { name: /^(precio|p\.) unitario$/i });
  const line = dialog.getByRole("row", { name: /Hormigón/ });
  const savedFiles = () => page.evaluate(() => window.__calls.filter(call => call.command === "save_export_file").map(call => call.args));
  const savePdf = dialog.getByRole("button", { name: "Guardar PDF", exact: true });

  await pdfButton.click();
  await expect(includePrices).toBeChecked();
  await expect(priceHeading).toBeVisible();
  await expect(line).toContainText("100,00");
  await expect(dialog.getByRole("rowheader", { name: "Total de partidas" })).toBeVisible();
  await expect(dialog.getByRole("row", { name: /Revoque/ })).toBeVisible();
  await expect(dialog.getByRole("row", { name: /Zapatas/ })).toBeVisible();
  await includePrices.uncheck();
  await expect(priceHeading).toHaveCount(0);
  await expect(dialog.getByRole("rowheader", { name: "Total de partidas" })).toHaveCount(0);
  await expect(line.getByRole("cell", { name: "2", exact: true })).toBeVisible();
  await expect(line).not.toContainText("100,00");
  await savePdf.click();
  await expect.poll(async () => (await savedFiles()).length).toBe(1);
  const [unpriced] = await savedFiles();
  expect(unpriced.name).toMatch(/\.pdf$/);
  expect(unpriced.openAfter).toBe(true);
  const pdf = Buffer.from(unpriced.bytes).toString("latin1");
  expect(pdf.startsWith("%PDF-")).toBe(true);
  expect(pdf).toContain("Revoque");
  expect(pdf).not.toMatch(/(?:100|200),00/);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await pdfButton.click();
  await includePrices.check();
  await savePdf.click();
  await expect.poll(async () => (await savedFiles()).length).toBe(2);
  const [, priced] = await savedFiles();
  expect(Buffer.from(priced.bytes).toString("latin1")).toContain("100,00");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await toolbar.getByRole("button", { name: "Exportar partidas a Excel", exact: true }).click();
  await expect.poll(async () => (await savedFiles()).length).toBe(3);
  const [, , workbook] = await savedFiles();
  expect(workbook.name).toMatch(/\.xlsx$/);
  expect(workbook.openAfter).toBe(false);
  const { parseExcel } = await import("../../src/services/exchange.js");
  const rows = await parseExcel(Uint8Array.from(workbook.bytes));
  expect(rows.find(row => row.includes("Revoque"))).toEqual(expect.arrayContaining(["m³", "2", "100", "200"]));
  expect(rows.some(row => row.includes("Hormigón"))).toBe(true);
  expect(rows.some(row => row.includes("Zapatas"))).toBe(true);
});

test("navigation marks the active section and every section explains its purpose",async({page})=>{
 await bridge(page);
 for(const [label,help]of [["Datos generales","Datos generales"],["Organizaciones","Organizaciones"],["Clientes","Clientes"],["Insumos","Catálogo de insumos"],["ACU","Biblioteca de ACU"]]){
  const tab=page.getByRole('button',{name:label,exact:true}).first();await tab.click();await expect(tab).toHaveAttribute('aria-current','page');await expect(page.getByRole('complementary',{name:'Ayuda: '+help,exact:true})).toBeVisible();
 }
});

test("line handles reorder and move into a section",async({page})=>{
 await bridge(page,{twoLines:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).click();
 const first=page.locator('.line-row').filter({hasText:'Hormigón'}),second=page.locator('.line-row').filter({hasText:'Revoque'});
 await second.locator('.line-drag-handle').dragTo(first,{targetPosition:{x:140,y:2}});
 await expect(page.locator('.line-row .col-desc').first()).toHaveText('Revoque');
 await second.locator('.line-drag-handle').dragTo(page.locator('[data-drop-section]'));
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(row=>row.command==='move_budget_line').at(-1)?.args.sectionId)).toBe('10000000-0000-4000-8000-000000000004');
 await expect(page.getByRole('status')).toContainText('Preliminares');
 await expect(page.locator('.section-row:not(.unassigned) .budget-order-code')).toHaveText('1');
 await expect(page.locator('.line-row').filter({hasText:'Revoque'}).locator('.budget-order-code')).toHaveText('1.1');
 await expect(page.locator('.line-row').filter({hasText:'Hormigón'}).locator('.budget-order-code')).toHaveText('2');
});

test("double click edits a different line and right click opens software actions",async({page})=>{
 await bridge(page,{twoLines:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).click();
 const row=page.locator('.line-row').filter({hasText:'Revoque'});await row.dblclick({position:{x:150,y:12}});
 await expect(page.getByRole('heading',{name:'Editar partida',exact:true})).toBeVisible();
 await page.getByLabel('Descripción',{exact:true}).fill('Revoque fino');await page.getByRole('button',{name:'Guardar',exact:true}).click();
 await expect(page.locator('.line-row')).toContainText(['Hormigón','Revoque fino']);
 await page.locator('.line-row').filter({hasText:'Revoque fino'}).click({button:'right'});
 await expect(page.getByRole('menu',{name:'Acciones de CPOBRAS'})).toBeVisible();await page.getByRole('menuitem',{name:'Asignar / editar insumos',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Agregar insumo a la partida',exact:true})).toBeVisible();
});

test("assigning a catalog resource directly recalculates the selected line",async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).click();
 await page.getByRole('tab',{name:'Insumos',exact:true}).click();await expect(page.getByRole('tab',{name:'Insumos',exact:true})).toHaveAttribute('aria-selected','true');await expect(page.getByRole('button',{name:'＋ Agregar insumo',exact:true})).toHaveCount(0);await page.getByRole('tab',{name:'ACU',exact:true}).click();
 await page.getByRole('button',{name:'＋ Agregar insumo',exact:true}).click();await page.getByRole('combobox',{name:'Buscar insumo 1'}).fill('acero');await page.getByRole('option',{name:'MAT-1 · Acero (kg)'}).click();await expect(page.getByRole('heading',{name:'Agregar insumo a la partida',exact:true})).toBeVisible();
 await page.getByLabel('Consumo por unidad de partida',{exact:true}).fill('2.5');await page.getByRole('button',{name:'Guardar',exact:true}).click();
 await expect(page.locator('.detail-content')).toContainText('Precio calculado por insumos');
 await expect(page.locator('.line-row .partial')).toHaveText('500,00');
 const saved=await page.evaluate(()=>window.__calls.find(row=>row.command==='save_line_resources').args);expect(saved.components[0]).toEqual({resourceId:'resource-1',quantity:'2.5',unitPrice:'100',included:true,dailyOutput:'',pricePending:false});
});

test("issued budgets disable editing, assignment and drag handles",async({page})=>{
 await bridge(page,{issued:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).click();
 await expect(page.locator('.line-drag-handle')).toBeDisabled();
 await page.locator('.line-row').click({button:'right'});await expect(page.getByRole('menuitem',{name:'Asignar / editar insumos',exact:true})).toBeDisabled();
 await page.keyboard.press('Escape');await expect(page.getByRole('menu')).toHaveCount(0);
});

test("backdrop clicks preserve popup drafts and explicit closing confirms discarded edits",async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).click();
 await page.getByRole('button',{name:'＋ Partida',exact:true}).click();
 await page.getByLabel('Descripción',{exact:true}).fill('Trabajo todavía sin guardar');
 await page.locator('.modal-overlay').click({position:{x:5,y:5}});
 await expect(page.getByRole('dialog')).toBeVisible();await expect(page.getByLabel('Descripción',{exact:true})).toHaveValue('Trabajo todavía sin guardar');
 page.once('dialog',async dialog=>{expect(dialog.message()).toContain('cambios sin guardar');await dialog.dismiss();});
 await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toBeVisible();await expect(page.getByLabel('Descripción',{exact:true})).toHaveValue('Trabajo todavía sin guardar');
 page.once('dialog',dialog=>dialog.accept());await page.getByRole('dialog').getByRole('button',{name:'Cerrar',exact:true}).last().click();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 expect(await page.evaluate(()=>window.__calls.some(row=>row.command==='add_estimate_line'))).toBe(false);
});

test('fuzzy resource search creates a resource in a child popup and preserves composition',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).click();await page.getByRole('tab',{name:'ACU',exact:true}).click();await page.getByRole('button',{name:'＋ Agregar insumo',exact:true}).click();await page.getByRole('combobox',{name:'Buscar insumo 1'}).fill('acero');await page.getByRole('option',{name:'MAT-1 · Acero (kg)'}).click();
 await expect(page.getByRole('combobox',{name:'Buscar insumo 1'})).toHaveAttribute('aria-expanded','false');
 await page.getByLabel('Consumo por unidad de partida',{exact:true}).fill('3');await page.getByRole('button',{name:'Guardar',exact:true}).click();
 await page.getByRole('button',{name:'＋ Agregar insumo',exact:true}).click();
 const search=page.getByRole('combobox',{name:'Buscar insumo 1'});await search.fill('acreo');await expect(page.getByRole('option',{name:'MAT-1 · Acero (kg)'})).toBeVisible();
 await search.fill('Cemento especial');await page.getByRole('option',{name:'＋ Agregar «Cemento especial»'}).click();
 const child=page.getByRole('dialog',{name:'Crear insumo sin salir'});await expect(child.getByLabel('Código',{exact:true})).toHaveAttribute('readonly','');await child.getByLabel('Precio inicial ARS',{exact:true}).fill('250');
 await page.locator('.quick-resource-overlay').click({position:{x:2,y:2}});await expect(child).toBeVisible();
 page.once('dialog',d=>d.dismiss());await page.keyboard.press('Escape');await expect(child).toBeVisible();
 await child.getByRole('button',{name:'Guardar y seleccionar',exact:true}).click();await expect(child).toHaveCount(0);await expect(search).toHaveValue('INS-0002 · Cemento especial (kg)');
 await expect(page.locator('.component-row')).toHaveCount(1);await page.getByRole('button',{name:'Guardar',exact:true}).click();const saved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_line_resources').at(-1).args);expect(saved.components[1].resourceId).toBe('resource-2');expect(saved.components[1].unitPrice).toBe('250');expect(saved.components[0].quantity).toBe('3');
});

test('materials view replaces generic document forms with guided requests and stock declaration',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await expect(page.getByRole('button',{name:'Materiales y Acopio',exact:true})).toBeVisible();await expect(page.getByLabel('Tipo de documento',{exact:true})).toHaveCount(0);await expect(page.getByText('Necesidades de materiales según ACU',{exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Declarar acopio existente',exact:true}).click();await expect(page.getByLabel('Número / referencia',{exact:true})).toHaveAttribute('readonly','');
});

test('production, certification, finances and dashboard screens expose their workflows',async({page})=>{
 await bridge(page,{issued:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();
 await page.getByRole('button',{name:'Libro de obra',exact:true}).click();await page.getByLabel('Descripción del parte',{exact:true}).fill('Se completó el replanteo');await page.getByRole('button',{name:'Guardar borrador',exact:true}).click();
 await page.getByRole('button',{name:'Certificaciones',exact:true}).click();await page.getByRole('button',{name:'Modificar avances',exact:true}).click();await page.getByLabel('Avance acumulado Hormigón',{exact:true}).fill('50');page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Emitir certificado aprobado',exact:true}).click();await expect(page.getByRole('button',{name:'Ver PDF',exact:true}).first()).toBeVisible();
 await page.getByRole('button',{name:'Finanzas',exact:true}).click();await page.getByLabel('Número / referencia',{exact:true}).fill('FAC-001');await page.getByLabel('Importe',{exact:true}).fill('500');await page.getByRole('combobox',{name:'Contraparte',exact:true}).selectOption('supplier-1');await page.getByRole('button',{name:'Registrar factura por pagar',exact:true}).click();await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Tablero',exact:true}).click();await expect(page.getByRole('columnheader',{name:'Resultado esperado',exact:true})).toBeVisible();await page.getByRole('combobox',{name:'Contenido del informe',exact:true}).selectOption('summary');await page.getByRole('button',{name:'Informe PDF',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Guardado en'})).toBeVisible();
 const kinds=await page.evaluate(()=>window.__calls.filter(c=>c.command==='post_operation').map(c=>c.args.operation.kind));expect(kinds).toEqual(['payable']);expect(await page.evaluate(()=>window.__calls.some(c=>c.command==='issue_certificate_draft'))).toBe(true);
});

test('operational drafts survive rejected navigation and are cleared only after explicit discard',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await page.getByRole('button',{name:'Finanzas',exact:true}).click();await page.getByLabel('Número / referencia',{exact:true}).fill('BORRADOR');
 page.once('dialog',d=>d.dismiss());await page.getByRole('button',{name:'← Inicio',exact:true}).click();await expect(page.getByLabel('Número / referencia',{exact:true})).toHaveValue('BORRADOR');
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'← Inicio',exact:true}).click();await page.getByRole('button',{name:'Insumos',exact:true}).click();await expect(page.getByRole('heading',{name:'Biblioteca de insumos',exact:true})).toBeVisible();await page.getByRole('button',{name:'Inicio / Obras',exact:true}).click();await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await expect(page.getByLabel('Número / referencia',{exact:true})).toHaveValue('');await expect(page.getByRole('heading',{name:'Factura por pagar',exact:true})).toBeVisible();
});

test('double clicking one component opens only that item and preserves the rest on save',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).click();await page.getByRole('tab',{name:'ACU',exact:true}).click();await page.getByRole('button',{name:'＋ Agregar insumo',exact:true}).click();await page.getByRole('combobox',{name:'Buscar insumo 1'}).fill('acero');await page.getByRole('option',{name:'MAT-1 · Acero (kg)'}).click();await page.getByRole('button',{name:'Guardar',exact:true}).click();
 await page.getByRole('button',{name:'＋ Agregar insumo',exact:true}).click();const search=page.getByRole('combobox',{name:'Buscar insumo 1'});await search.fill('Otro');await page.getByRole('option',{name:'＋ Agregar «Otro»'}).click();const child=page.getByRole('dialog',{name:'Crear insumo sin salir'});await child.getByLabel('Precio inicial ARS').fill('200');await child.getByRole('button',{name:'Guardar y seleccionar'}).click();await page.getByLabel('Consumo por unidad de partida',{exact:true}).fill('2');await page.getByRole('button',{name:'Guardar',exact:true}).click();
 await page.locator('.line-resource-row').filter({hasText:'Acero'}).dblclick();await expect(page.getByRole('heading',{name:'Editar insumo de la partida'})).toBeVisible();await page.screenshot({path:test.info().outputPath('cpobras-single-component.png')});await expect(page.locator('.component-row')).toHaveCount(1);await expect(page.getByRole('listbox')).toHaveCount(0);await page.getByLabel('Consumo por unidad de partida',{exact:true}).fill('3');await page.getByRole('button',{name:'Guardar',exact:true}).click();
 const saved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_line_resources').at(-1).args);expect(saved.components.map(c=>c.quantity)).toEqual(['3','2']);await expect(page.locator('.line-resource-row')).toHaveCount(2);await expect(page.locator('.line-row .partial')).toHaveText('1.400,00');
});

test('units support searching and creating within quick resource creation without losing either parent',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).click();await page.getByRole('button',{name:'＋ Agregar insumo',exact:true}).click();await page.getByLabel('Consumo por unidad de partida',{exact:true}).fill('4');const search=page.getByRole('combobox',{name:'Buscar insumo 1'});await search.fill('Pintura');await page.getByRole('option',{name:'＋ Agregar «Pintura»'}).click();const resource=page.getByRole('dialog',{name:'Crear insumo sin salir'});await resource.getByLabel('Precio inicial ARS').fill('350');const unit=resource.getByRole('combobox',{name:'Unidad',exact:true});await expect(unit).toHaveAttribute('aria-expanded','false');await unit.fill('kilo');await page.getByRole('option',{name:'kg · Kilogramo'}).click();await expect(unit).toHaveValue('kg');
 await unit.fill('balde');await page.getByRole('option',{name:'＋ Agregar unidad «balde»'}).click();const dialog=page.getByRole('dialog',{name:'Agregar unidad',exact:true});await dialog.getByLabel('Nombre de la unidad').fill('Balde de 20 litros');await page.screenshot({path:test.info().outputPath('cpobras-unit-create.png')});await page.locator('.unit-create-overlay').click({position:{x:2,y:2}});await expect(dialog).toBeVisible();page.once('dialog',d=>d.dismiss());await page.keyboard.press('Escape');await expect(dialog).toBeVisible();await dialog.getByRole('button',{name:'Guardar y seleccionar unidad'}).click();await expect(dialog).toHaveCount(0);await expect(unit).toHaveValue('balde');await expect(resource.getByLabel('Precio inicial ARS')).toHaveValue('350');await resource.getByRole('button',{name:'Guardar y seleccionar',exact:true}).click();await expect(page.getByLabel('Consumo por unidad de partida',{exact:true})).toHaveValue('4');await page.getByRole('button',{name:'Guardar',exact:true}).click();
 const calls=await page.evaluate(()=>window.__calls);expect(calls.find(c=>c.command==='create_resource').args.unit).toBe('balde');expect(calls.find(c=>c.command==='save_management_record').args.record.attributes.symbol).toBe('balde');
});

test('resource and unit dropdowns close on selection or an outside click without closing popups',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).click();await page.getByRole('button',{name:'＋ Agregar insumo',exact:true}).click();const search=page.getByRole('combobox',{name:'Buscar insumo 1'});await search.fill('acero');await expect(search).toHaveAttribute('aria-expanded','true');await page.getByRole('heading',{name:'Agregar insumo a la partida'}).click();await expect(search).toHaveAttribute('aria-expanded','false');await expect(page.getByRole('dialog')).toBeVisible();await expect(search).toHaveValue('acero');
 await search.click();await expect(search).toHaveAttribute('aria-expanded','true');await search.click();await expect(search).toHaveAttribute('aria-expanded','false');await search.click();await page.getByRole('option',{name:'MAT-1 · Acero (kg)'}).click();await expect(search).toHaveAttribute('aria-expanded','false');await expect(search).toHaveValue('MAT-1 · Acero (kg)');
 await search.fill('Pintura');await page.getByRole('option',{name:'＋ Agregar «Pintura»'}).click();const child=page.getByRole('dialog',{name:'Crear insumo sin salir'}),unit=child.getByRole('combobox',{name:'Unidad',exact:true});await unit.fill('kilo');await expect(unit).toHaveAttribute('aria-expanded','true');await child.getByRole('heading',{name:'Nuevo insumo'}).click();await expect(unit).toHaveAttribute('aria-expanded','false');await expect(unit).toHaveValue('kilo');await expect(child).toBeVisible();await unit.click();await page.getByRole('option',{name:'kg · Kilogramo'}).click();await expect(unit).toHaveAttribute('aria-expanded','false');await expect(unit).toHaveValue('kg');
 await unit.click();await page.locator('.quick-resource-overlay').click({position:{x:2,y:2}});await expect(unit).toHaveAttribute('aria-expanded','false');await expect(child).toBeVisible();
});

test('deleting a line with assigned resources removes its composition from the view and keeps the catalog',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).click();await page.getByRole('tab',{name:'ACU',exact:true}).click();await page.getByRole('button',{name:'＋ Agregar insumo',exact:true}).click();await page.getByRole('combobox',{name:'Buscar insumo 1'}).fill('acero');await page.getByRole('option',{name:'MAT-1 · Acero (kg)'}).click();await page.getByRole('button',{name:'Guardar',exact:true}).click();await expect(page.locator('.line-resource-row')).toHaveCount(1);page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Eliminar partida',exact:true}).click();await expect(page.locator('.line-row')).toHaveCount(0);await expect(page.locator('.line-resource-row')).toHaveCount(0);await page.getByRole('button',{name:'← Inicio',exact:true}).click();await page.getByRole('button',{name:'Insumos',exact:true}).click();await expect(page.getByRole('cell',{name:'Acero',exact:true})).toBeVisible();
});

test('patterns select rubros or individual lines in a tree and append quantities without duplicating selection',async({page})=>{
 await bridge(page,{patterns:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Patrones de cómputo',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Patrones de cómputo',exact:true});await expect(dialog.getByRole('combobox',{name:'Obra de origen',exact:true})).toHaveValue('source-project');await page.getByRole('checkbox',{name:'Rubro Estructura modelo',exact:true}).check();await expect(page.getByRole('checkbox',{name:'Partida Columna modelo'})).toBeChecked();await expect(page.getByRole('checkbox',{name:'Partida Muro modelo'})).toBeChecked();await expect(page.getByRole('checkbox',{name:'Partida Pintura modelo'})).not.toBeChecked();
 await page.getByRole('checkbox',{name:'Partida Muro modelo'}).uncheck();await expect(page.getByRole('checkbox',{name:'Rubro Estructura modelo',exact:true})).toBeChecked({indeterminate:true});await page.getByLabel('Nombre del patrón',{exact:true}).fill('Columna típica');await page.getByRole('button',{name:'Guardar selección como patrón',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Patrón guardado'})).toBeVisible();await expect(page.locator('.line-row')).toHaveCount(1);
 await page.getByRole('checkbox',{name:'Rubro Estructura modelo',exact:true}).check();await page.screenshot({path:test.info().outputPath('cpobras-pattern-preview.png')});await page.locator('.patterns-overlay').click({position:{x:2,y:2}});await expect(dialog).toBeVisible();page.once('dialog',d=>d.dismiss());await page.keyboard.press('Escape');await expect(dialog).toBeVisible();await page.getByRole('button',{name:'Incorporar selección',exact:true}).click();await expect(dialog).toHaveCount(0);await expect(page.locator('.line-row')).toHaveCount(3);await expect(page.locator('.line-row').filter({hasText:'Columna modelo'}).locator('.partial')).toHaveText('0,00');await expect(page.locator('.line-row').filter({hasText:'Muro modelo'})).toContainText('6');const call=await page.evaluate(()=>window.__calls.find(c=>c.command==='apply_budget_pattern').args);expect(call.includePrices).toBe(false);expect(call.source.estimate_id).toBe('source-estimate');
});

test('saved computation patterns can be selected and incorporated with prices',async({page})=>{
 await bridge(page,{patterns:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Patrones de cómputo',exact:true}).click();await page.getByRole('checkbox',{name:'Partida Muro modelo'}).check();await page.getByLabel('Nombre del patrón',{exact:true}).fill('Muro típico');await page.getByRole('combobox',{name:'Precios al incorporar',exact:true}).selectOption('true');await page.getByRole('button',{name:'Guardar selección como patrón',exact:true}).click();await page.getByRole('combobox',{name:'Origen del patrón',exact:true}).selectOption('template');await expect(page.getByRole('combobox',{name:'Patrón guardado',exact:true})).toContainText('Muro típico');await page.getByRole('checkbox',{name:'Partida Muro modelo'}).check();await page.getByRole('button',{name:'Incorporar selección',exact:true}).click();await expect(page.locator('.line-row').filter({hasText:'Muro modelo'}).locator('.partial')).toHaveText('120,00');const call=await page.evaluate(()=>window.__calls.find(c=>c.command==='apply_budget_pattern').args);expect(call.includePrices).toBe(true);expect(call.source.template_id).toBe('template-1');
});

test('one resource price is reused and updating it recalculates all lines in the budget',async({page})=>{
 await bridge(page,{twoLines:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).click();await page.getByRole('tab',{name:'ACU',exact:true}).click();await page.getByRole('button',{name:'＋ Agregar insumo',exact:true}).click();await page.getByRole('combobox',{name:'Buscar insumo 1'}).fill('acero');await page.getByRole('option',{name:'MAT-1 · Acero (kg)'}).click();await expect(page.getByRole('combobox',{name:'Buscar insumo 1'})).toHaveValue('MAT-1 · Acero (kg)');await expect(page.locator('[data-resource-unit]')).toHaveText('Unidad: kg');await page.getByLabel('Consumo por unidad de partida',{exact:true}).fill('2');await page.getByRole('button',{name:'Guardar',exact:true}).click();await page.locator('.line-row').filter({hasText:'Revoque'}).click();await page.getByRole('button',{name:'＋ Agregar insumo',exact:true}).click();await page.getByRole('combobox',{name:'Buscar insumo 1'}).fill('acero');await page.getByRole('option',{name:'MAT-1 · Acero (kg)'}).click();await expect(page.getByRole('combobox',{name:'Buscar insumo 1'})).toHaveValue('MAT-1 · Acero (kg)');await expect(page.locator('[data-resource-unit]')).toHaveText('Unidad: kg');await expect(page.getByLabel('Precio unitario ARS',{exact:true})).toHaveValue('100');await page.getByLabel('Consumo por unidad de partida',{exact:true}).fill('3');await page.getByRole('button',{name:'Guardar',exact:true}).click();await page.locator('.line-row').filter({hasText:'Hormigón'}).click();await expect(page.getByRole('columnheader',{name:'UNIDAD',exact:true})).toBeVisible();await expect(page.locator('.line-resource-row .component-unit')).toHaveText('kg');await page.locator('.line-resource-row').dblclick();await expect(page.getByRole('combobox',{name:'Buscar insumo 1'})).toHaveValue('MAT-1 · Acero (kg)');await page.getByLabel('Precio unitario ARS',{exact:true}).fill('120');await page.getByRole('button',{name:'Guardar',exact:true}).click();await expect(page.locator('.line-row').filter({hasText:'Hormigón'}).locator('.partial')).toHaveText('480,00');await expect(page.locator('.line-row').filter({hasText:'Revoque'}).locator('.partial')).toHaveText('720,00');await page.locator('.line-row').filter({hasText:'Revoque'}).click();await page.locator('.line-resource-row').dblclick();await expect(page.getByLabel('Precio unitario ARS',{exact:true})).toHaveValue('120');await expect(page.getByLabel('Consumo por unidad de partida',{exact:true})).toHaveValue('3');
});

test('issued budgets can supply saved patterns while incorporating into them remains disabled',async({page})=>{
 await bridge(page,{patterns:true,issued:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Patrones de cómputo',exact:true}).click();await expect(page.getByRole('button',{name:'Incorporar selección',exact:true})).toBeDisabled();await page.getByRole('checkbox',{name:'Partida Muro modelo'}).check();await page.getByLabel('Nombre del patrón',{exact:true}).fill('Patrón desde emitido');await page.getByRole('button',{name:'Guardar selección como patrón',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Patrón guardado'})).toBeVisible();
});

test('price determination details, modal protection, percentages, saving and export', async({page})=>{
 await page.setViewportSize({width:1600,height:1000});
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Determinación de precio',exact:true}).first().click();
 await expect(page.getByRole('heading',{name:'Determinación de precio',exact:true})).toBeVisible();
 await page.locator('.price-right').getByRole('button',{name:'Con detalle',exact:true}).click();
 await page.getByRole('button',{name:'＋ Grupo',exact:true}).click();await page.getByLabel('Descripción del detalle').fill('Administración');await page.locator('.price-modal button[type=submit]').click();
 await page.getByRole('button',{name:'＋ Ítem',exact:true}).click();await page.getByLabel('Descripción del detalle').fill('Oficina');await page.getByLabel('Grupo del detalle').selectOption({label:'Administración'});await page.getByLabel('Cantidad del detalle').fill('2');await page.getByLabel('Precio del detalle ARS').fill('100');await page.getByLabel('Participación %',{exact:true}).fill('25');
 await page.locator('.price-modal').click({position:{x:3,y:3}});await expect(page.getByLabel('Descripción del detalle')).toHaveValue('Oficina');await page.locator('.price-modal button[type=submit]').click();
 await expect(page.locator('.price-detail-totals')).toContainText('50,00');
 await page.getByLabel('Porcentaje Beneficio',{exact:true}).fill('15');await expect(page.locator('.summary-final')).toContainText('280,00');
 await page.getByLabel('Porcentaje IVA',{exact:true}).fill('21');await expect(page.locator('.summary-final')).toContainText('338,80');
 await page.getByRole('button',{name:'Guardar determinación',exact:true}).click();await expect(page.locator('.price-status')).toContainText('Guardado automáticamente');
 await page.screenshot({path:test.info().outputPath('cpobras-price-determination.png')});
 const saved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_price_definition').at(-1).args);expect(saved.definition.rows.find(r=>r.role==='overhead').items).toHaveLength(2);expect(saved.definition.rows.find(r=>r.role==='overhead').detail_mode).toBe('items');
 await page.getByRole('button',{name:'Guardar plantilla',exact:true}).click();await page.getByLabel('Nombre de plantilla').fill('Modelo oficina');await page.locator('.price-modal button[type=submit]').click();
 await page.getByRole('button',{name:'Exportar',exact:true}).click();await page.getByLabel('Formato de exportación').selectOption('pdf');await page.locator('.price-modal button[type=submit]').click();await expect(page.locator('.price-left')).toContainText('presupuesto.pdf');
 await page.getByRole('button',{name:'← Presupuesto',exact:true}).click();await page.getByRole('tab',{name:'Resumen',exact:true}).click();await expect(page.locator('.summary-final')).toContainText('338,80');
});

test('price determination issued controls are disabled',async({page})=>{
 await bridge(page,{issued:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Determinación de precio',exact:true}).first().click();await expect(page.getByRole('button',{name:'Guardar determinación',exact:true})).toBeDisabled();await expect(page.getByLabel('Tipo de cálculo')).toBeDisabled();await expect(page.getByLabel('Nombre de línea 1')).toBeDisabled();
});

test('price determination modes, ordering, templates and autosaved navigation are explicit',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Determinación de precio',exact:true}).first().click();
 await page.getByLabel('Referencia % del costo directo').fill('10');await expect(page.locator('.summary-final')).toContainText('220,00');
 await page.getByRole('button',{name:'Monto manual',exact:true}).click();await page.getByLabel('Monto manual del concepto').fill('50');await expect(page.locator('.summary-final')).toContainText('250,00');
 await page.getByLabel('Porcentaje Beneficio').fill('10');await expect(page.locator('.summary-final')).toContainText('270,00');
 await page.locator('.price-row').filter({has:page.getByLabel('Porcentaje Beneficio',{exact:true})}).getByRole('button',{name:'% costo directo',exact:true}).click();await page.getByLabel('Tipo de cálculo').selectOption('percent_subtotal');await expect(page.locator('.summary-final')).toContainText('275,00');
 await page.getByRole('button',{name:'Subir Beneficio',exact:true}).click();await expect(page.locator('.summary-final')).toContainText('270,00');
 await page.getByLabel('Activar Gastos generales',{exact:true}).uncheck();await expect(page.locator('.summary-final')).toContainText('220,00');
 await page.getByRole('button',{name:'Guardar plantilla',exact:true}).click();await page.getByLabel('Nombre de plantilla').fill('Orden y modos');await page.locator('.price-modal button[type=submit]').click();
 await page.getByLabel('Activar Gastos generales',{exact:true}).check();await expect(page.locator('.summary-final')).toContainText('270,00');await page.getByLabel('Plantilla de determinación o detalle').selectOption({label:'Determinación · Orden y modos'});
 page.on('dialog',d=>d.accept());await page.getByRole('button',{name:'Cargar plantilla',exact:true}).click();await expect(page.locator('.summary-final')).toContainText('220,00');
 await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await expect(page.getByRole('heading',{name:'Determinación de precio',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Determinación de precio',exact:true}).click();await expect(page.locator('.summary-final')).toContainText('220,00');await page.getByRole('button',{name:'← Presupuesto',exact:true}).click();await expect(page.locator('.total-head')).toContainText('220,00');
});

test('project row actions reveal on hover or keyboard focus and remain visible on touch', async ({ page, browser }) => {
  await bridge(page, { context: true });
  const first = page.getByRole('row').filter({ hasText: 'Obra de prueba' });
  const second = page.getByRole('row').filter({ hasText: 'Obra modelo' });
  const edit = row => row.getByRole('button', { name: 'Editar', exact: true });
  const open = row => row.getByRole('button', { name: 'Abrir ›', exact: true });
  const heading = page.getByRole('heading', { name: 'Obras', exact: true });

  await heading.hover();
  await expect(edit(first)).toHaveCSS('opacity', '0');
  await expect(open(first)).toHaveCSS('opacity', '0');
  const before = await first.boundingBox();
  await first.getByRole('cell', { name: 'Obra de prueba', exact: true }).hover();
  await expect(edit(first)).toHaveCSS('opacity', '1');
  await expect(open(first)).toHaveCSS('opacity', '1');
  await expect(open(second)).toHaveCSS('opacity', '0');
  expect(await first.boundingBox()).toEqual(before);

  await second.getByRole('cell', { name: 'Obra modelo', exact: true }).hover();
  await expect(open(second)).toHaveCSS('opacity', '1');
  await expect(open(first)).toHaveCSS('opacity', '0');
  await heading.hover();
  await expect(open(second)).toHaveCSS('opacity', '0');
  await edit(first).focus();
  await expect(edit(first)).toHaveCSS('opacity', '1');
  await page.keyboard.press('Tab');
  await expect(open(first)).toBeFocused();
  await expect(open(first)).toHaveCSS('opacity', '1');
  await page.keyboard.press('Enter');
  await expect(page.locator('.active-estimate-title')).toHaveText('Presupuesto inicial');

  const nav = page.getByRole('navigation', { name: 'Navegación principal' });
  await nav.getByRole('button', { name: '← Inicio', exact: true }).click();
  await edit(second).click();
  await expect(nav.getByRole('button', { name: 'Proyecto', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('region', { name: 'Tablero general de la obra' })).toContainText('Obra modelo');
  await expect(page.locator('.active-estimate-title')).toHaveCount(0);

  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1280, height: 800 } });
  try {
    const touch = await context.newPage();
    await bridge(touch);
    const row = touch.getByRole('row').filter({ hasText: 'Obra de prueba' });
    await expect(edit(row)).toHaveCSS('opacity', '1');
    await expect(open(row)).toHaveCSS('opacity', '1');
    await open(row).tap();
    await expect(touch.locator('.active-estimate-title')).toHaveText('Presupuesto inicial');
  } finally {
    await context.close();
  }
});

test('opening from home remembers the last budget for each project and Proyecto opens the dashboard', async ({ page }) => {
  await bridge(page, { context: true });
  const openProject = project => page.getByRole('row').filter({ hasText: project })
    .getByRole('button', { name: 'Abrir ›', exact: true });
  const nav = page.getByRole('navigation', { name: 'Navegación principal' });
  const title = page.locator('.active-estimate-title');
  const projectTab = nav.getByRole('button', { name: 'Proyecto', exact: true });

  await openProject('Obra de prueba').click();
  await expect(title).toHaveText('Presupuesto inicial');
  await expect(nav.getByRole('button', { name: 'Presupuesto', exact: true })).toHaveAttribute('aria-current', 'page');
  await projectTab.click();
  await expect(projectTab).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('button', { name: 'Planificación', exact: true })).toHaveCount(0);
  await expect(page.locator('[name=estimate-picker]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Directorios y fichas', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '+ Nuevo presupuesto', exact: true })).toBeVisible();
  await page.locator('.dashboard-budget-list [data-action=manage-dashboard-budget][data-id="estimate-2"]').click();
  await expect(title).toHaveText('Alternativa emitida');
  await nav.getByRole('button', { name: '← Inicio', exact: true }).click();
  await openProject('Obra modelo').click();
  await expect(title).toHaveText('Modelo de cómputo');
  await nav.getByRole('button', { name: 'Gestión de obra', exact: true }).click();
  expect(await page.evaluate(() => window.__calls.filter(call => call.command === 'operations_report').at(-1).args))
    .toMatchObject({ projectId: 'source-project', estimateId: 'source-estimate' });

  await page.reload();
  await openProject('Obra de prueba').click();
  await expect(title).toHaveText('Alternativa emitida');

  await projectTab.click();
  const archivedBudget = page.locator('.dashboard-budget').filter({ hasText: 'Alternativa emitida' });
  await archivedBudget.getByLabel('Opciones de Alternativa emitida').click();
  page.once('dialog', dialog => dialog.accept());
  await archivedBudget.getByRole('button', { name: 'Eliminar presupuesto', exact: true }).click();
  await expect(archivedBudget).toHaveCount(0);
  await nav.getByRole('button', { name: '← Inicio', exact: true }).click();
  await openProject('Obra de prueba').click();
  await expect(title).toHaveText('Presupuesto inicial');
});

test('opening a project without estimates goes to Proyecto', async ({ page }) => {
  await bridge(page, { noEstimates: true });
  await page.getByRole('button', { name: 'Abrir ›', exact: true }).click();
  const nav = page.getByRole('navigation', { name: 'Navegación principal' });
  await expect(nav.getByRole('button', { name: 'Proyecto', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('No hay presupuestos.', { exact: true })).toBeVisible();
  await expect(page.locator('.active-estimate-title')).toHaveCount(0);
});
test('changing budget returns through project and protects pending edits',async({page})=>{
 await bridge(page,{context:true});
 await page.getByRole('row').filter({hasText:'Obra de prueba'}).getByRole('button',{name:'Abrir ›',exact:true}).click();
 await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();
 await page.getByRole('button',{name:'Finanzas',exact:true}).click();
 await page.getByLabel('Número / referencia',{exact:true}).fill('No perder');
 page.once('dialog',d=>d.dismiss());await page.getByRole('button',{name:'Proyecto',exact:true}).click();
 await expect(page.getByLabel('Número / referencia',{exact:true})).toHaveValue('No perder');
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Proyecto',exact:true}).click();
 await page.locator('[data-action=manage-dashboard-budget][data-id="estimate-2"]').click();
 await expect(page.locator('.total-head')).toContainText('500,00');
 await expect(page.locator('.status-pill')).toContainText('Emitido');
 await expect(page.locator('[name=estimate-picker]')).toHaveCount(0);
});

test('the header follows the active budget and truncates long titles within the existing bar', async ({ page }) => {
  await bridge(page, { context: true });
  const header = page.locator('.app-header');
  const title = header.locator('.active-estimate-title');
  const nav = page.getByRole('navigation', { name: 'Navegación principal' });
  const openProject = page.getByRole('row').filter({ hasText: 'Obra de prueba' })
    .getByRole('button', { name: 'Abrir ›', exact: true });
  const budgets = page.locator('.dashboard-budget-list');
  const secondBudget = budgets.locator('[data-action=manage-dashboard-budget][data-id="estimate-2"]');

  await expect(title).toHaveCount(0);
  await openProject.click();
  await expect(title).toHaveText('Presupuesto inicial');
  await expect(header.getByRole('navigation', { name: 'Historial de vistas' })).toBeVisible();
  await expect(header.locator('.context-title')).toContainText('Inicio / Obras›Obra de prueba›Presupuesto inicial›Presupuesto');
  for (const view of ['Determinación de precio', 'Planificación', 'Gestión de obra', 'Presupuesto']) {
    const tab = nav.getByRole('button', { name: view, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-current', 'page');
    await expect(title).toHaveText('Presupuesto inicial');
  }

  await nav.getByRole('button', { name: 'Proyecto', exact: true }).click();
  await expect(title).toHaveCount(0);
  await secondBudget.click();
  await expect(title).toHaveText('Alternativa emitida');

  const renamed = 'Revisión "Norte" & Sur — ' + 'Terminaciones de la ampliación y puesta en servicio '.repeat(4).trim();
  await page.evaluate(newTitle => {
    const tauri = window.__TAURI_INTERNALS__;
    const invoke = tauri.invoke;
    tauri.invoke = async (command, args) => {
      const result = await invoke(command, args);
      return command === 'list_project_estimates'
        ? result.map(estimate => estimate.id === 'estimate-2' ? { ...estimate, title: newTitle } : estimate)
        : result;
    };
  }, renamed);
  await nav.getByRole('button', { name: '← Inicio', exact: true }).click();
  await openProject.click();
  await expect(title).toHaveText(renamed);
  await expect(title).toHaveAttribute('title', renamed);

  for (const width of [1120, 760]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(header.getByRole('combobox', { name: 'Estado del presupuesto' })).toBeVisible();
    await expect(header.locator('.total-head')).toBeVisible();
    const layout = await title.evaluate(node => {
      const bounds = node.getBoundingClientRect();
      const bar = node.closest('.app-header');
      return {
        height: bar.offsetHeight,
        width: bounds.width,
        clipped: node.scrollWidth > node.clientWidth,
        breadcrumbEnd: bar.querySelector('.context-title').getBoundingClientRect().right,
        titleStart: bounds.left,
        titleEnd: bounds.right,
        controlsStart: bar.querySelector('.header-right').getBoundingClientRect().left,
      };
    });
    expect(layout.height).toBe(48);
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.clipped).toBe(true);
    expect(layout.titleStart).toBeGreaterThanOrEqual(layout.breadcrumbEnd);
    expect(layout.titleEnd).toBeLessThanOrEqual(layout.controlsStart);
  }
});

test('home and project use the saved profile name when a legacy project name differs', async ({ page }) => {
  const name = 'Remodelación del departamento norte';
  await bridge(page, { context: true, legacyProfileName: name });
  const row = page.getByRole('row').filter({ hasText: name });
  await expect(row).toBeVisible();
  await expect(page.getByText('Obra modelo', { exact: true })).toHaveCount(0);
  await page.getByPlaceholder('⌕ Buscar...').fill('Departamento norte');
  await expect(row).toBeVisible();
  await expect(page.getByText('Obra de prueba', { exact: true })).toBeHidden();
  await row.getByRole('button', { name: 'Editar', exact: true }).click();
  await expect(page.locator('.card-profile').getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(page.locator('.card-profile')).toContainText('Av. Central 123, Rosario, Santa Fe');
  await expect(page.locator('[data-project-context-name]')).toHaveText(name);
  await page.getByRole('button', { name: 'Editar proyecto', exact: true }).first().click();
  await expect(page.getByLabel('Nombre', { exact: true })).toHaveValue(name);
  await expect(page.locator('[data-project-context-name]')).toHaveText(name);
  await page.getByRole('button', { name: '← Inicio', exact: true }).click();
  await expect(row).toBeVisible();
  const writes = await page.evaluate(() => window.__calls.filter(call =>
    ['update_project', 'save_management_record'].includes(call.command),
  ));
  expect(writes).toEqual([]);
});

test('project profile saves while editing and flushes the latest fields before returning home', async ({ page }) => {
  await bridge(page);
  const openProfile = async (projectName) => {
    await page.getByRole('row').filter({ hasText: projectName }).getByRole('button', { name: 'Editar', exact: true }).click();
    await page.getByRole('button', { name: 'Editar proyecto', exact: true }).first().click();
  };
  const name = page.getByLabel('Nombre', { exact: true });
  const type = page.getByLabel('Tipo de edificio', { exact: true });
  const saveStatus = page.locator('[data-profile-save-status]');
  await openProfile('Obra de prueba');
  await name.fill('Ficha actualizada');
  await expect(saveStatus).toHaveText('Guardado automáticamente');
  await expect(page.getByRole('button', { name: 'Descartar pendientes', exact: true })).toBeHidden();
  await expect(name).toBeFocused();
  await expect(page.locator('[data-project-context-name]')).toHaveText('Ficha actualizada');
  await type.fill('Edificio de viviendas');
  await page.getByRole('button', { name: '← Inicio', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Obras', exact: true })).toBeVisible();
  const saves = await page.evaluate(() => window.__calls.filter(call => call.command === 'save_management_record').map(call => call.args.record));
  expect(saves.map(record => record.revision)).toEqual([0, 1]);
  expect(saves[0].id).toBe(saves[1].id);
  expect(saves[1]).toMatchObject({ name: 'Ficha actualizada', attributes: { building_type: 'Edificio de viviendas' } });
  await openProfile('Ficha actualizada');
  await expect(name).toHaveValue('Ficha actualizada');
  await expect(type).toHaveValue('Edificio de viviendas');
  await page.getByRole('button', { name: '← Tablero de obra', exact: true }).click();
  await page.getByRole('button', { name: 'Cliente y proveedores vinculados', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Editar obra', exact: true });
  await dialog.getByLabel('Nombre de la obra', { exact: true }).fill('Nombre unificado');
  await dialog.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.locator('[data-project-context-name]')).toHaveText('Nombre unificado');
  await expect(page.getByRole('region', { name: 'Tablero general de la obra' })).toContainText('Nombre unificado');
  await page.getByRole('button', { name: 'Editar proyecto', exact: true }).first().click();
  await expect(name).toHaveValue('Nombre unificado');
});

test('a failed project autosave keeps the typed fields and can be retried', async ({ page }) => {
  await bridge(page);
  await page.getByRole('row').filter({ hasText: 'Obra de prueba' }).getByRole('button', { name: 'Editar', exact: true }).click();
  await page.getByRole('button', { name: 'Editar proyecto', exact: true }).first().click();
  await page.evaluate(() => {
    const tauri = window.__TAURI_INTERNALS__;
    const invoke = tauri.invoke;
    window.failProfileSave = true;
    tauri.invoke = async (command, args) => {
      if (command === 'save_management_record' && window.failProfileSave) throw new Error('Disco no disponible');
      return invoke(command, args);
    };
  });
  const name = page.getByLabel('Nombre', { exact: true });
  await name.fill('Ficha por reintentar');
  await expect(page.locator('[data-profile-save-status]')).toContainText('Disco no disponible');
  await page.getByRole('button', { name: '← Inicio', exact: true }).click();
  await expect(name).toHaveValue('Ficha por reintentar');
  await page.evaluate(() => { window.failProfileSave = false; });
  await page.getByRole('button', { name: '← Tablero de obra', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Tablero general de la obra' })).toContainText('Ficha por reintentar');
});

test('global portfolio remains available from home and is separate from an open project',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Cartera de obras',exact:true}).click();await expect(page.getByRole('heading',{name:'Cartera de obras',exact:true})).toBeVisible();await expect(page.getByRole('region',{name:'Contexto de la obra'})).toHaveCount(0);
 await page.getByRole('button',{name:'Informe PDF',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Guardado en'})).toBeVisible();
 await page.getByRole('button',{name:'Inicio / Obras',exact:true}).click();await page.getByRole('button',{name:'Abrir ›',exact:true}).click();await expect(page.getByRole('button',{name:'Cartera de obras',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await page.getByRole('button',{name:'Tablero',exact:true}).click();await expect(page.locator('.context-help').filter({hasText:'presupuesto activo indicado arriba'})).toBeVisible();
});

test('public print identity and logo persist independently and appear in client printing',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Organizaciones',exact:true}).click();await page.getByRole('row').filter({hasText:'Mi organización'}).getByRole('button',{name:'Abrir',exact:true}).click();await page.getByLabel('Razón social / empresa',{exact:true}).fill('Constructora Sur');await page.getByLabel('Nombre del profesional',{exact:true}).fill('Profesional público');await page.getByLabel('CUIT / identificación fiscal',{exact:true}).fill('30-123');await page.getByLabel('Correo público',{exact:true}).fill('publico@example.test');
 await page.locator('[name=print-logo]').setInputFiles({name:'logo.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP43qH1HwAGzAKpX36DZQAAAABJRU5ErkJggg==','base64')});await expect(page.getByRole('img',{name:'Logotipo público',exact:true})).toBeVisible();await page.getByRole('button',{name:'Guardar organización',exact:true}).click();
 const saved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_organization').at(-1).args);expect(saved.profile.logo_png.length).toBeGreaterThan(30);expect(saved.profile.company_name).toBe('Constructora Sur');
 await page.getByRole('button',{name:'Inicio / Obras',exact:true}).click();await page.getByRole('button',{name:'Abrir ›',exact:true}).click();await page.getByRole('button',{name:'Imprimir presupuesto',exact:true}).click();await expect(page.locator('.print-preview-heading')).toContainText('Constructora Sur');await expect(page.getByRole('img',{name:'Logotipo del emisor',exact:true})).toBeVisible();await expect(page.getByRole('columnheader',{name:'Costo directo',exact:true})).toHaveCount(0);
 await page.getByRole('combobox',{name:'Contenido para el cliente',exact:true}).selectOption('sheet_price');await page.getByRole('textbox',{name:'Condiciones y observaciones públicas',exact:true}).fill('Validez: 15 días');await page.getByRole('button',{name:'Generar documento',exact:true}).click();await expect(page.locator('.print-export-result')).toContainText('presupuesto.pdf');expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='open_export_pdf').at(-1).args.path)).toContain('.pdf');
});

test('internal and incidence printing preserve entered conditions and can export Excel',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).click();await page.getByRole('button',{name:'Imprimir presupuesto',exact:true}).click();await page.getByRole('textbox',{name:'Condiciones y observaciones públicas',exact:true}).fill('Condición conservada');await page.getByRole('combobox',{name:'Presentación',exact:true}).selectOption('internal');await expect(page.getByRole('textbox',{name:'Condiciones y observaciones públicas',exact:true})).toHaveValue('Condición conservada');await expect(page.getByRole('columnheader',{name:'Costo directo',exact:true})).toBeVisible();await expect(page.locator('.print-preview')).toContainText('Determinación de precio');
 await page.getByRole('combobox',{name:'Presentación',exact:true}).selectOption('incidences');await expect(page.getByRole('columnheader',{name:'Incidencia %',exact:true})).toBeVisible();await expect(page.locator('.print-preview')).toContainText('Incidencia total: 100 %');await page.getByRole('combobox',{name:'Salida',exact:true}).selectOption('xlsx');await page.getByRole('button',{name:'Generar documento',exact:true}).click();await expect(page.locator('.print-export-result')).toContainText('.xlsx');expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='open_export_pdf').length)).toBe(0);
});

test('reader failures keep the generated PDF available to reopen',async({page})=>{
 await bridge(page,{readerFails:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).click();await page.getByRole('button',{name:'Imprimir presupuesto',exact:true}).click();await page.getByRole('combobox',{name:'Contenido para el cliente',exact:true}).selectOption('sheet_price');await page.getByRole('button',{name:'Generar documento',exact:true}).click();await expect(page.locator('.print-export-result')).toContainText('No hay lector PDF asociado');await expect(page.getByRole('button',{name:'Abrir PDF',exact:true})).toBeVisible();await expect(page.locator('.print-export-result')).toContainText('.pdf');
});

test('organization default preselects only new projects and external identity is readonly',async({page})=>{
 await bridge(page,{organizations:true});await page.getByRole('button',{name:'Organizaciones',exact:true}).click();await expect(page.getByRole('button',{name:'Datos de impresión',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Organización',exact:true})).toHaveCount(0);
 const external=page.getByRole('row').filter({hasText:'Organización recibida'});await expect(external).toContainText('Externa · solo lectura');await expect(external.getByRole('button',{name:'Usar como predeterminada',exact:true})).toBeDisabled();await external.getByRole('button',{name:'Consultar',exact:true}).click();await expect(page.getByLabel('Razón social / empresa',{exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Guardar organización',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'Volver a organizaciones',exact:true}).click();await page.getByRole('row').filter({hasText:'Otra propia'}).getByRole('button',{name:'Usar como predeterminada',exact:true}).click();await expect(page.getByRole('row').filter({hasText:'Otra propia'})).toContainText('✓ Para obras nuevas');
 await page.getByRole('button',{name:'Inicio / Obras',exact:true}).click();await page.getByRole('row').filter({hasText:'Obra de prueba'}).getByRole('button',{name:'Editar',exact:true}).click();await page.getByRole('button',{name:'Cliente y proveedores vinculados',exact:true}).click();await expect(page.getByRole('combobox',{name:'Organización de la obra',exact:true})).toHaveValue('org-own');await page.getByRole('button',{name:'Cerrar',exact:true}).first().click();
 await page.getByRole('button',{name:'← Inicio',exact:true}).click();
 await page.getByRole('button',{name:'＋ Nueva obra',exact:true}).click();await expect(page.getByRole('combobox',{name:'Organización de la obra',exact:true})).toHaveValue('org-other');await expect(page.getByRole('combobox',{name:'Organización de la obra',exact:true}).locator('option')).toHaveCount(2);await page.getByLabel('Nombre de la obra',{exact:true}).fill('Obra de otra organización');await page.getByRole('button',{name:'Guardar',exact:true}).click();expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='create_project').at(-1).args.organizationId)).toBe('org-other');await expect(page.getByRole('row').filter({hasText:'Obra de prueba'})).toContainText('Mi organización');
});

test('new own organizations can be edited and default changes do not replace the print owner',async({page})=>{
 await bridge(page,{organizations:true});await page.getByRole('button',{name:'Organizaciones',exact:true}).click();await page.getByRole('button',{name:'Nueva organización',exact:true}).click();await page.getByLabel('Nombre de la organización',{exact:true}).fill('Empresa nueva');await page.getByRole('button',{name:'Crear organización',exact:true}).click();await expect(page.getByLabel('Razón social / empresa',{exact:true})).toHaveValue('Empresa nueva');await page.getByLabel('Correo público',{exact:true}).fill('nuevo@example.test');await page.getByRole('button',{name:'Guardar organización',exact:true}).click();
 await page.getByRole('button',{name:'Volver a organizaciones',exact:true}).click();await page.getByRole('row').filter({hasText:'Otra propia'}).getByRole('button',{name:'Usar como predeterminada',exact:true}).click();await page.screenshot({path:test.info().outputPath('cpobras-organizations.png')});
 await page.getByRole('button',{name:'Inicio / Obras',exact:true}).click();await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Imprimir presupuesto',exact:true}).click();await expect(page.locator('.print-preview-heading')).not.toContainText('Emisor B');
});

test('clients and suppliers stay separate and importing adds a role without duplicating a person',async({page})=>{
 await bridge(page,{people:true});await page.getByRole('button',{name:'Clientes',exact:true}).click();await expect(page.getByRole('cell',{name:'Corralón García',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Importar desde proveedores',exact:true}).click();await page.getByRole('button',{name:'Incorporar como cliente',exact:true}).click();await expect(page.getByRole('cell').filter({hasText:'Corralón García'})).toBeVisible();
 expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_person').length)).toBe(0);expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='add_person_role').at(-1).args)).toMatchObject({id:'supplier-1',role:'client'});
 await page.getByRole('row').filter({hasText:'Corralón García'}).getByRole('combobox',{name:'Acciones de Corralón García',exact:true}).selectOption('person-edit');await page.getByLabel('Teléfono del contacto',{exact:true}).fill('1144556677');await page.getByRole('button',{name:'Guardar contacto',exact:true}).click();await page.getByRole('button',{name:'Proveedores',exact:true}).click();await expect(page.getByRole('row').filter({hasText:'Corralón García'})).toContainText('1144556677');await expect(page.getByRole('cell',{name:'Comitente',exact:true})).toHaveCount(0);
});

test('new contact suggests reusing a similar opposite-role person and preserves drafts on outside click',async({page})=>{
 await bridge(page,{people:true});await page.getByRole('button',{name:'Clientes',exact:true}).click();await page.getByRole('button',{name:'Nuevo cliente',exact:true}).click();await page.getByLabel('Nombre / razón social',{exact:true}).fill('Corralon Garcia');await page.getByLabel('CUIT / identificación',{exact:true}).fill('30123456789');await expect(page.locator('.person-matches')).toContainText('Mismo CUIT');await page.locator('.person-overlay').click({position:{x:2,y:2}});await expect(page.getByLabel('Nombre / razón social',{exact:true})).toHaveValue('Corralon Garcia');await page.getByRole('button',{name:'Incorporar como cliente',exact:true}).click();await expect(page.getByRole('row').filter({hasText:'Corralón García'})).toBeVisible();
});

test('project quick creation and importing contacts preserve the project form and select the saved persons',async({page})=>{
 await bridge(page,{people:true});await page.getByRole('button',{name:'＋ Nueva obra',exact:true}).click();await page.getByLabel('Nombre de la obra',{exact:true}).fill('Obra con contactos nuevos');await page.getByRole('button',{name:'＋ Crear cliente',exact:true}).click();const child=page.getByRole('dialog',{name:'Nuevo cliente',exact:true});await child.getByLabel('Nombre / razón social',{exact:true}).fill('Cliente de obra nuevo');await child.getByLabel('CUIT / identificación',{exact:true}).fill('20-11111111-1');await child.getByRole('button',{name:'Crear cliente',exact:true}).click();await expect(page.getByLabel('Nombre de la obra',{exact:true})).toHaveValue('Obra con contactos nuevos');await expect(page.getByRole('combobox',{name:'Cliente / comitente',exact:true})).toHaveValue(/.+/);
 await expect(page.locator('.project-suppliers')).toHaveCount(0);await page.getByRole('button',{name:'Guardar',exact:true}).click();const saved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='create_project').at(-1).args);expect(saved.supplierIds).toEqual([]);expect(saved.clientId).toBeTruthy();expect(saved.projectName).toBe('Obra con contactos nuevos');
});

test('editing a project can create and select a supplier while retaining its client and organization',async({page})=>{
 await bridge(page,{people:true});await page.getByRole('row').filter({hasText:'Obra de prueba'}).getByRole('button',{name:'Editar',exact:true}).click();await page.getByRole('button',{name:'Cliente y proveedores vinculados',exact:true}).click();await page.getByLabel('Nombre de la obra',{exact:true}).fill('Obra con proveedor nuevo');await page.getByRole('button',{name:'＋ Crear proveedor',exact:true}).click();const child=page.getByRole('dialog',{name:'Nuevo proveedor',exact:true});await child.getByLabel('Nombre / razón social',{exact:true}).fill('Proveedor nuevo de obra');await child.getByLabel('CUIT / identificación',{exact:true}).fill('30-55555555-5');await child.getByRole('button',{name:'Crear proveedor',exact:true}).click();await expect(page.getByRole('combobox',{name:'Cliente / comitente',exact:true})).toHaveValue('client-1');await expect(page.getByRole('combobox',{name:'Organización de la obra',exact:true})).toHaveValue('org-own');await expect(page.getByRole('checkbox',{name:'Proveedor nuevo de obra',exact:false})).toBeChecked();await expect(page.getByLabel('Nombre de la obra',{exact:true})).toHaveValue('Obra con proveedor nuevo');await page.getByRole('button',{name:'Guardar',exact:true}).click();expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='update_project').at(-1).args.supplierIds.length)).toBe(1);
 await page.getByRole('button',{name:'← Inicio',exact:true}).click();
 await page.getByRole('button',{name:'Clientes',exact:true}).click();await expect(page.getByRole('row').filter({hasText:'Proveedor nuevo de obra'})).toHaveCount(0);await page.getByRole('button',{name:'Proveedores',exact:true}).click();await expect(page.getByRole('row').filter({hasText:'Proveedor nuevo de obra'})).toBeVisible();await page.screenshot({path:test.info().outputPath('cpobras-person-suppliers.png')});
});


test('backup settings persist a synchronized folder and manual backups show their destination',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Copias de seguridad',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Copias de seguridad'});
 await dialog.getByRole('button',{name:'Elegir carpeta…'}).click();
 await expect(dialog.getByLabel('Carpeta de respaldos')).toHaveValue('/home/usuario/Nube/Respaldos CPOBRAS');
 await dialog.getByLabel('Crear copias automáticas').check();await dialog.getByLabel('Frecuencia').selectOption('15');
 await dialog.getByRole('button',{name:'Crear copia ahora'}).click();
 await expect(dialog.locator('.modal-error')).toContainText('Guardá la configuración');
 await expect(dialog.getByLabel('Carpeta de respaldos')).toHaveValue('/home/usuario/Nube/Respaldos CPOBRAS');
 await dialog.getByRole('button',{name:'Guardar configuración'}).click();
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(x=>x.command==='save_backup_settings').at(-1)?.args.settings)).toEqual({directory:'/home/usuario/Nube/Respaldos CPOBRAS',enabled:true,interval_minutes:15});
 await dialog.getByRole('button',{name:'Crear copia ahora'}).click();
 await expect(dialog.locator('.backup-list')).toContainText('1.00 MB');await expect(dialog.locator('.backup-list')).toContainText('/home/usuario/Nube/Respaldos CPOBRAS');
 await dialog.getByRole('button',{name:'Abrir carpeta',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(x=>x.command==='open_backup_folder').length)).toBe(1);
 await dialog.getByRole('button',{name:'Cerrar',exact:true}).last().click();await page.getByRole('button',{name:'Copias de seguridad',exact:true}).click();
 await expect(dialog.getByLabel('Crear copias automáticas')).toBeChecked();await expect(dialog.getByLabel('Frecuencia')).toHaveValue('15');
 await page.screenshot({path:test.info().outputPath('cpobras-backup-settings.png')});
});
test('backup configuration stays editable when storage is unavailable and failed saves keep the draft',async({page})=>{
 await bridge(page,{unavailableBackup:true});await page.getByRole('button',{name:'Copias de seguridad',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Copias de seguridad'});
 await expect(dialog.locator('.backup-error')).toContainText('no disponible');
 await dialog.getByLabel('Carpeta de respaldos').fill('ruta relativa');await dialog.getByRole('button',{name:'Guardar configuración'}).click();
 await expect(dialog.locator('.modal-error')).toContainText('ruta absoluta');await expect(dialog.getByLabel('Carpeta de respaldos')).toHaveValue('ruta relativa');
 await page.locator('.modal-overlay').click({position:{x:2,y:2}});await expect(dialog).toBeVisible();
 await dialog.getByLabel('Carpeta de respaldos').fill('/home/usuario/Nueva nube');await dialog.getByRole('button',{name:'Guardar configuración'}).click();
 await dialog.getByRole('button',{name:'Crear copia ahora'}).click();await expect(dialog.locator('.modal-error')).toContainText('no está disponible');
 await expect(dialog.getByLabel('Carpeta de respaldos')).toHaveValue('/home/usuario/Nueva nube');
});

test('canceling the native folder selection keeps the backup draft intact',async({page})=>{
 await bridge(page,{cancelFolder:true});await page.getByRole('button',{name:'Copias de seguridad',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Copias de seguridad'});
 await dialog.getByLabel('Crear copias automáticas').check();await dialog.getByLabel('Frecuencia').selectOption('240');
 await dialog.getByRole('button',{name:'Elegir carpeta…'}).click();
 await expect(dialog.getByLabel('Carpeta de respaldos')).toHaveValue('/data/CPOBRAS/backups');
 await expect(dialog.getByLabel('Frecuencia')).toHaveValue('240');await expect(dialog.getByLabel('Crear copias automáticas')).toBeChecked();
});

test('P2P invitations are scoped to one owned project and access can be revoked',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Vinculación P2P',exact:true}).click();
 await expect(page.locator('.sharing-activity')).toHaveCount(0);
 await page.getByLabel('Nombre del observador').fill('Arquitecta María');await page.getByRole('button',{name:'Crear invitación',exact:true}).click();
 await expect(page.locator('#p2p-invitation')).toHaveValue('cpobras1:invitacion-de-prueba');
 await expect.poll(()=>page.evaluate(()=>window.__calls.find(c=>c.command==='p2p_invite')?.args)).toMatchObject({projectId:'10000000-0000-4000-8000-000000000001',label:'Arquitecta María',editors:[],permissions:{budget:true,price:true,resources:true,operations:true,accounting:true,planning:true,project_data:true}});
 page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Revocar acceso',exact:true}).click();
 await expect(page.locator('.sharing-page')).toContainText('Revocado');
});
test('received P2P projects open from home in the normal workspace without mixing editable local data',async({page})=>{
 await bridge(page,{p2pOffline:true});await page.getByRole('button',{name:'Vinculación P2P',exact:true}).click();
 await page.getByLabel('Invitación del propietario').fill('cpobras1:de-maria');await page.getByRole('button',{name:'Vincular obra',exact:true}).click();
 await page.getByRole('button',{name:'Inicio / Obras',exact:true}).click();
 const row=page.locator('.external-project-row');await expect(row).toContainText('Obra remota de María');await expect(row).toContainText('Estudio de María');await expect(row).toContainText('Última copia');await expect(row.getByRole('button',{name:'Editar',exact:true})).toHaveCount(0);
 await row.getByRole('button',{name:'Abrir ›',exact:true}).click();
 await expect(page.locator('.context-title')).toContainText('Obra remota de María');await expect(page.locator('.status-pill')).toContainText('En elaboración · Solo lectura');
 await expect(page.locator('.line-row')).toContainText('Hormigón');await expect(page.getByRole('button',{name:'Emitir',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'Planificación',exact:true}).click();await expect(page.locator('main')).toContainText('Replanteo remoto');await expect(page.getByRole('button',{name:'Nueva tarea / hito',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'Proyecto',exact:true}).click();await expect(page.getByRole('button',{name:'Nuevo registro',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'← Inicio',exact:true}).click();
 await expect(page.locator('main')).toContainText('Obra de prueba');await expect(page.locator('main')).toContainText('Obra remota de María');
 await page.getByPlaceholder('⌕ Buscar...', {exact:true}).fill('Estudio de María');await expect(row).toBeVisible();
 await page.screenshot({path:test.info().outputPath('cpobras-external-home.png')});
});
test('P2P forms preserve drafts when navigation is rejected or an invitation is invalid',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Vinculación P2P',exact:true}).click();await page.getByLabel('Invitación del propietario').fill('invalida');
 page.once('dialog',dialog=>dialog.dismiss());await page.getByRole('button',{name:'Inicio / Obras',exact:true}).click();await expect(page.getByLabel('Invitación del propietario')).toHaveValue('invalida');
 await page.getByRole('button',{name:'Vincular obra',exact:true}).click();await expect(page.locator('#p2p-join-form .feature-error')).toContainText('Invitación inválida');await expect(page.getByLabel('Invitación del propietario')).toHaveValue('invalida');
});

test('issued external estimates keep their issued label and block synthetic edits',async({page})=>{
 await bridge(page,{remoteIssued:true});await page.getByRole('button',{name:'Vinculación P2P',exact:true}).click();await page.getByLabel('Invitación del propietario').fill('cpobras1:recibida');await page.getByRole('button',{name:'Vincular obra',exact:true}).click();await page.getByRole('button',{name:'Abrir copia',exact:true}).click();
 await expect(page.locator('.status-pill')).toContainText('Emitido · Solo lectura');await expect(page.locator('.brand-mark')).toHaveAttribute('alt','Yacaré de CPOBRAS');
 await page.locator('[data-action=modal-line]').dispatchEvent('click');await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>['add_estimate_line','update_estimate_line','save_project_plan','post_operation','save_management_record'].includes(c.command)).length)).toBe(0);
});
test('sharing permissions can be selected and changed per observer',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Vinculación P2P',exact:true}).click();
 const form=page.locator('#p2p-invite-form');await form.getByLabel('Nombre del observador').fill('Consulta parcial');await form.getByLabel('Determinación de precio',{exact:true}).uncheck();await form.getByLabel('Finanzas y tablero financiero',{exact:true}).uncheck();await form.getByLabel('Insumos y composiciones',{exact:true}).uncheck();await form.getByRole('button',{name:'Crear invitación',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='p2p_invite').at(-1)?.args.permissions)).toMatchObject({price:false,accounting:false,resources:false,budget:true});
 await page.getByRole('button',{name:'Permisos',exact:true}).click();const edit=page.locator('#p2p-access-form');await expect(edit.getByLabel('Determinación de precio',{exact:true})).not.toBeChecked();await edit.getByLabel('Planificación',{exact:true}).uncheck();await edit.getByRole('button',{name:'Guardar permisos',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.__calls.find(c=>c.command==='p2p_set_permissions')?.args.permissions.planning)).toBe(false);
});
test('P2P editor grants depend on read permissions and can be downgraded', async ({page}) => {
  await bridge(page);
  await page.getByRole('button', { name: 'Vinculación P2P', exact: true }).click();
  const form = page.locator('#p2p-invite-form');
  await form.getByLabel('Nombre del observador').fill('María');
  const budget = form.getByLabel('Editar Presupuesto', { exact: true });
  const resources = form.getByLabel('Editar Insumos y composiciones', { exact: true });
  const planning = form.getByLabel('Editar Planificación', { exact: true });
  await expect(resources).toBeDisabled();
  await budget.check();
  await resources.check();
  await planning.check();
  await form.getByLabel('Finanzas y tablero financiero', { exact: true }).uncheck();
  await expect(planning).toBeDisabled();
  await expect(planning).not.toBeChecked();
  await form.getByRole('button', { name: 'Crear invitación' }).click();
  await expect(page.locator('.sharing-peer')).toContainText('Puede editar Presupuesto, Insumos y composiciones');
  await page.getByRole('button', { name: 'Permisos', exact: true }).click();
  const access = page.locator('#p2p-access-form');
  await expect(access.getByLabel('Editar Presupuesto', { exact: true })).toBeChecked();
  await access.getByLabel('Presupuesto', { exact: true }).uncheck();
  await expect(access.getByLabel('Editar Presupuesto', { exact: true })).toBeDisabled();
  await expect(access.getByLabel('Editar Insumos y composiciones', { exact: true })).not.toBeChecked();
  await access.getByRole('button', { name: 'Guardar permisos' }).click();
  await expect.poll(() => page.evaluate(() => window.__calls.find(c => c.command === 'p2p_set_permissions')?.args))
    .toMatchObject({ editors: [], permissions: { budget: false, resources: true, accounting: false } });
});

test('P2P operational editors require all read permissions and stay off after a downgrade', async ({page}) => {
  await bridge(page);
  await page.getByRole('button', { name: 'Vinculación P2P', exact: true }).click();
  const form = page.locator('#p2p-invite-form');
  await form.getByLabel('Nombre del observador').fill('Equipo de obra');
  const editors = ['materials', 'subcontracts', 'accounting', 'certificates'];
  for (const key of editors) await form.locator(`[name=edit-${key}]`).check();
  await form.getByRole('button', { name: 'Crear invitación' }).click();
  await expect.poll(() => page.evaluate(() => window.__calls.find(c => c.command === 'p2p_invite')?.args.editors))
    .toEqual(editors);
  await page.getByRole('button', { name: 'Permisos', exact: true }).click();
  const access = page.locator('#p2p-access-form');
  for (const key of editors) await expect(access.locator(`[name=edit-${key}]`)).toBeChecked();
  await access.getByLabel('Proyecto', { exact: true }).uncheck();
  for (const key of editors) {
    const input = access.locator(`[name=edit-${key}]`);
    await expect(input).toBeDisabled();
    await expect(input).not.toBeChecked();
  }
  await access.getByLabel('Proyecto', { exact: true }).check();
  await access.getByRole('button', { name: 'Guardar permisos' }).click();
  await expect.poll(() => page.evaluate(() => window.__calls.find(c => c.command === 'p2p_set_permissions')?.args.editors))
    .toEqual([]);
});

test('P2P project editor renames via the owner and falls back to the last copy offline', async ({page}) => {
  await bridge(page, { remoteEditors: ['project_data'] });
  await page.getByRole('button', { name: 'Vinculación P2P', exact: true }).click();
  await page.getByLabel('Invitación del propietario').fill('cpobras1:colaborador');
  await page.getByRole('button', { name: 'Vincular obra' }).click();
  await page.getByRole('button', { name: 'Inicio / Obras', exact: true }).click();
  const linked = page.locator('.external-project-row');
  await expect(linked).toContainText('Con permiso de edición');
  await linked.getByRole('button', { name: 'Abrir ›' }).click();
  const banner = page.locator('.remote-context');
  await expect(banner).toContainText('Edición compartida');
  await expect(banner).toContainText('En línea: María');
  await expect(page.locator('.status-pill')).toContainText('En elaboración · Solo lectura');
  await expect(page.locator('[data-action=modal-line]')).toBeDisabled();
  await banner.getByRole('button', { name: 'Cambiar nombre' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('combobox')).toHaveCount(0);
  await dialog.getByLabel('Nombre de la obra').fill('Obra revisada');
  await dialog.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.locator('.context-title')).toContainText('Obra revisada');
  const changes = await page.evaluate(() => window.__calls
    .filter(c => c.command === 'p2p_live' && c.args.request.action !== 'status')
    .map(c => c.args.request));
  expect(changes).toMatchObject([
    { action: 'acquire', resource: 'project_data', revision: 'Obra remota de María' },
    { action: 'apply', resource: 'project_data', lease: 'granted', command: 'update_project',
      args: { projectName: 'Obra revisada' } },
    { action: 'release', resource: 'project_data', lease: 'granted' },
  ]);
  expect(await page.evaluate(() => window.__calls.some(c => c.command === 'update_project'))).toBe(false);
  await page.evaluate(() => { window.ownerOffline = true; });
  await page.clock.fastForward(2000);
  await expect(banner).toContainText('Sin conexión · Solo lectura');
  await expect(banner.getByRole('button', { name: 'Cambiar nombre' })).toHaveCount(0);
  await expect(page.locator('.context-title')).toContainText('Obra revisada');
});

test('P2P activity shows the latest edits without exposing internal fields', async ({page}) => {
  const entry = { project_id: '10000000-0000-4000-8000-000000000001', area: 'budget',
    label: 'Ana <b>obra</b>', at: 1794056400, resource: 'line:internal-id', command: 'update_estimate_line' };
  await bridge(page, { p2pActivity: [entry, {...entry, label: 'Lucas', area: 'planning', at: entry.at - 60}] });
  await page.getByRole('button', { name: 'Vinculación P2P', exact: true }).click();
  const activity = page.getByRole('region', { name: 'Actividad de esta sesión' });
  await expect(activity).toContainText('La lista se borra al cerrar la aplicación.');
  const rows = activity.locator('tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.first().getByRole('cell')).toHaveText([/2026/, 'Obra de prueba', 'Ana <b>obra</b>', 'Presupuesto']);
  await expect(rows.last()).toContainText('Planificación');
  await expect(activity).not.toContainText('internal-id');
  await expect(activity).not.toContainText('update_estimate_line');
});

test('P2P network selection preserves pause and explicit LAN-only mode', async ({page}) => {
  await bridge(page);
  await page.getByRole('button', { name: 'Vinculación P2P', exact: true }).click();
  const lan = page.getByRole('button', { name: 'Solo red local' });
  await lan.click();
  await expect(lan).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Activar conexiones' }).click();
  await expect(page.locator('.sharing-network')).toContainText('Conexiones activas');
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: 'Internet', exact: true }).click();
  await expect(lan).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Pausar conexiones' }).click();
  await expect.poll(() => page.evaluate(() => window.__calls.filter(c => c.command === 'p2p_enable').map(c => c.args)))
    .toEqual([{ enabled: false, lanOnly: true }, { enabled: true, lanOnly: true }, { enabled: false, lanOnly: true }]);
});

test('external workspace disables unauthorized sections while preserving allowed consultation',async({page})=>{
 await bridge(page,{remotePermissions:{price:false,resources:false,accounting:false}});await page.getByRole('button',{name:'Vinculación P2P',exact:true}).click();await page.getByLabel('Invitación del propietario').fill('cpobras1:parcial');await page.getByRole('button',{name:'Vincular obra',exact:true}).click();await page.getByRole('button',{name:'Abrir copia',exact:true}).click();
 await expect(page.getByRole('button',{name:'Determinación de precio',exact:true})).toBeDisabled();await expect(page.locator('[data-action=panel][data-panel=resources]')).toBeHidden();await expect(page.locator('.line-row')).toContainText('Hormigón');
 await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await expect(page.getByRole('button',{name:'Finanzas',exact:true})).toBeHidden();
 await page.getByRole('button',{name:'Planificación',exact:true}).click();await expect(page.locator('main')).toContainText('Replanteo remoto');
 await page.screenshot({path:test.info().outputPath('cpobras-external-workspace.png')});
});


test('issued budget can explicitly return to draft and be issued again',async({page})=>{
 await bridge(page,{issued:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 await expect(page.locator('[data-action=modal-line]')).toBeDisabled();
 page.on('dialog',d=>d.accept());
 await page.getByRole('button',{name:'Volver a En elaboración',exact:true}).click();
 await expect(page.locator('[data-action=modal-line]')).toBeEnabled();
 await expect(page.locator('.status-pill')).toContainText('En elaboración');
 await page.getByRole('button',{name:'Emitir',exact:true}).click();
 await expect(page.locator('.status-pill')).toContainText('Emitido');
 await expect(page.locator('[data-action=modal-line]')).toBeDisabled();
});


test('unit composition can be saved as an ACU pattern from the budget',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 await expect(page.getByRole('button',{name:'＋ Partida ACU',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'＋ Desde ACU',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Patrones de cómputo',exact:true})).toBeVisible();
 await expect(page.locator('.project-context')).toHaveCount(0);
 await page.getByRole('tab',{name:'ACU',exact:true}).click();await page.getByRole('button',{name:'＋ Agregar insumo',exact:true}).click();await page.getByRole('combobox',{name:'Buscar insumo 1'}).fill('acero');await page.getByRole('option',{name:'MAT-1 · Acero (kg)'}).click();await page.getByRole('button',{name:'Guardar',exact:true}).click();await page.getByRole('tab',{name:'ACU',exact:true}).click();
 await page.getByRole('button',{name:'Guardar como patrón de ACU',exact:true}).click();
 await expect(page.getByLabel('Código del patrón',{exact:true})).toHaveAttribute('readonly','');await page.getByLabel('Descripción',{exact:true}).fill('Hormigón reutilizable');
 await page.getByRole('button',{name:'Guardar',exact:true}).click();
 const call=await page.evaluate(()=>window.__calls.find(c=>c.command==='save_line_as_analysis'));expect(call.args).toMatchObject({estimateId:'estimate-1',code:'',description:'Hormigón reutilizable'});
 await expect(page.locator('.line-row')).toContainText('Hormigón');
});

test('PERT creates budget tasks, connects precedences, preserves node movement and shares durations with Gantt',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Planificación',exact:true}).click();
 await page.getByRole('tab',{name:'PERT',exact:true}).click();
 await page.getByRole('button',{name:'Añadir',exact:true}).first().click();await expect(page.locator('.pert-node')).toHaveCount(1);
 await page.getByRole('button',{name:'Ver / editar tarea',exact:true}).click();await page.getByLabel('Nombre',{exact:true}).fill('Excavación');await page.getByText('Estimación PERT (opcional)',{exact:true}).first().click();await page.getByLabel('Calcular duración con tres estimaciones').check();
 await page.getByLabel('Optimista (días)',{exact:true}).fill('1');await page.getByLabel('Probable (días)',{exact:true}).fill('2');await page.getByLabel('Pesimista (días)',{exact:true}).fill('6');await page.getByRole('button',{name:'Guardar tarea y recalcular',exact:true}).click();
 await expect(page.locator('.pert-node')).toContainText('3 días');
 await page.getByRole('button',{name:'Nueva tarea / hito',exact:true}).click();await page.getByLabel('Nombre',{exact:true}).fill('Fundación');await page.getByRole('button',{name:'Guardar tarea y recalcular',exact:true}).click();
 await page.locator('.pert-node').last().scrollIntoViewIfNeeded();
 const out=await page.getByRole('button',{name:'Salida de Excavación',exact:true}).boundingBox(),input=await page.getByRole('button',{name:'Entrada de Fundación',exact:true}).boundingBox();await page.mouse.move(out.x+out.width/2,out.y+out.height/2);await page.mouse.down();await page.mouse.move(input.x+input.width/2,input.y+input.height/2,{steps:10});await page.mouse.up();
 await expect(page.locator('.pert-edge path')).toHaveCount(1);
 const before=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_project_plan').at(-1).args.plan);expect(before.tasks[1].predecessors[0].task_id).toBe(before.tasks[0].id);
 await page.getByRole('button',{name:'Salida de Fundación',exact:true}).click();await page.getByRole('button',{name:'Entrada de Excavación',exact:true}).click();await expect(page.locator('.toast')).toContainText('ciclo');await expect(page.locator('.pert-edge path')).toHaveCount(1);
 const handle=page.locator('[data-pert-handle]').first(),box=await handle.boundingBox();await page.mouse.move(box.x+40,box.y+10);await page.mouse.down();await page.mouse.move(box.x+130,box.y+80,{steps:7});await page.mouse.up();
 await expect.poll(()=>page.evaluate(()=>{const p=window.__calls.filter(c=>c.command==='save_project_plan').at(-1).args.plan;return Object.values(p.presentation)[0].x;})).toBeGreaterThan(35);
 const after=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_project_plan').at(-1).args.plan);expect(after.tasks[0].duration_days).toBe(3);expect(after.presentation[after.tasks[0].id].estimates).toEqual([1,2,6]);
 await page.screenshot({path:test.info().outputPath('cpobras-pert.png'),fullPage:true});await page.getByRole('tab',{name:'Gantt',exact:true}).click();await expect(page.locator('.gantt-bar')).toHaveCount(2);await expect(page.locator('.gantt-bar').first()).toHaveAttribute('title',/3 días/);
});

test('project dashboard edits physical data, expands its map and lists active budgets first',async({page})=>{
 await bridge(page,{context:true});await page.route('https://www.openstreetmap.org/**',route=>route.fulfill({contentType:'text/html',body:'<p>Mapa de prueba</p>'}));
 await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Proyecto',exact:true}).click();
 await expect(page.getByRole('region',{name:'Tablero general de la obra'})).toBeVisible();
 await expect(page.locator('.dashboard-budget').first()).toContainText('En elaboración');
 await page.getByRole('button',{name:'Editar proyecto',exact:true}).first().click();await page.getByLabel('Nombre',{exact:true}).fill('Vivienda familiar');await page.getByLabel('Tipo de edificio',{exact:true}).fill('Vivienda');await page.getByLabel('Superficie estimada (m²)',{exact:true}).fill('120');await page.getByLabel('Memoria descriptiva',{exact:true}).fill('Construcción de una vivienda de dos plantas.');await page.getByText('Datos adicionales y parámetros económicos',{exact:true}).click();await page.getByLabel('Latitud',{exact:true}).fill('-34.60');await page.getByLabel('Longitud',{exact:true}).fill('-58.38');await page.getByRole('button',{name:'Guardar ficha',exact:true}).click();
 await expect(page.locator('.project-dashboard')).toContainText('120 m²');await expect(page.locator('.project-dashboard')).toContainText('dos plantas');
 await page.getByRole('button',{name:'Ampliar mapa',exact:true}).click();await expect(page.getByRole('dialog',{name:'Mapa de ubicación de la obra'})).toBeVisible();await page.locator('.modal-overlay').click({position:{x:2,y:2}});await expect(page.getByRole('dialog',{name:'Mapa de ubicación de la obra'})).toBeVisible();await page.getByRole('button',{name:'Cerrar mapa',exact:true}).click();
 await page.screenshot({path:test.info().outputPath('cpobras-project-dashboard.png'),fullPage:true});
});

test('measured quantities have a badge while manually entered quantities do not',async({page})=>{
 await bridge(page,{measured:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await expect(page.locator('.line-row .metrado-tag')).toHaveText('Metrado');
 const tabs=await page.locator('.menu-bar [data-action]').evaluateAll(nodes=>nodes.map(n=>n.dataset.action));expect(tabs.indexOf('open-planning')).toBeLessThan(tabs.indexOf('open-operations'));
});

test('reordering previews its insertion position and cancelling a file picker preserves the description',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Determinación de precio',exact:true}).click();
 await page.evaluate(()=>{const handle=document.querySelector('[data-price-drag]'),target=document.querySelectorAll('[data-price-row]')[1],transfer=new DataTransfer(),rect=target.getBoundingClientRect();window.__dragTransfer=transfer;handle.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:transfer}));target.dispatchEvent(new DragEvent('dragover',{bubbles:true,dataTransfer:transfer,clientY:rect.top+2}));});
 await expect(page.locator('[data-price-row].drop-before')).toHaveCount(1);expect(await page.locator('[data-price-row].drop-before').evaluate(el=>getComputedStyle(el).animationName)).toBe('drop-target');
 await page.evaluate(()=>document.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer:window.__dragTransfer})));await expect(page.locator('[data-price-row].drop-before')).toHaveCount(0);
 await page.getByRole('button',{name:'Proyecto',exact:true}).click();await page.getByLabel('Descripción del archivo',{exact:true}).fill('Plano para adjuntar');await page.getByRole('button',{name:'Agregar archivo…',exact:true}).click();await expect(page.getByLabel('Descripción del archivo',{exact:true})).toHaveValue('Plano para adjuntar');
});

test('PERT camera pans freely, zooms and keeps page focus after a node is saved',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Planificación',exact:true}).click();await page.getByRole('tab',{name:'PERT',exact:true}).click();
 const viewport=page.locator('[data-pert-viewport]');const before=await viewport.boundingBox();await page.getByRole('button',{name:'Añadir',exact:true}).first().click();await expect(page.locator('.pert-node')).toHaveCount(1);expect((await viewport.boundingBox()).height).toBe(before.height);
 await page.getByRole('button',{name:'Alejar PERT',exact:true}).click();await expect(page.locator('[data-pert-zoom]')).toHaveText('80 %');
 await viewport.scrollIntoViewIfNeeded();const b=await viewport.boundingBox();await page.mouse.move(b.x+b.width-60,b.y+b.height-80);await page.mouse.down();await page.mouse.move(b.x+b.width-120,b.y+b.height-130,{steps:5});await page.mouse.up();
 const camera=await page.locator('[data-pert-canvas]').getAttribute('style');await page.getByRole('button',{name:'Centrar / ver todo',exact:true}).click();await expect(page.locator('[data-pert-canvas]')).not.toHaveAttribute('style',camera);
 const focus=await page.locator('.feature-page').evaluate(el=>({top:el.scrollTop,left:el.scrollLeft})),transform=await page.locator('[data-pert-canvas]').evaluate(el=>el.style.transform);const handle=await page.locator('[data-pert-handle]').boundingBox();await page.mouse.move(handle.x+40,handle.y+10);await page.mouse.down();await page.mouse.move(handle.x+90,handle.y+30,{steps:6});await page.mouse.up();
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='save_project_plan').length)).toBe(2);expect(await page.locator('[data-pert-canvas]').evaluate(el=>el.style.transform)).toBe(transform);
 expect(await page.locator('.feature-page').evaluate(el=>({top:el.scrollTop,left:el.scrollLeft}))).toEqual(focus);
 await page.screenshot({path:test.info().outputPath('cpobras-pert-camera.png'),fullPage:true});
});

test('task segments conserve their source and expose separate durations and progress',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Planificación',exact:true}).click();await page.getByRole('tab',{name:'PERT',exact:true}).click();await page.getByRole('button',{name:'Añadir',exact:true}).first().click();
 await page.getByRole('button',{name:'Ver / editar tarea',exact:true}).click();await page.getByRole('button',{name:'Dividir en tramos',exact:true}).click();await page.getByLabel('Porcentaje para el primer tramo',{exact:true}).fill('30');await page.getByLabel('Duración del primer tramo',{exact:true}).fill('2');await page.getByLabel('Duración del segundo tramo',{exact:true}).fill('3');await page.getByRole('button',{name:'Dividir tarea',exact:true}).click();
 await expect(page.locator('.pert-node')).toHaveCount(2);await expect(page.locator('.pert-node').first()).toContainText('30 %');await expect(page.locator('.pert-node').nth(1)).toContainText('70 %');
 const saved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_project_plan').at(-1).args.plan);expect(saved.tasks[0].estimate_line_id).toBe(saved.tasks[1].estimate_line_id);expect(saved.tasks.map(t=>t.duration_days)).toEqual([2,3]);expect(saved.tasks[1].predecessors[0].task_id).toBe(saved.tasks[0].id);
 await page.locator('.pert-node').nth(1).getByRole('button',{name:'Ver / editar tarea',exact:true}).click();await expect(page.getByLabel('Avance real %',{exact:true})).not.toBeEditable();await page.getByRole('button',{name:'Guardar tarea y recalcular',exact:true}).click();
 await page.getByRole('tab',{name:'Gantt',exact:true}).click();await expect(page.locator('.gantt-bar')).toHaveCount(2);
});

test('map opens over South America, selects a pin visually and saves coordinates to the current work',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Proyecto',exact:true}).click();await expect(page.locator('[data-work-map] .map-tile').first()).toHaveAttribute('src',/tile.openstreetmap.org\/2\//);
 await page.getByRole('button',{name:'📍 Elegir ubicación',exact:true}).click();const map=page.locator('[data-work-map]');await map.click({position:{x:120,y:150}});const pin=await page.locator('[data-map-pin]').boundingBox();await page.mouse.move(pin.x+pin.width/2,pin.y+pin.height/2);await page.mouse.down();await page.mouse.move(pin.x+pin.width/2+25,pin.y+pin.height/2-20,{steps:6});await page.mouse.up();await page.getByRole('button',{name:'Guardar ubicación',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='save_management_record').length)).toBe(1);
 const saved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_management_record').at(-1).args.record);expect(saved.kind).toBe('project_profile');expect(saved.attributes.address).toBe('Avenida de prueba 123');expect(saved.attributes.locality).toBe('Rosario');expect(Number(saved.attributes.latitude)).toBeLessThan(0);expect(Number(saved.attributes.longitude)).toBeLessThan(0);await expect(page.getByRole('button',{name:'📍 Elegir ubicación',exact:true})).toBeVisible();await expect(page.locator('[data-map-pin]')).toHaveCount(1);
 await page.getByRole('button',{name:'Editar proyecto',exact:true}).first().click();await expect(page.locator('table')).toHaveCount(0);const form=await page.locator('#management-form').boundingBox();expect(form.width).toBeGreaterThan(800);await page.screenshot({path:test.info().outputPath('cpobras-compact-work-profile.png'),fullPage:true});
});

test('Gantt uses actual dates, calendar header tiers and free horizontal panning',async({page})=>{
 await bridge(page,{ganttDates:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Planificación',exact:true}).click();await page.getByRole('tab',{name:'Gantt',exact:true}).click();await page.getByText('Calendario de la obra',{exact:true}).click();await page.getByLabel('Inicio del proyecto',{exact:true}).fill('2026-11-09');await page.getByRole('button',{name:'Guardar calendario',exact:true}).click();
 await page.getByRole('button',{name:'Nueva tarea / hito',exact:true}).click();await page.getByLabel('Nombre',{exact:true}).fill('Trabajo semanal');await page.getByLabel('Duración en días laborables (0 = hito)').fill('6');await page.getByRole('button',{name:'Guardar tarea y recalcular',exact:true}).click();
 await expect(page.locator('.gantt-calendar-header [aria-label=Años]')).toContainText('2026');await expect(page.locator('.gantt-calendar-header [aria-label=Meses]')).toContainText('Noviembre');await expect(page.locator('.gantt-header-tier').nth(2)).toContainText('Sem.');await expect(page.locator('[data-gantt-date="2026-11-14"]')).toHaveClass(/is-weekend/);await expect(page.locator('[data-gantt-date="2026-11-15"]')).toHaveClass(/is-weekend/);
 expect(await page.locator('.gantt-bar').evaluate(el=>Math.round(el.getBoundingClientRect().width))).toBe(256);
 await page.locator('[data-gantt-viewport]').scrollIntoViewIfNeeded();const before=await page.locator('[data-gantt-date]').first().getAttribute('data-gantt-date'),box=await page.locator('[data-gantt-viewport]').boundingBox();await page.mouse.move(box.x+180,box.y+12);await page.mouse.down();await page.mouse.move(box.x+340,box.y+12,{steps:6});await page.mouse.up();await expect(page.locator('[data-gantt-date]').first()).not.toHaveAttribute('data-gantt-date',before);
 const saves=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_project_plan').length);await page.getByRole('button',{name:'Gantt: cuatro semanas siguientes',exact:true}).click();await page.getByRole('button',{name:'Gantt: cuatro semanas anteriores',exact:true}).click();expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_project_plan').length)).toBe(saves);
 await page.getByRole('button',{name:'Inicio de obra',exact:true}).click();
 const resize=await page.locator('.gantt-bar [data-resize]').boundingBox();await page.mouse.move(resize.x+resize.width/2,resize.y+resize.height/2);await page.mouse.down();await page.mouse.move(resize.x+resize.width/2-64,resize.y+resize.height/2,{steps:6});await page.mouse.up();await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='save_project_plan').at(-1).args.plan.tasks[0].duration_days)).toBe(5);await expect(page.locator('#planning-task-form')).toHaveCount(0);
 const bar=await page.locator('.gantt-bar').boundingBox();await page.mouse.move(bar.x+40,bar.y+10);await page.mouse.down();await page.mouse.move(bar.x+200,bar.y+10,{steps:6});await page.mouse.up();await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='save_project_plan').at(-1).args.plan.tasks[0].not_before)).toBe('2026-11-16');await expect(page.locator('#planning-task-form')).toHaveCount(0);
 await page.locator('.gantt-label').click();await expect(page.locator('#planning-task-form')).toHaveCount(0);
 await page.locator('.gantt-label').dblclick();await expect(page.locator('#planning-task-form')).toBeVisible();

 await page.screenshot({path:test.info().outputPath('cpobras-gantt-calendar.png'),fullPage:true});
});

test('calendar keeps multiple selected dates, descriptions and exceptional workdays after saving',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Planificación',exact:true}).click();await page.getByText('Calendario de la obra',{exact:true}).click();await page.getByLabel('Mes del calendario',{exact:true}).fill('2026-11');await page.getByLabel('Mes del calendario',{exact:true}).dispatchEvent('change');
 await page.getByRole('button',{name:'Marcar 2026-11-13',exact:true}).click();await page.getByLabel('Descripción 2026-11-13',{exact:true}).fill('Feriado de la obra');await page.getByRole('button',{name:'Marcar 2026-11-14',exact:true}).click();await expect(page.getByLabel('Descripción 2026-11-13',{exact:true})).toHaveValue('Feriado de la obra');await page.getByLabel('Descripción 2026-11-14',{exact:true}).fill('Recuperación de jornada');await page.getByLabel('Laborable 2026-11-14',{exact:true}).check();
 await expect(page.locator('.planning-calendar')).toHaveAttribute('open','');await expect(page.getByRole('button',{name:'Marcar 2026-11-14',exact:true})).toHaveClass(/exception-working/);
 await page.getByRole('button',{name:'Mes siguiente',exact:true}).click();await page.getByRole('button',{name:'Mes anterior',exact:true}).click();await expect(page.getByLabel('Descripción 2026-11-14',{exact:true})).toHaveValue('Recuperación de jornada');
 await page.getByRole('button',{name:'Mes siguiente',exact:true}).click();await page.getByRole('button',{name:'Marcar 2026-12-01',exact:true}).click();await page.getByLabel('Descripción 2026-12-01',{exact:true}).fill('Cierre de etapa');
 await page.getByRole('button',{name:'Guardar calendario',exact:true}).click();await expect(page.getByLabel('Mes del calendario',{exact:true})).toHaveValue('2026-12');const calendar=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_project_plan').at(-1).args.plan.calendar);expect(calendar.exceptions['2026-11-13']).toEqual({description:'Feriado de la obra',working:false});expect(calendar.exceptions['2026-11-14']).toEqual({description:'Recuperación de jornada',working:true});expect(calendar.exceptions['2026-11-13'].working).toBe(false);expect(calendar.exceptions['2026-11-14'].working).toBe(true);await expect(page.getByLabel('Descripción 2026-11-14',{exact:true})).toHaveValue('Recuperación de jornada');
 await page.setViewportSize({width:1920,height:1080});const left=await page.locator('.planning-calendar').boundingBox(),right=await page.locator('.planning-overview-row .planning-metrics').boundingBox();expect(Math.abs(left.y-right.y)).toBeLessThan(2);expect(right.x).toBeGreaterThan(left.x+left.width);await page.screenshot({path:test.info().outputPath('cpobras-multi-holidays.png'),fullPage:true});
});

test('a failed address lookup still saves the selected location and reports pending verification',async({page})=>{
 await bridge(page,{geocodeFails:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Proyecto',exact:true}).click();await page.getByRole('button',{name:'📍 Elegir ubicación',exact:true}).click();await page.locator('[data-work-map]').click({position:{x:140,y:120}});await page.getByRole('button',{name:'Guardar ubicación',exact:true}).click();await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='save_management_record').length)).toBe(1);const attrs=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_management_record').at(-1).args.record.attributes);expect(attrs.latitude).toBeTruthy();expect(attrs.longitude).toBeTruthy();expect(attrs.address_lookup_status).toBe('pending');await expect(page.locator('.toast')).toContainText('No se pudo obtener la dirección');await expect(page.locator('.card-profile')).toContainText('Dirección pendiente');
});

test('monthly rentals keep contract dates, quantities and payment terms in price determination',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Determinación de precio',exact:true}).click();
 await page.locator('.price-right').getByRole('button',{name:'Con detalle',exact:true}).click();await page.getByRole('button',{name:'＋ Ítem',exact:true}).click();
 await page.getByLabel('Descripción del detalle').fill('Baños químicos');await page.getByLabel('Cantidad del detalle').fill('2');await page.getByLabel('Precio del detalle ARS').fill('150000');
 await page.getByLabel('Calcular por período').check();await page.getByLabel('Inicio del alquiler',{exact:true}).fill('2026-11-01');await page.getByLabel('Fin del alquiler',{exact:true}).fill('2027-01-31');await page.getByLabel('Día de vencimiento mensual').fill('5');
 await page.locator('.price-modal button[type=submit]').click();await expect(page.locator('.price-item-row')).toContainText('Alquiler mensual');await page.getByRole('button',{name:'Guardar determinación',exact:true}).click();
 const item=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_price_definition').at(-1).args.definition.rows.find(r=>r.role==='overhead').items[0]);expect(item.quantity).toBe('2');expect(item.periodic).toEqual({start:'2026-11-01',end:'2027-01-31',payment_day:5,prorate:true});
});
test('certification cuts save financing settings and can be marked directly on the Gantt',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Planificación',exact:true}).click();
 await page.getByRole('tab',{name:'Gantt',exact:true}).click();await page.getByRole('button',{name:'Marcar cortes de certificación',exact:true}).click();await page.locator('button[data-gantt-date="2026-11-15"]').click();
 let saved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_project_plan').at(-1).args.plan.finance);expect(saved.cut_dates).toEqual(['2026-11-15']);
 const date=page.locator('button[data-action="plan-cut-date"]:not([data-date="2026-11-15"])').nth(3);const selected=await date.getAttribute('data-date');await date.click();
 await expect(page.locator(`[data-gantt-date="${selected}"]`)).toHaveClass(/is-certification-cut/);saved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_project_plan').at(-1).args.plan.finance);expect(saved.cut_dates).toContain(selected);
});
test('financial periods show stock offsets and partial invoices can link to monthly rentals',async({page})=>{
 const rental={row_id:'row-rental',item_id:'item-rental',description:'Baño químico',currency:'ARS',period_start:'2026-11-01',period_end:'2026-11-30',due_date:'2026-11-05',amount:'300',invoiced:'0',unbilled:'300'};
 const material={resource_id:'resource-1',description:'Arena',unit:'m³',required:'10',from_stock:'6',pending_order:'1',purchase:'3',cost:'300'};
 await bridge(page,{financialReport:{recurring_costs:[rental],financial_projection:{currency:'ARS',as_of:'2026-11-05',opening_cash:'100',additional_cash:'500',warnings:[],periods:[{start:'2026-11-06',end:'2026-11-30',gross:'1000',advance:'100',retention:'50',net:'850',collection_date:'2026-12-15',expenses:'600',receipts:'0',additional_cash:'500',materials:[material]}],events:[{date:'2026-11-13',description:'Cuadrilla semanal',income:'0',expense:'600',balance:'-500'}]}}});
 await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await page.getByRole('button',{name:'Finanzas',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Previsión financiera · ARS',exact:true})).toBeVisible();
 await page.getByText('Ver períodos, materiales y calendario',{exact:true}).click();
 await page.getByText(/^Período 2026-11-06 → 2026-11-30/).click();
 await expect(page.getByRole('row').filter({hasText:'Arena'}).getByRole('cell').nth(3)).toHaveText('6');
 await expect(page.locator('.financial-projection')).toContainText('2026-12-15');
 await page.getByLabel('Número / referencia',{exact:true}).fill('ALQ-1');await page.getByLabel('Importe',{exact:true}).fill('120');await page.getByLabel('Alquiler / gasto mensual previsto (opcional)').selectOption('row-rental|item-rental|2026-11-01');await page.getByRole('button',{name:'Registrar factura por pagar',exact:true}).click();
 const saved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='post_operation').at(-1).args.operation);expect(saved.price_cost).toEqual({row_id:'row-rental',item_id:'item-rental',period_start:'2026-11-01'});expect(saved.amount).toBe('120');
});
test('consultation date appears in finance and is absent in materials and site book',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await expect(page.getByLabel('Consultar al',{exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Libro de obra',exact:true}).click();await expect(page.getByLabel('Consultar al',{exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Finanzas',exact:true}).click();await expect(page.getByLabel('Consultar al',{exact:true})).toBeVisible();
});

test('general calendar is managed from Home while a project can override a holiday without changing its origin',async({page})=>{
 await bridge(page,{now:'2026-11-08T12:00:00Z',generalCalendar:{revision:0,nonworking_weekdays:[5,6],exceptions:{'2026-11-09':{description:'Feriado nacional',working:false}}}});
 await page.getByRole('button',{name:'Datos generales',exact:true}).click();await expect(page.getByRole('heading',{name:'Calendario general',exact:true})).toBeVisible();await page.getByLabel('Laborable 2026-11-09',{exact:true}).check();await page.getByRole('button',{name:'Guardar calendario general',exact:true}).click();
 const general=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_general_calendar').at(-1).args.calendar);expect(general.exceptions['2026-11-09'].working).toBe(true);
 await page.getByRole('button',{name:'Inicio / Obras',exact:true}).click();await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Planificación',exact:true}).click();
 await page.getByRole('tab',{name:'Gantt',exact:true}).click();await expect(page.getByText('Líneas base e historial de revisiones',{exact:true})).toHaveCount(0);await expect(page.locator('[data-gantt-date="2026-11-09"]')).toHaveAttribute('title',/Feriado nacional.*Laborable/);
 await page.getByText('Calendario de la obra',{exact:true}).click();await page.getByText('Feriados heredados del calendario general',{exact:true}).click();await page.getByRole('button',{name:'Cambiar solo en esta obra',exact:true}).click();await page.getByRole('button',{name:'Guardar calendario',exact:true}).click();
 const saved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_project_plan').at(-1).args.plan);expect(saved.calendar_overrides.exceptions['2026-11-09'].working).toBe(false);await expect(page.locator('[data-gantt-date="2026-11-09"]')).toHaveAttribute('title',/Feriado nacional.*No laborable/);
});
test('published index scores are shared data and each budget saves its weighted agreement',async({page})=>{
 await bridge(page,{indexPoints:[{id:'ipc',series:'IPC',period:'2026-08',value:'100',publication_date:'2026-09-01',source:'https://example.org/ipc'}]});await page.getByRole('button',{name:'Datos generales',exact:true}).click();await page.getByLabel('Serie del índice',{exact:true}).fill('CAC');await page.getByLabel('Mes del puntaje',{exact:true}).fill('2026-09');await page.getByLabel('Puntaje publicado',{exact:true}).fill('1250.5');await page.getByLabel('Fecha de publicación',{exact:true}).fill('2026-10-10');await page.getByLabel('Enlace de la fuente',{exact:true}).fill('https://example.org/cac');await page.getByRole('button',{name:'Registrar publicación',exact:true}).click();await expect(page.getByRole('cell',{name:'CAC',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Inicio / Obras',exact:true}).click();await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Determinación de precio',exact:true}).click();await page.getByRole('button',{name:'Acuerdo de ajuste del presupuesto',exact:true}).click();
 await page.getByLabel('Aplicar ajuste de índices',{exact:true}).check();await page.getByLabel('Período base del índice',{exact:true}).selectOption('2026-09');await page.getByLabel('Peso %',{exact:true}).fill('60');await page.getByRole('button',{name:'Agregar índice',exact:true}).click();await page.getByLabel('Índice',{exact:true}).nth(1).selectOption('IPC');await page.getByLabel('Período base del índice',{exact:true}).nth(1).selectOption('2026-08');await page.getByLabel('Peso %',{exact:true}).nth(1).fill('40');await page.getByRole('button',{name:'Guardar acuerdo',exact:true}).click();
 const saved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_adjustment_agreement').at(-1).args);expect(saved.definition.base_month).toBe('2026-08');expect(saved.definition.weights).toEqual([{series:'CAC',base_month:'2026-09',weight:'0.6'},{series:'IPC',base_month:'2026-08',weight:'0.4'}]);
});
test('planning starts in PERT and financial overview lives in management',async({page})=>{
 await bridge(page,{certificationOverview:[{cut:'2026-11-20',amount:'1000',next_expenses:'600',remainder:'400',index_status:'Provisorio',collection_date:'2026-11-23',state:'Previsto'}]});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Planificación',exact:true}).click();await expect(page.getByRole('tab',{name:'PERT',exact:true})).toHaveAttribute('aria-selected','true');await expect(page.getByRole('heading',{name:'Certificaciones pactadas',exact:true})).toHaveCount(0);expect(await page.evaluate(()=>window.__calls.some(c=>c.command==='certification_overview'))).toBe(false);await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await page.getByRole('button',{name:'Certificaciones',exact:true}).click();await expect(page.getByRole('heading',{name:'Certificaciones pactadas',exact:true})).toBeVisible();await expect(page.getByRole('columnheader',{name:'Gastos próxima etapa',exact:true})).toBeVisible();
});
test('client draft saves extras and differences and generates preliminary without issuing',async({page})=>{
 await bridge(page,{issued:true,pendingDifferences:[{estimate_id:'estimate-1',source_id:'old-cert',source_number:'CERT-1',delta:'100'}]});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await page.getByRole('button',{name:'Certificaciones',exact:true}).click();await page.getByRole('button',{name:'Modificar avances',exact:true}).click();await page.getByLabel('Avance acumulado Hormigón',{exact:true}).fill('50');await page.getByText('Adicionales y diferencias de ajuste',{exact:true}).click();await page.getByRole('button',{name:'Agregar adicional puntual',exact:true}).click();await page.getByLabel('Descripción',{exact:true}).fill('Movilización extraordinaria');await page.getByLabel('Motivo',{exact:true}).fill('Cambio solicitado');await page.getByLabel('Autorización del comitente',{exact:true}).fill('Orden 18');await page.getByLabel('Importe completo',{exact:true}).fill('500');await page.getByLabel('Ajustar índices',{exact:true}).check();await page.getByLabel(/CERT-1 · Diferencia/).check();await page.getByRole('button',{name:'Generar PRELIMINAR PDF',exact:true}).click();await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='preview_pdf').length)).toBe(1);const saved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_certificate_draft').at(-1).args.draft);expect(saved.operation.reconcile_ids).toEqual(['old-cert']);expect(saved.operation.extras[0]).toMatchObject({description:'Movilización extraordinaria',amount:'500',adjustable:true});expect(await page.evaluate(()=>window.__calls.some(c=>c.command==='issue_certificate_draft'))).toBe(false);
});
test('an existing certification cut moves with a drag and still deletes with one click',async({page})=>{
 await bridge(page,{now:'2026-11-08T12:00:00Z'});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Planificación',exact:true}).click();await page.getByRole('tab',{name:'Gantt',exact:true}).click();await page.getByRole('button',{name:'Marcar cortes de certificación',exact:true}).click();await page.locator('button[data-gantt-date="2026-11-12"]').click();
 await expect(page.locator('.gantt-toolbar')).toContainText('otro clic lo elimina');const cut=page.locator('button[data-gantt-date="2026-11-12"]');await page.locator(".gantt-board").scrollIntoViewIfNeeded();const box=await cut.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+64,box.y+box.height/2,{steps:5});await page.mouse.up();
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='save_project_plan').at(-1).args.plan.finance.cut_dates)).toEqual(['2026-11-14']);await page.locator('button[data-gantt-date="2026-11-14"]').click();await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='save_project_plan').at(-1).args.plan.finance.cut_dates)).toEqual([]);
});
test('agreement stores advance recovery before adjustment independently of indices',async({page})=>{await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await page.getByRole('button',{name:'Certificaciones',exact:true}).click();await page.getByRole('button',{name:'Acuerdo, anticipo y reparo',exact:true}).click();await page.getByLabel('Recuperación de anticipo % (antes del ajuste)',{exact:true}).fill('20');await page.getByLabel('Fondo de reparo %',{exact:true}).fill('5');await page.getByRole('button',{name:'Guardar acuerdo',exact:true}).click();const saved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_adjustment_agreement').at(-1).args);expect(saved.definition).toBe(null);expect(saved.terms.advance_recovery_percent).toBe('20');});
test('material and work quotation requests export clean supplier templates with readable filenames',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await page.getByRole('button',{name:'+ Nueva',exact:true}).click();await page.getByLabel('Nombre de la solicitud',{exact:true}).fill('Corralón casa');await page.locator('[data-request-source] input[type=checkbox]').check();await page.locator('[data-request-source] input[type=number]').fill('20');await page.getByRole('button',{name:'Guardar solicitud',exact:true}).click();await page.getByRole('button',{name:'Planilla para completar precios',exact:true}).click();await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='save_export_file').length)).toBe(1);expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_export_file').at(-1).args.name)).toBe('Corralón casa.xlsx');const req=await page.evaluate(()=>window.__calls.filter(c=>c.command==='create_quotation_request').at(-1).args.request);expect(req.items[0].quantity).toBe('20');expect(req.items[0]).not.toHaveProperty('unit_price');await page.getByRole('button',{name:'Subcontrataciones',exact:true}).click();await page.getByRole('button',{name:'+ Nueva',exact:true}).click();await page.getByLabel('Nombre de la solicitud',{exact:true}).fill('Albañilería');await page.locator('[data-request-source] input[type=checkbox]').check();await page.getByRole('button',{name:'Guardar solicitud',exact:true}).click();expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='create_quotation_request').at(-1).args.request.kind)).toBe('work');
});

test('site book keeps editable drafts, confirms with consent, locks entries and paginates at thirty',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await page.getByRole('button',{name:'Libro de obra',exact:true}).click();await expect(page.getByLabel('Número / referencia',{exact:true})).toHaveCount(0);await page.getByLabel('Descripción del parte',{exact:true}).fill('Se hizo el replanteo');await page.getByRole('button',{name:'Guardar borrador',exact:true}).click();await expect(page.locator('.site-book tbody tr')).toContainText('PAR-0001');await page.getByRole('button',{name:'Editar',exact:true}).click();await page.getByLabel('Descripción del parte',{exact:true}).fill('Replanteo verificado');await page.getByRole('button',{name:'Guardar cambios del borrador',exact:true}).click();page.once('dialog',d=>d.dismiss());await page.getByRole('button',{name:'Confirmar',exact:true}).click();await expect(page.getByRole('button',{name:'Editar',exact:true})).toBeVisible();page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Confirmar',exact:true}).click();await expect(page.getByRole('button',{name:'Editar',exact:true})).toHaveCount(0);await expect(page.locator('.site-book tbody tr')).toContainText('Confirmado');await page.getByRole('button',{name:'PDF de partes confirmados',exact:true}).click();await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='save_export_file').length)).toBe(1);
 await page.evaluate(()=>{const base=window.__siteEntries[0];window.__siteEntries=Array.from({length:31},(_,i)=>({...base,id:'entry-'+i,number:'PAR-'+String(i+1).padStart(4,'0'),description:'Parte '+i}));});await page.getByRole('button',{name:'Materiales y Acopio',exact:true}).click();await page.getByRole('button',{name:'Libro de obra',exact:true}).click();await expect(page.locator('.site-book tbody tr')).toHaveCount(30);await expect(page.locator('.site-book tbody tr').first()).toContainText('PAR-0031');await page.getByRole('button',{name:'Siguiente',exact:true}).click();await expect(page.locator('.site-book tbody tr')).toHaveCount(1);await expect(page.locator('.site-book tbody tr')).toContainText('PAR-0001');await page.setViewportSize({width:1600,height:1000});await page.screenshot({path:test.info().outputPath('cpobras-site-book.png'),fullPage:true});
});
test('quotation prices are edited in the comparison grid, attachments stay with supplier and distribution creates an order',async({page})=>{
 await bridge(page,{materialRequirement:'10',financialReport:{needs:[{resource_id:'resource-1',required:'20',stock:'2',ordered:'5',received:'0',shortage:'18'}]}});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await page.getByRole('button',{name:'+ Nueva',exact:true}).click();await expect(page.locator('.required-material')).toContainText('Acero');await page.locator('[data-request-source] input[type=checkbox]').check();await expect(page.locator('[data-request-source] input[type=number]')).toHaveValue('13');await page.getByLabel('Nombre de la solicitud',{exact:true}).fill('Corralón');await page.getByRole('button',{name:'Guardar solicitud',exact:true}).click();await addQuoteSupplier(page,'supplier-1');const cell=page.locator('[data-quote-cell]');await cell.fill('100');await expect(page.locator('[data-quote-total]')).toContainText('1.300,00');await page.getByRole('button',{name:'Guardar precios',exact:true}).click();await page.locator('[data-action=ops-rfq-provider-menu]').first().click();await page.locator('[data-quote-attachment]').setInputFiles({name:'Oferta.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nOferta')});await expect(page.locator('.quote-provider-actions')).toHaveCount(0);await page.locator('[data-action=ops-rfq-provider-menu]').first().click();await expect(page.getByRole('button',{name:'Oferta.pdf',exact:true})).toBeVisible();await page.getByRole('button',{name:'Distribuir pedido',exact:true}).click();await expect(page.getByRole('dialog',{name:'Distribuir pedido',exact:true})).toContainText('Menor precio');await page.getByRole('button',{name:'Confirmar adjudicación',exact:true}).click();await expect(page.locator('.workflow-card').filter({hasText:'Pedidos a proveedores'})).toContainText('PED-0001');const award=await page.evaluate(()=>window.__calls.filter(c=>c.command==='award_quotation').at(-1).args);expect(award.choices).toHaveLength(1);expect(award.choices[0].quantity).toBe('13');await page.getByRole('button',{name:'Registrar entrega',exact:true}).click();await page.getByLabel('Acero · Pendiente: 13',{exact:true}).fill('5');await page.getByRole('button',{name:'Confirmar recepción',exact:true}).click();await expect(page.locator('.workflow-card').filter({hasText:'Pedidos a proveedores'})).toContainText('Parcial');await page.setViewportSize({width:1800,height:1100});await page.screenshot({path:test.info().outputPath('cpobras-material-quotes.png'),fullPage:true});
});
test('only the open client certificate is editable in one chronological table',async({page})=>{
 await bridge(page,{issued:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await page.getByRole('button',{name:'Certificaciones',exact:true}).click();await expect(page.getByRole('button',{name:'Modificar avances',exact:true})).toHaveCount(1);await expect(page.getByText('Certificados de avance',{exact:true})).toHaveCount(0);await expect(page.locator('.operations-page .data-grid')).toHaveCount(1);await expect(page.getByLabel('Inicio del período',{exact:true})).toHaveCount(0);await expect(page.locator('.data-grid')).toContainText('Pendiente');await page.getByRole('button',{name:'Modificar avances',exact:true}).click();await expect(page.getByLabel('Desde',{exact:true})).not.toBeEditable();await expect(page.getByLabel('Hasta',{exact:true})).not.toBeEditable();
});

test('subcontracts have their own request matrix and open contractor certificates from the awarded contract',async({page})=>{
 await bridge(page,{issued:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await page.getByRole('button',{name:'Subcontrataciones',exact:true}).click();await expect(page.getByRole('button',{name:'Por materiales',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'+ Nueva',exact:true}).click();await page.getByLabel('Nombre de la solicitud',{exact:true}).fill('Albañilería');await page.locator('[data-request-source] input[type=checkbox]').check();await page.getByRole('button',{name:'Guardar solicitud',exact:true}).click();await addQuoteSupplier(page,'supplier-1');await page.locator('[data-quote-cell]').fill('40');await page.getByRole('button',{name:'Guardar precios',exact:true}).click();await page.getByRole('button',{name:'Distribuir pedido',exact:true}).click();await page.getByLabel('Aporta ejecución física (desmarcar apoyos, alquileres y servicios)',{exact:true}).uncheck();await page.getByRole('combobox',{name:'Frecuencia de pago',exact:true}).selectOption('weekly');await expect(page.getByLabel('Aporta ejecución física (desmarcar apoyos, alquileres y servicios)',{exact:true})).not.toBeChecked();await page.getByLabel('Aporta ejecución física (desmarcar apoyos, alquileres y servicios)',{exact:true}).check();await page.getByRole('button',{name:'Confirmar adjudicación',exact:true}).click();await expect(page.getByRole('heading',{name:'Subcontratos adjudicados',exact:true})).toBeVisible();await page.getByRole('button',{name:'Certificar avances / pagos',exact:true}).click();await page.getByRole('button',{name:'Modificar avances del contratista',exact:true}).click();await expect(page.getByRole('dialog',{name:'Modificar avances',exact:true})).toContainText('Contratista');const draft=await page.evaluate(()=>window.__calls.filter(c=>c.command==='open_certificate_draft').at(-1).args);expect(draft.contractId).toBeTruthy();await page.setViewportSize({width:1600,height:1000});await page.screenshot({path:test.info().outputPath('cpobras-subcontracts.png'),fullPage:true});
});

test('requests can be edited from the list and saved supplier prices survive edits',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await page.getByRole('button',{name:'+ Nueva',exact:true}).click();await page.getByLabel('Nombre de la solicitud',{exact:true}).fill('Corralón editable');await page.locator('[data-request-source] input[type=checkbox]').check();await page.locator('[data-request-source] input[type=number]').fill('4');await page.getByRole('button',{name:'Guardar solicitud',exact:true}).click();await addQuoteSupplier(page,'supplier-1');await page.locator('[data-quote-cell]').fill('25');await expect(page.locator('[data-quote-save-state]')).toHaveText('Cambios sin guardar');await page.getByRole('button',{name:'Guardar precios',exact:true}).click();await expect(page.locator('[data-quote-save-state]')).toHaveText('Precios guardados');await page.getByRole('button',{name:'Editar solicitud Corralón editable',exact:true}).click();await expect(page.getByRole('dialog',{name:'Solicitud de cotización',exact:true})).toContainText('Editar solicitud');await expect(page.getByRole('combobox',{name:'Moneda',exact:true})).toBeDisabled();await page.locator('[data-request-source] input[type=number]').fill('6');await page.getByRole('button',{name:'Guardar cambios',exact:true}).click();await expect(page.locator('[data-quote-cell]')).toHaveValue('25');await expect(page.locator('[data-quote-total]')).toContainText('150,00');
 await page.locator('[data-action=ops-rfq-provider-menu]').first().click();page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Quitar proveedor',exact:true}).click();await expect(page.locator('[data-quote-cell]')).toHaveCount(0);await page.getByRole('button',{name:'Libro de obra',exact:true}).click();await page.getByRole('button',{name:'Materiales y Acopio',exact:true}).click();await expect(page.locator('[data-quote-cell]')).toHaveCount(0);await addQuoteSupplier(page,'supplier-1');await expect(page.locator('[data-quote-cell]')).toHaveValue('25');
});
test('valid supplier prices autosave on navigation and persist between management and planning',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await page.getByRole('button',{name:'+ Nueva',exact:true}).click();await page.getByLabel('Nombre de la solicitud',{exact:true}).fill('Precios');await page.locator('[data-request-source] input[type=checkbox]').check();await page.getByRole('button',{name:'Guardar solicitud',exact:true}).click();await addQuoteSupplier(page,'supplier-1');
 await page.locator('[data-quote-cell]').fill('123');await page.getByRole('button',{name:'Libro de obra',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Libro de obra',exact:true})).toBeVisible();
 await expect(page.getByRole('dialog',{name:'Precios sin guardar',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Materiales y Acopio',exact:true}).click();await expect(page.locator('[data-quote-cell]')).toHaveValue('123');
 await page.locator('[data-quote-cell]').fill('456');await page.getByRole('button',{name:'Planificación',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Planificación de obras',exact:true})).toBeVisible();await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await expect(page.locator('[data-quote-cell]')).toHaveValue('456');
});

test('a failed save in the navigation dialog keeps prices and prevents leaving',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await page.getByRole('button',{name:'+ Nueva',exact:true}).click();await page.getByLabel('Nombre de la solicitud',{exact:true}).fill('Validar precios');await page.locator('[data-request-source] input[type=checkbox]').check();await page.getByRole('button',{name:'Guardar solicitud',exact:true}).click();await addQuoteSupplier(page,'supplier-1');await page.locator('[data-quote-cell]').fill('-1');await page.getByRole('button',{name:'Libro de obra',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Precios sin guardar',exact:true});await dialog.getByRole('button',{name:'Guardar y continuar',exact:true}).click();await expect(dialog.getByRole('alert')).toContainText('Ingresá precios unitarios positivos');await expect(page.getByRole('heading',{name:'Libro de obra',exact:true})).toHaveCount(0);await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();await expect(page.locator('[data-quote-cell]')).toHaveValue('-1');await page.locator('[data-quote-cell]').fill('10');await page.getByRole('button',{name:'Guardar precios',exact:true}).click();await expect(page.locator('[data-quote-save-state]')).toHaveText('Precios guardados');
});

test('PERT eraser stages dependency and node removal, cancel restores, done saves clean references',async({page})=>{
 await bridge(page,{twoLines:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 await page.getByRole('button',{name:'Planificación',exact:true}).click();
 await page.getByRole('button',{name:'Añadir',exact:true}).first().click();await page.getByRole('button',{name:'Añadir',exact:true}).first().click();await page.getByRole('button',{name:'Organizar nodos',exact:true}).click();
 const nodes=page.locator('.pert-node');const ids=await nodes.evaluateAll(rows=>rows.map(r=>r.dataset.pertNode));
 await page.locator(`[data-pert-out="${ids[0]}"]`).click();await page.locator(`[data-pert-in="${ids[1]}"]`).click();
 const saves=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_project_plan').length);
 await page.getByRole('button',{name:'Quitar',exact:true}).click();
 await page.locator(`[data-pert-node="${ids[0]}"] header`).click();
 await expect(nodes).toHaveCount(1);await expect(page.locator('.pert-edge')).toHaveCount(0);
 expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_project_plan').length)).toBe(saves);
 await page.getByRole('button',{name:'Cancelar',exact:true}).click();await expect(nodes).toHaveCount(2);await expect(page.locator('.pert-edge')).toHaveCount(1);
 await page.getByRole('button',{name:'Quitar',exact:true}).click();await page.locator(`[data-pert-node="${ids[0]}"] header`).click();
 await page.getByRole('button',{name:'Listo',exact:true}).click();
 const saved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_project_plan').at(-1).args.plan);
 expect(saved.tasks).toHaveLength(1);expect(saved.tasks[0].predecessors).toEqual([]);expect(saved.presentation[ids[0]]).toBeUndefined();
 await expect(page.getByRole('button',{name:'Añadir',exact:true})).toHaveCount(1);
});
test('mini map zoom follows the wheel and PERT inserts nodes in its visible center',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 await page.getByRole('button',{name:'Proyecto',exact:true}).click();
 const map=page.locator('[data-work-map]');const oldTile=await map.locator('.map-tile').first().getAttribute('src');
 await map.hover();await page.mouse.wheel(0,-100);await expect(map.locator('.map-tile').first()).not.toHaveAttribute('src',oldTile);
 await page.locator('[data-action=manage-dashboard-budget]').first().click();await page.getByRole('button',{name:'Planificación',exact:true}).click();
 const viewport=page.locator('[data-pert-viewport]');const box=await viewport.boundingBox();
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.wheel(0,180);
 await expect(page.locator('[data-pert-zoom]')).not.toHaveText('100 %');
 await page.getByRole('button',{name:'Añadir',exact:true}).first().click();
 const node=await page.locator('.pert-node').boundingBox();expect(Math.abs(node.x+node.width/2-box.x-box.width/2)).toBeLessThan(10);expect(Math.abs(node.y+node.height/2-box.y-box.height/2)).toBeLessThan(25);
});

test('supplier movement dialogs are compact, submit inline edits and attach receipt and payment proofs',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 await page.evaluate(()=>{window.__supplierOrders=[{document:{id:'order',kind:'purchase_order',number:'PED-0099',partner_id:'supplier-1',currency:'ARS',amount:'1000',estimate_id:'estimate-1',due_date:'2026-11-20',lines:[{resource_id:'resource-1',description:'Acero',quantity:'10',unit_price:'100'}]},lines:[{source_id:'resource-1',description:'Acero',quantity:'10',unit_price:'100',received:'0',remaining:'10',vendor_stock:'0',requested:'0'}],paid:'0',cash_paid:'0',pending_payment:'1000',payment_state:'Pendiente',delivery_state:'Solicitado',editable:true,revision:0,supplier_credit:'0',files:[]}];});
 await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();
 await page.getByRole('button',{name:'Editar pedido',exact:true}).click();
 let dialog=page.getByRole('dialog',{name:'Editar pedido',exact:true});await expect(dialog).toBeVisible();
 await dialog.getByLabel('Cantidad',{exact:true}).fill('12');await dialog.getByRole('button',{name:'Guardar cambios',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='record_supplier_movement').length)).toBe(1);
 expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='record_supplier_movement').at(-1).args.movement.lines[0].quantity)).toBe('12');
 await page.getByRole('button',{name:'Registrar entrega',exact:true}).click();dialog=page.getByRole('dialog',{name:'Registrar entrega',exact:true});
 expect((await dialog.boundingBox()).width).toBeLessThan(700);
 await dialog.getByLabel(/Acero · Pendiente/).fill('2');await dialog.locator('[name=proof]').setInputFiles({name:'remito-firmado.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 prueba')});
 await dialog.getByRole('button',{name:'Confirmar recepción',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='receive_material_order_with_proof').at(-1)?.args.proof?.name)).toBe('remito-firmado.pdf');await expect(dialog).toHaveCount(0);
 await page.getByRole('button',{name:'Registrar pago',exact:true}).click();dialog=page.getByRole('dialog',{name:'Registrar pago',exact:true});expect((await dialog.boundingBox()).width).toBeLessThan(700);
 await dialog.locator('[name=proof]').setInputFiles({name:'recibo.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 prueba')});await dialog.getByRole('button',{name:'Registrar pago',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='material_payment_with_proof').at(-1)?.args.proof?.name)).toBe('recibo.pdf');await expect(dialog).toHaveCount(0);
 await page.getByRole('button',{name:'Declarar acopio existente',exact:true}).click();await expect(page.getByRole('dialog',{name:'Declarar acopio existente',exact:true})).toBeVisible();
});

test('pending batch: closed calendar, return navigation and live certificate footer',async({page})=>{
 await bridge(page,{issued:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 const nav=page.getByRole('navigation',{name:'Navegación principal'});const labels=await nav.getByRole('button').allTextContents();expect(labels.slice(0,2)).toEqual(['← Inicio','Proyecto']);
 await page.getByRole('button',{name:'Planificación',exact:true}).click();await page.getByRole('tab',{name:'Gantt',exact:true}).click();
 const calendar=page.locator('.planning-calendar');await calendar.locator('summary').first().click();await page.getByRole('button',{name:'Guardar calendario',exact:true}).click();await calendar.locator('summary').first().click();
 await page.getByRole('button',{name:'Marcar cortes de certificación',exact:true}).click();await expect(calendar).not.toHaveAttribute('open','');await page.locator('[data-action=plan-finance-mark]').click();await expect(calendar).not.toHaveAttribute('open','');
 await page.getByRole('button',{name:'Proyecto',exact:true}).click();await expect(page.getByRole('button',{name:'Ir al presupuesto: Presupuesto inicial',exact:true})).toBeVisible();await page.getByRole('button',{name:'Ir al presupuesto: Presupuesto inicial',exact:true}).click();
 await expect(page.getByLabel('Estado del presupuesto',{exact:true})).toHaveValue('issued');
 await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await page.getByRole('button',{name:'Certificaciones',exact:true}).click();await page.getByRole('button',{name:'Modificar avances',exact:true}).click();
 const editor=page.getByRole('dialog',{name:'Modificar avances',exact:true});await editor.getByLabel('Avance acumulado Hormigón',{exact:true}).fill('50');await expect(editor.locator('[data-certificate-totals]')).toContainText('100,00');
 expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_certificate_draft').length)).toBe(0);
 await expect(editor.locator('.certificate-body')).toHaveCSS('overflow-y','auto');await expect(editor.locator('[data-certificate-totals]')).toBeVisible();
 await editor.getByText('Adicionales y diferencias de ajuste',{exact:true}).click();await editor.getByRole('button',{name:'Agregar adicional puntual',exact:true}).click();await editor.getByLabel('Avance acumulado Hormigón',{exact:true}).blur();
 await editor.getByRole('button',{name:'Cerrar',exact:true}).click();await page.getByRole('button',{name:'Modificar avances',exact:true}).click();await expect(editor).toBeVisible();
});

test('certificate regression: reopening recalculates saved percentages, measurements have columns and signed zero exports',async({page})=>{
 await bridge(page,{issued:true,signedZeroAdvance:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();await page.getByRole('button',{name:'Certificaciones',exact:true}).click();await page.getByRole('button',{name:'Modificar avances',exact:true}).click();
 const editor=page.getByRole('dialog',{name:'Modificar avances',exact:true});await editor.getByLabel('Avance acumulado Hormigón',{exact:true}).fill('50');await editor.getByLabel('Avance acumulado Hormigón',{exact:true}).blur();await editor.getByRole('button',{name:'Cerrar',exact:true}).click();
 await page.evaluate(()=>{const d=window.__certDrafts[0];d.operation.lines=[];d.operation.calculated={};d.operation.amount='0';});
 await page.getByRole('button',{name:'Modificar avances',exact:true}).click();
 await expect(editor.getByLabel('Avance acumulado Hormigón',{exact:true})).toHaveValue('50');
 await expect(editor.locator('[data-certificate-totals]')).toContainText('100,00');
 await expect(editor.getByRole('columnheader',{name:'Unidad',exact:true})).toBeVisible();await expect(editor.getByRole('columnheader',{name:'Cantidad contratada',exact:true})).toBeVisible();
 await expect(editor.locator('.certificate-quantity')).toHaveText('2');await expect(editor.locator('.certificate-unit')).toHaveText('m³');
 await editor.getByLabel('Avance acumulado Hormigón',{exact:true}).fill('70');await expect(editor.locator('[data-cert-amount]')).toHaveText('140,00');await expect(editor.locator('[data-cert-period]')).toHaveText('70');await expect(editor.locator('[data-certificate-totals]')).toContainText('140,00');
 await editor.getByRole('button',{name:'Generar PRELIMINAR PDF',exact:true}).click();await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='preview_pdf').length)).toBe(1);
 page.once('dialog',d=>d.accept());await editor.getByRole('button',{name:'Emitir certificado aprobado',exact:true}).click();await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='issue_certificate_draft').length)).toBe(1);await expect(page.getByRole('heading',{name:'Certificados definitivos'})).toBeVisible();await page.getByRole('button',{name:'Ver PDF',exact:true}).last().click();await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='preview_pdf').length)).toBe(2);
});

test('procurement layout: compact unit and quantity columns preserve supplier space and item prices',async({page})=>{
 await page.setViewportSize({width:1600,height:1000});await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 await page.evaluate(()=>{
  window.__quotationRequests=[{id:'request-layout',project_id:'10000000-0000-4000-8000-000000000001',estimate_id:null,kind:'material',title:'Corralón',number:'SOL-0001',date:'2026-11-10',currency:'ARS',scope:'Materiales',delivery:'',payment:'',validity:'',taxes:'Sin IVA',items:[{id:'item-layout',source_id:'resource-1',description:'Acero',unit:'kg',quantity:'20'}]}];
  window.__responses=Array.from({length:4},(_,i)=>({id:'response-'+i,request_id:'request-layout',supplier_id:i===0?'supplier-1':'supplier-'+(i+1),revision:1,reference:'',terms:'',prices:[{row_id:'item-layout',unit_price:'50',notes:''}]}));
  window.__supplierOrders=[{document:{id:'order-layout',kind:'purchase_order',number:'PED-0001',partner_id:'supplier-1',currency:'ARS',amount:'1000',estimate_id:'estimate-1',due_date:'2026-11-20',lines:[{resource_id:'resource-1',description:'Acero',quantity:'20',unit_price:'50'}]},lines:[{source_id:'resource-1',description:'Acero',quantity:'20',unit_price:'50',received:'5',remaining:'15',vendor_stock:'0',requested:'0'}],paid:'0',cash_paid:'0',pending_payment:'1000',payment_state:'Pendiente',delivery_state:'Parcial',editable:false,revision:0,supplier_credit:'0',files:[]}];
 });
 await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();const matrix=page.locator('.quotation-matrix');
 await expect(matrix.locator('th.quote-provider')).toHaveCount(4);const unit=await matrix.locator('th.quote-unit').boundingBox(),quantity=await matrix.locator('th.quote-quantity').boundingBox(),provider=await matrix.locator('th.quote-provider').first().boundingBox();expect(unit.width).toBeLessThan(80);expect(quantity.width).toBeLessThan(140);expect(provider.width).toBeGreaterThanOrEqual(170);
 await page.getByText('1 materiales',{exact:true}).click();const item=page.locator('.order-line-item');await expect(item).toContainText('Cantidad: 20');await expect(item).toContainText('Unitario sin IVA: ARS 50,00');await expect(item).toContainText('Subtotal sin IVA: ARS 1.000,00');await expect(item).toContainText('5 recibidos · Pendiente: 15');
});

test('delivery requests enforce exact available stock and offer Todo',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 await page.evaluate(()=>{window.__supplierOrders=[{document:{id:'order',kind:'purchase_order',number:'PED-0099',partner_id:'supplier-1',currency:'ARS',amount:'1000',estimate_id:'estimate-1',due_date:'2026-11-20',lines:[{resource_id:'resource-1',description:'Acero',quantity:'10',unit_price:'100'}]},lines:[{source_id:'resource-1',description:'Acero',quantity:'10',unit_price:'100',received:'0',remaining:'10',vendor_stock:'2.50000001',requested:'0.10000001'}],paid:'0',cash_paid:'0',pending_payment:'1000',payment_state:'Pendiente',delivery_state:'Solicitado',editable:true,revision:0,supplier_credit:'0',files:[]}];});
 await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();
 await page.getByRole('button',{name:'Solicitar entrega',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Solicitar entrega',exact:true});
 const quantity=dialog.locator('[data-movement-quantity]');
 await expect(quantity).toHaveAttribute('max','2.40000000');
 await quantity.fill('10');
 await expect(dialog.locator('[data-quantity-error]')).toContainText('No puede superar el máximo disponible');
 await dialog.getByRole('button',{name:'Todo',exact:true}).click();
 await expect(quantity).toHaveValue('2.40000000');
 await expect(dialog.locator('[data-quantity-error]')).toBeEmpty();
 await dialog.getByRole('button',{name:'Confirmar',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='record_supplier_movement').length)).toBe(1);
 expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='record_supplier_movement').at(-1).args.movement.quantities['resource-1'])).toBe('2.40000000');
});

test('paid orders open compact read-only details',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 await page.evaluate(()=>{window.__supplierOrders=[{document:{id:'order',kind:'purchase_order',number:'PED-0099',partner_id:'supplier-1',currency:'ARS',amount:'1000',estimate_id:'estimate-1',due_date:'2026-11-20',lines:[{resource_id:'resource-1',description:'Acero',quantity:'10',unit_price:'100'}]},lines:[{source_id:'resource-1',description:'Acero',quantity:'10',unit_price:'100',received:'0',remaining:'10',vendor_stock:'0',requested:'0'}],paid:'0',cash_paid:'0',pending_payment:'1000',payment_state:'Pendiente',delivery_state:'Solicitado',editable:false,revision:0,supplier_credit:'0',files:[]}];});
 await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();
 await page.getByRole('button',{name:'Ver pedido',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Ver pedido',exact:true});
 await expect(dialog.getByLabel('Cantidad',{exact:true})).toBeDisabled();
 await expect(dialog.getByLabel('Precio unitario sin IVA',{exact:true})).toBeDisabled();
 await expect(dialog.getByRole('button',{name:'Guardar cambios',exact:true})).toHaveCount(0);
 await expect(dialog.getByRole('button',{name:'Agregar material',exact:true})).toBeHidden();
 const close=await dialog.getByRole('button',{name:'Cerrar',exact:true}).boundingBox();
 expect(close.width).toBeLessThan(120);
});

test('delivery quantities update immediately and direct receipt reduces later request capacity',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 await page.evaluate(()=>{window.__supplierOrders=[{document:{id:'order',kind:'purchase_order',number:'PED-0099',partner_id:'supplier-1',currency:'ARS',amount:'1000',estimate_id:'estimate-1',due_date:'2026-11-20',lines:[{resource_id:'resource-1',description:'Acero',quantity:'10',unit_price:'100'}]},lines:[{source_id:'resource-1',description:'Acero',quantity:'10',unit_price:'100',received:'0',remaining:'10',vendor_stock:'10',requested:'0'}],paid:'0',cash_paid:'0',pending_payment:'1000',payment_state:'Pendiente',delivery_state:'Solicitado',editable:true,revision:0,supplier_credit:'0',files:[]}];});
 await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();
 const details=page.locator('[data-order-details="order"]');
 await details.locator('summary').click();
 await expect(details).toContainText('Disponible para solicitar: 10');
 await page.getByRole('button',{name:'Registrar entrega',exact:true}).click();
 let dialog=page.getByRole('dialog',{name:'Registrar entrega',exact:true});
 await dialog.getByLabel(/Acero · Pendiente/).fill('3');
 await dialog.getByRole('button',{name:'Confirmar recepción',exact:true}).click();
 await expect(details).toHaveAttribute('open','');
 await expect(details).toContainText('3 recibidos · Pendiente: 7');
 await expect(details).toContainText('Disponible para solicitar: 7');
 await page.getByRole('button',{name:'Solicitar entrega',exact:true}).click();
 dialog=page.getByRole('dialog',{name:'Solicitar entrega',exact:true});
 await expect(dialog.locator('[data-movement-quantity]')).toHaveAttribute('max','7');
 await dialog.getByRole('button',{name:'Todo',exact:true}).click();
 await dialog.getByRole('button',{name:'Confirmar',exact:true}).click();
 await expect(details).toContainText('Solicitado por recibir: 7');
 await expect(details).toContainText('Disponible para solicitar: 0');
 await page.getByRole('button',{name:'Registrar entrega',exact:true}).click();
 dialog=page.getByRole('dialog',{name:'Registrar entrega',exact:true});
 await dialog.getByLabel(/Acero · Pendiente/).fill('2');
 await dialog.getByRole('button',{name:'Confirmar recepción',exact:true}).click();
 await expect(details).toContainText('5 recibidos · Pendiente: 5');
 await expect(details).toContainText('En proveedor (total): 5');
 await expect(details).toContainText('Solicitado por recibir: 5');
 await expect(details).toContainText('Disponible para solicitar: 0');
});


test('certificate accumulated quantity and percentage sync both ways and survive saving',async({page})=>{
 await bridge(page,{issued:true});
 await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();
 await page.getByRole('button',{name:'Certificaciones',exact:true}).click();
 await page.getByRole('button',{name:'Modificar avances',exact:true}).click();
 const quantity=page.getByLabel('Cantidad acumulada Hormigón',{exact:true});
 const percent=page.getByLabel('Avance acumulado Hormigón',{exact:true});
 await expect(quantity).toHaveValue('0');
 await quantity.fill('1');
 await expect(percent).toHaveValue('50');
 await percent.fill('25');
 await expect(quantity).toHaveValue('0.5');
 await quantity.fill('2');
 await expect(percent).toHaveValue('100');
 await quantity.blur();
 await expect(quantity).toHaveValue('2');
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='save_certificate_draft').at(-1)?.args.draft.progress[0].accumulated_quantity)).toBe('2');
 await page.getByRole('button',{name:'Cerrar',exact:true}).click();
 await page.getByRole('button',{name:'Modificar avances',exact:true}).click();
 await expect(quantity).toHaveValue('2');
 await expect(percent).toHaveValue('100');
});


test('certificate shows two decimal places without changing exact accumulated quantity',async({page})=>{
 await bridge(page,{issued:true,lineQuantity:'3'});
 await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();
 await page.getByRole('button',{name:'Certificaciones',exact:true}).click();
 await page.getByRole('button',{name:'Modificar avances',exact:true}).click();
 const quantity=page.getByLabel('Cantidad acumulada Hormigón',{exact:true});
 const percent=page.getByLabel('Avance acumulado Hormigón',{exact:true});
 await quantity.fill('1');await expect(percent).toHaveValue('33.33');
 await expect(page.locator('[data-cert-period]')).toHaveText('33,33');
 await quantity.blur();
 await expect(percent).toHaveValue('33.33');await expect(quantity).toHaveValue('1');
 await expect.poll(()=>page.evaluate(()=>window.__calls.some(c=>c.command==='save_certificate_draft'))).toBe(true);
 const saved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_certificate_draft').at(-1).args.draft.progress[0]);
 expect(saved.accumulated_quantity).toBe('1');expect(saved.accumulated_percent).toBe('33.3333333333333333');
 await percent.fill('33.33');await expect(quantity).toHaveValue('0.99');
 await percent.blur();
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='save_certificate_draft').at(-1)?.args.draft.progress[0].accumulated_percent)).toBe('33.33');
 const percentage=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_certificate_draft').at(-1).args.draft.progress[0]);
 expect(percentage.accumulated_quantity).toBeNull();expect(percentage.accumulated_percent).toBe('33.33');
});

test('subcontract certificate popup keeps margins and actions within its scrollable table',async({page})=>{
 const contract={id:'contract-layout',kind:'subcontract',number:'CONT-0001',project_id:'10000000-0000-4000-8000-000000000001',estimate_id:'estimate-1',partner_id:'supplier-1',amount:'200',currency:'ARS',lines:[],contract_terms:{start:'2026-11-01'}};
 const certificate={id:'sub-layout',kind:'subcertificate',number:'SUB-0001',reference_id:contract.id,estimate_id:'estimate-1',amount:'100',currency:'ARS',period_start:'2026-11-01',period_end:'2026-11-09'};
 await bridge(page,{issued:true,operations:[contract,certificate]});
 await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 await page.evaluate(contract=>{window.__supplierOrders=[{document:contract,lines:[],paid:'0',pending_payment:'200',payment_state:'Pendiente',delivery_state:'Parcial',editable:false,revision:0,files:[]}];},contract);
 await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();
 await page.getByRole('button',{name:'Subcontrataciones',exact:true}).click();
 await page.getByRole('button',{name:'Certificar avances / pagos',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Certificados del subcontrato',exact:true});
 await expect(dialog).toBeVisible();await expect(dialog).toHaveCSS('padding-left','20px');
 await expect(dialog.locator('.contract-certificates-table')).toHaveCSS('overflow-x','auto');
 const bounds=await dialog.boundingBox(), close=await dialog.getByRole('button',{name:'Cerrar',exact:true}).boundingBox();
 expect(bounds.width).toBeGreaterThan(620);expect(close.x+close.width).toBeLessThanOrEqual(bounds.x+bounds.width-15);
 await expect(dialog.getByRole('button',{name:'Registrar pago del certificado',exact:true})).toBeVisible();
 await page.setViewportSize({width:760,height:640});
 const narrow=await dialog.boundingBox();expect(narrow.x).toBeGreaterThanOrEqual(15);expect(narrow.x+narrow.width).toBeLessThanOrEqual(745);
});


async function resourceImportWorkbook(rows){
 const {default:writeExcelFile}=await import('write-excel-file/universal');
 const blob=await writeExcelFile([{sheet:'Insumos',data:rows.map(row=>row.map(value=>({value:String(value),type:String})))}]).toBlob();
 return Buffer.from(await blob.arrayBuffer());
}

test('resource library downloads an Excel template and imports materials and labor after preview',async({page})=>{
 const headers=['Código','Descripción','Tipo','Unidad','Precio ARS'];
 const buffer=await resourceImportWorkbook([headers,['MAT-NUEVO','Cemento para prueba','MAT','bolsa','1234.56'],['','Oficial para prueba','MO','h','']]);
 await bridge(page);await page.getByRole('button',{name:'Insumos',exact:true}).first().click();
 await page.getByRole('button',{name:'Descargar listado',exact:true}).click();
 const {parseExcel}=await import('../../src/services/exchange.js');
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='save_export_file').length)).toBe(1);
 const template=await page.evaluate(()=>window.__calls.find(c=>c.command==='save_export_file').args);
 expect(template.name).toBe('Listado_insumos_CPOBRAS.xlsx');
 expect(template.openAfter).toBe(false);
 expect(await parseExcel(Uint8Array.from(template.bytes))).toEqual([headers,['MAT-1','Acero','Material','kg','100']]);
 await page.getByRole('button',{name:'Importar Excel',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Importar biblioteca de insumos',exact:true});
 await dialog.getByLabel('Fecha de los precios',{exact:true}).fill('2026-11-09');
 await dialog.getByLabel('Archivo Excel (.xlsx)',{exact:true}).setInputFiles({name:'insumos.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer});
 await expect(dialog.getByRole('button',{name:'Importar 2 insumos',exact:true})).toBeEnabled();
 await expect(dialog.locator('tbody')).toContainText('Mano de obra');
 await expect(dialog.locator('tbody')).toContainText('Sin precio');
 expect(await page.evaluate(()=>window.__calls.some(c=>c.command==='import_resources'))).toBe(false);
 await page.screenshot({path:test.info().outputPath('cpobras-resource-import.png'),fullPage:true});
 await dialog.getByRole('button',{name:'Importar 2 insumos',exact:true}).click();
 await expect(dialog).toHaveCount(0);
 await expect(page.locator('.list-table-pane')).toContainText('Cemento para prueba');
 await expect(page.locator('.list-table-pane')).toContainText('Oficial para prueba');
 const imported=await page.evaluate(()=>window.__calls.find(c=>c.command==='import_resources').args);
 expect(imported.rows).toEqual([{code:'MAT-NUEVO',description:'Cemento para prueba',kind:'material',unit:'bolsa',price:'1234.56'},{code:'',description:'Oficial para prueba',kind:'labor',unit:'h',price:null}]);
 expect(imported.effectiveDate).toBe('2026-11-09');
});

test('resource library blocks invalid and duplicate Excel rows before saving',async({page})=>{
 const buffer=await resourceImportWorkbook([['Código','Descripción','Tipo','Unidad','Precio ARS'],['MAT-1','Repetido','Material','kg','10'],['OTRO','Precio negativo','Material','kg','-5']]);
 await bridge(page);await page.getByRole('button',{name:'Insumos',exact:true}).first().click();
 await page.getByRole('button',{name:'Importar Excel',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Importar biblioteca de insumos',exact:true});
 await dialog.getByLabel('Archivo Excel (.xlsx)',{exact:true}).setInputFiles({name:'errores.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer});
 await expect(dialog).toContainText('El código ya existe o está repetido');
 await expect(dialog).toContainText('Precio inválido');
 await expect(dialog.getByRole('button',{name:'Importar 2 insumos',exact:true})).toBeDisabled();
 expect(await page.evaluate(()=>window.__calls.some(c=>c.command==='import_resources'))).toBe(false);
 await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
});


test('deleting the last takeoff refreshes the badge and restores the manual quantity',async({page})=>{
 await bridge(page,{restorableTakeoff:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 const line=page.locator('.line-row').filter({hasText:'Hormigón'});
 await expect(line.locator('.metrado-tag')).toBeVisible();
 await expect(page.getByRole('button',{name:'Duplicar',exact:true})).toHaveCount(0);
 await expect(page.locator('[data-action=refresh-draft-costs]')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Comparar',exact:true})).toHaveCount(0);
 await page.getByRole('tab',{name:'Metrados',exact:true}).click();
 page.once('dialog',d=>d.accept());await page.locator('[data-action=delete-takeoff]').click();
 await expect(line.locator('.metrado-tag')).toHaveCount(0);
 await expect(line.locator('td').nth(3)).toHaveText('2');
 await expect(page.getByText('Todavía no hay mediciones.',{exact:true})).toBeVisible();
 await expect(line.locator('.partial')).toHaveText('200,00');
});

test('budget resource tab lists only used resources and ACU owns the resource picker',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 await page.getByRole('tab',{name:'Insumos',exact:true}).click();
 await expect(page.getByRole('button',{name:'Asignar',exact:true})).toHaveCount(0);
 await expect(page.getByText('Todavía no hay insumos en este presupuesto.',{exact:false})).toBeVisible();
 await expect(page.getByRole('button',{name:'＋ Agregar insumo',exact:true})).toHaveCount(0);await page.getByRole('tab',{name:'ACU',exact:true}).click();
 await page.getByRole('button',{name:'＋ Agregar insumo',exact:true}).click();
 await page.getByRole('combobox',{name:'Buscar insumo 1'}).fill('acero');
 await page.getByRole('option',{name:'MAT-1 · Acero (kg)'}).click();await page.getByRole('button',{name:'Guardar',exact:true}).click();
 await page.evaluate(async()=>{await window.__TAURI_INTERNALS__.invoke('create_resource',{code:'UNUSED',description:'Material ajeno al presupuesto',unit:'kg',kind:'material',price:'50'});});
 await page.getByRole('tab',{name:'Insumos',exact:true}).click();
 await expect(page.getByRole('button',{name:'Asignar',exact:true})).toHaveCount(0);
 await expect(page.locator('.mini-table')).toContainText('Acero');
 await expect(page.locator('.mini-table')).not.toContainText('Material ajeno al presupuesto');
});


async function addQuoteSupplier(page,id) {
 await page.getByRole('button',{name:'Agregar proveedor',exact:true}).click();
 await page.locator(`[data-action="ops-rfq-add-provider"][data-id="${id}"]`).click();
}

test('supplier cost analysis card groups columns and adds providers from searchable header picker',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();
 await page.getByRole('button',{name:'+ Nueva',exact:true}).click();await page.getByLabel('Nombre de la solicitud',{exact:true}).fill('Comparativa compacta');
 await page.locator('[data-request-source] input[type=checkbox]').check();await page.getByRole('button',{name:'Guardar solicitud',exact:true}).click();
 const card=page.locator('.rfq-cost-analysis');await expect(card.locator(':scope>summary')).toHaveText('Análisis de costos de proveedores');
 await expect(page.getByRole('columnheader',{name:'Proveedores',exact:true})).toBeVisible();
 const plus=page.getByRole('button',{name:'Agregar proveedor',exact:true});await expect(plus).toHaveAttribute('title','Agregar proveedor');
 await plus.click();const picker=page.getByRole('dialog',{name:'Seleccionar proveedor',exact:true});
 await picker.getByRole('combobox',{name:'Buscar proveedor',exact:true}).fill('no existe');await expect(picker.getByRole('option')).toHaveCount(0);
 await picker.getByRole('combobox',{name:'Buscar proveedor',exact:true}).fill('');await picker.locator('[data-id="supplier-1"]').click();
 await expect(page.locator('th.quote-provider')).toHaveCount(1);await expect(picker).toHaveCount(0);
 await expect(page.locator('[name=rfq-add-supplier]')).toHaveCount(0);await expect(page.locator('[data-response-term=reference]')).toHaveCount(0);
 await page.locator('[data-quote-cell]').fill('100');await page.locator('[data-response-term=terms]').fill('Entrega en obra');
 await page.locator('[data-action=ops-rfq-provider-menu]').click();
 const menu=page.locator('.quote-provider-actions');await expect(menu.getByRole('button',{name:'Asignar todo a este proveedor',exact:true})).toBeVisible();
 await expect(menu.locator('[data-quote-import]')).toHaveCount(1);await expect(menu.locator('[data-quote-attachment]')).toHaveCount(1);
 await page.keyboard.press('Escape');await expect(menu).toHaveCount(0);await expect(page.locator('[data-response-term=terms]')).toHaveValue('Entrega en obra');
 await page.getByRole('button',{name:'Guardar precios',exact:true}).click();
 const saved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_quote_response').at(-1).args.response);expect(saved.terms).toBe('Entrega en obra');
 await card.locator(':scope>summary').click();await expect(card).not.toHaveAttribute('open');await card.locator(':scope>summary').click();await expect(page.locator('[data-quote-cell]')).toHaveValue('100');
});


test('backup restoration asks inside the app even when browser confirmation is unavailable',async({page})=>{
 await bridge(page);
 await page.evaluate(()=>{window.confirm=()=>{throw new Error('window.confirm no está disponible');};});
 await page.getByRole('button',{name:'Copias de seguridad',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Copias de seguridad'});
 await dialog.getByRole('button',{name:'Crear copia ahora',exact:true}).click();
 await dialog.getByRole('button',{name:'Restaurar',exact:true}).click();
 await expect(dialog.getByRole('alert',{name:'Confirmar restauración'})).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(x=>x.command==='restore_backup').length)).toBe(0);
 await dialog.getByRole('button',{name:'Cancelar restauración',exact:true}).click();
 await expect(dialog.getByRole('alert',{name:'Confirmar restauración'})).toHaveCount(0);
 await dialog.getByRole('button',{name:'Restaurar',exact:true}).click();
 await dialog.getByRole('button',{name:'Sí, restaurar esta copia',exact:true}).click();
 await expect(dialog.locator('.modal-error')).toContainText('base activa conservada');
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(x=>x.command==='restore_backup').length)).toBe(1);
 const ids=await page.evaluate(()=>({restored:window.__calls.find(x=>x.command==='restore_backup').args.id,created:document.querySelector('[data-action="restore-backup"]').dataset.id}));
 expect(ids.restored).toBe(ids.created);
 await expect(dialog.getByRole('button',{name:'Sí, restaurar esta copia',exact:true})).toBeEnabled();
});


test('opening a database displays native errors inside the app without browser alerts',async({page})=>{
 await bridge(page);
 await page.evaluate(()=>{window.alert=()=>{throw new Error('window.alert no está disponible');};});
 await page.getByRole('button',{name:'Opciones',exact:true}).click();
 await page.getByRole('button',{name:'Abrir base de datos…',exact:true}).click();
 await expect(page.getByRole('alert')).toContainText('os error 5');
 await expect(page.locator('.database-menu-path')).toContainText('Prueba');
 await expect(page.locator('body')).not.toHaveAttribute('inert','');
 await page.getByRole('button',{name:'Opciones',exact:true}).click();
 await page.getByRole('button',{name:'Abrir base de datos…',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(x=>x.command==='switch_database').length)).toBe(2);
 await expect(page.getByRole('alert')).toContainText('os error 5');
});

async function openCompositionBudget(page,options={}){
 await bridge(page,{composition:true,twoLines:true,...options});
 await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
}
test('budget resource totals include every line and group headings show their composition subtotals',async({page})=>{
 await openCompositionBudget(page);
 await expect(page.locator('.group-row').filter({hasText:'MATERIALES'})).toContainText('350,00');
 await expect(page.locator('.group-row').filter({hasText:'MANO DE OBRA'})).toContainText('50,00');
 await page.getByRole('tab',{name:'Insumos',exact:true}).click();
 const steel=page.locator('.mini-table tbody tr').filter({hasText:'Acero'});
 await expect(steel.locator('td').nth(3)).toHaveText('12');await expect(steel.locator('td').nth(4)).toHaveText('1.200,00');
 await page.screenshot({path:test.info().outputPath('budget-resources.png'),fullPage:true});
 await expect(page.getByRole('columnheader',{name:'CANT. TOTAL',exact:true})).toBeVisible();
});
test('resource actions appear on hover or keyboard focus and remove only that line, including its last resource',async({page})=>{
 await openCompositionBudget(page);
 const row=page.locator('.line-resource-row').filter({hasText:'Acero'});
 await expect(row.locator('[data-action=remove-line-resource]')).toHaveCSS('opacity','0');
 await row.hover();await expect(row.locator('[data-action=remove-line-resource]')).toHaveCSS('opacity','1');
 await row.locator('[data-action=remove-line-resource]').click();
 await expect(page.locator('.line-resource-row')).toHaveCount(2);
 const remaining=page.locator('.line-resource-row').first();await remaining.focus();
 await expect(remaining.locator('[data-action=remove-line-resource]')).toHaveCSS('opacity','1');
 await remaining.locator('[data-action=remove-line-resource]').click();
 await page.locator('.line-resource-row').first().hover();await page.locator('[data-action=remove-line-resource]').click();
 await expect(page.locator('.line-resource-row')).toHaveCount(0);
 await page.getByRole('tab',{name:'Insumos',exact:true}).click();
 await expect(page.locator('.mini-table')).toContainText('Acero');
 await expect(page.locator('.mini-table tbody tr').filter({hasText:'Acero'}).locator('td').nth(3)).toHaveText('6');
 expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='remove_line_resource').length)).toBe(3);
});
test('clear buttons reset list filters and the actual resource and unit picker selections',async({page})=>{
 await openCompositionBudget(page);
 const search=page.locator('[data-search]').first();
 expect((await search.boundingBox()).width).toBeGreaterThan(130);
 await search.fill('No existe');
 await search.locator('..').getByRole('button',{name:/Limpiar/}).click();
 await expect(search).toHaveValue('');await expect(page.locator('.line-row').first()).toBeVisible();
 await page.getByRole('button',{name:'＋ Agregar insumo',exact:true}).click();
 const picker=page.getByRole('combobox',{name:'Buscar insumo 1'});await picker.fill('Arena');
 await page.getByRole('option',{name:'MAT-2 · Arena (m³)',exact:true}).click();
 await picker.locator('..').getByRole('button',{name:/Limpiar/}).click();
 await expect(picker).toHaveValue('');await expect(page.locator('select[name=resource]')).toHaveValue('');
 await expect(page.locator('[data-resource-unit]')).toBeHidden();
 await page.getByRole('button',{name:'Guardar',exact:true}).click();
 await expect(page.locator('.modal-error')).toContainText('Seleccioná un insumo');
});
test('quotation highlights all actual budget materials even when the management report omits one',async({page})=>{
 await openCompositionBudget(page,{financialReport:{needs:[{resource_id:'resource-1',required:'1',stock:'2',ordered:'5',received:'1',consumed:'0',shortage:'0'}]}});
 await page.getByRole('button',{name:'Gestión de obra',exact:true}).click();
 await page.getByRole('button',{name:'+ Nueva',exact:true}).click();
 await expect(page.locator('.required-material')).toHaveCount(2);
 const steel=page.locator('.required-material').filter({hasText:'Acero'}),sand=page.locator('.required-material').filter({hasText:'Arena'});
 await expect(steel).toContainText('Necesario: 12');await expect(steel).toContainText('Sugerido a pedir: 6');
 await expect(sand).toContainText('Necesario: 8');await expect(sand.locator('input[type=number]')).toHaveValue('8');
 await sand.locator('input[type=checkbox]').check();
 await page.getByLabel('Buscar materiales / tareas',{exact:true}).fill('Acero');await page.getByRole('button',{name:'Buscar',exact:true}).click();
 await expect(page.locator('.required-material')).toHaveCount(1);
 await page.getByLabel('Buscar materiales / tareas',{exact:true}).locator('..').getByRole('button',{name:/Limpiar/}).click();
 await expect(page.locator('.required-material')).toHaveCount(2);
 await expect(page.getByLabel('Buscar materiales / tareas',{exact:true})).toBeFocused();
 await expect(page.locator('.required-material').filter({hasText:'Arena'}).locator('input[type=checkbox]')).toBeChecked();
});
test('client row uses a compact native actions select and preserves existing actions',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Clientes',exact:true}).click();
 const row=page.locator('.persons-page tbody tr').filter({hasText:'Comitente'}).first();
 const actions=row.getByRole('combobox',{name:'Acciones de Comitente',exact:true});
 await expect(actions).toHaveValue('');
 expect(await actions.locator('option').allTextContents()).toEqual(['Acciones','Editar cliente','Dar de baja','Eliminar si no fue usado']);
 const box=await actions.boundingBox();expect(box.height).toBeLessThanOrEqual(28);expect(box.width).toBeLessThanOrEqual(120);
 await actions.selectOption('person-edit');
 await expect(page.getByRole('dialog',{name:'Editar cliente',exact:true})).toBeVisible();
});

test('clearing a selected unit keeps its accessible label and allows selecting another unit',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Insumos',exact:true}).click();
 await page.getByRole('button',{name:'＋ Nuevo insumo',exact:true}).click();
 const unit=page.getByRole('combobox',{name:'Unidad',exact:true});
 await unit.fill('kilo');await page.getByRole('option',{name:'kg · Kilogramo',exact:true}).click();
 await expect(unit).toHaveValue('kg');
 await unit.locator('..').getByRole('button',{name:'Limpiar',exact:true}).click();
 await expect(unit).toHaveValue('');await unit.fill('metro');
 await page.getByRole('option',{name:'m · Metro',exact:true}).click();
 await expect(unit).toHaveValue('m');
});

test('export center creates an editable full workbook and keeps bulk editing collapsed',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 await page.getByRole('button',{name:'Herramientas / exportar',exact:true}).click();
 await expect(page.locator('#budget-bulk-form')).not.toBeVisible();
 const form=page.locator('#budget-export-form');
 await expect(form.getByRole('combobox',{name:'Presentación',exact:true})).toHaveValue('full');
 await form.getByRole('button',{name:'Generar archivo',exact:true}).click();
 await expect(form.getByRole('status').filter({hasText:'Archivo guardado en:'})).toContainText('presupuesto.xlsx');
 const bytes=await page.evaluate(()=>window.__calls.filter(c=>c.command==='write_export').at(-1).args.bytes);
 const {unzipSync,strFromU8}=await import('fflate');const files=unzipSync(new Uint8Array(bytes)),book=strFromU8(files['xl/workbook.xml']);
 for(const name of ['Partidas','ACU','Precio','Insumos','Metrados','Detalle precio','Memoria'])expect(book).toContain('name="'+name+'"');
 expect(strFromU8(files['xl/worksheets/sheet1.xml'])).toContain('<f>');
 await page.locator('.feature-page').evaluate(el=>el.scrollTo(0,0));
 await page.screenshot({path:test.info().outputPath('export-center.png'),fullPage:true});
});

test('client exports support all three layouts, preserve the draft and omit private data',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 await page.getByRole('button',{name:'Herramientas / exportar',exact:true}).click();
 const form=page.locator('#budget-export-form');
 await form.getByRole('combobox',{name:'Presentación',exact:true}).selectOption('client');
 await form.getByRole('combobox',{name:'Formato',exact:true}).selectOption('pdf');
 await form.getByRole('combobox',{name:'Contenido para el cliente',exact:true}).selectOption('memory_sheet_price');
 await form.locator('[name=memory]').fill('ALCANCE PUBLICO: estructura y terminaciones.');
 await form.locator('[name=notes]').fill('Validez: 15 días. Entrega: 30 días.');
 for(const layout of ['memory_sheet_price','memory_price','sheet_price']){
  await form.getByRole('combobox',{name:'Contenido para el cliente',exact:true}).selectOption(layout);
  const before=await page.evaluate(()=>window.__calls.filter(c=>c.command==='write_export').length);
  await form.getByRole('button',{name:'Generar archivo',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='write_export').length)).toBe(before+1);
  const pdf=await page.evaluate(()=>new TextDecoder().decode(new Uint8Array(window.__calls.filter(c=>c.command==='write_export').at(-1).args.bytes)));
  expect(pdf).toContain('Validez: 15');expect(pdf).not.toMatch(/Costo directo|Gastos generales|Beneficio/);
  if(layout==='memory_price')expect(pdf).not.toContain('Hormig');else expect(pdf).toContain('Hormig');
  if(layout==='sheet_price')expect(pdf).not.toContain('ALCANCE PUBLICO');else expect(pdf).toContain('ALCANCE PUBLICO');
 }
 await page.getByRole('button',{name:'Volver a la grilla',exact:true}).click();
 await page.getByRole('button',{name:'Herramientas / exportar',exact:true}).click();
 await form.getByRole('combobox',{name:'Contenido para el cliente',exact:true}).selectOption('memory_price');
 await expect(form.locator('[name=memory]')).toHaveValue('ALCANCE PUBLICO: estructura y terminaciones.');
 await expect(form.locator('[name=notes]')).toHaveValue('Validez: 15 días. Entrega: 30 días.');
});

test('home reserves a quarter of its width for manual reminders and preserves a client quote after reopening',async({page})=>{
 await page.setViewportSize({width:1600,height:1000});
 await bridge(page,{now:'2026-11-16T12:00:00Z'});
 const panel=page.getByRole('complementary',{name:'Recordatorios',exact:true});
 const area=await page.locator('.home-project-columns').boundingBox(),box=await panel.boundingBox();expect(box.width/area.width).toBeGreaterThan(.24);expect(box.width/area.width).toBeLessThan(.26);
 await panel.getByRole('button',{name:'＋ Nuevo',exact:true}).click();
 await panel.getByLabel('Recordatorio',{exact:true}).fill('Enviar presupuesto de ampliación');
 await panel.getByLabel('Fecha de vencimiento',{exact:true}).fill('2026-11-18');
 await panel.getByRole('combobox',{name:'Tipo de recordatorio',exact:true}).selectOption('client_quote');
 await panel.getByRole('combobox',{name:'Obra (opcional)',exact:true}).selectOption('10000000-0000-4000-8000-000000000001');
 await expect(panel.getByRole('combobox',{name:'Cliente / contratista (opcional)',exact:true})).toHaveValue('client-1');
 await panel.getByLabel('Notas',{exact:true}).fill('Enviar alternativas antes de las 18 h.');
 await panel.getByRole('button',{name:'Guardar recordatorio',exact:true}).click();
 const row=panel.locator('tbody tr').filter({hasText:'Enviar presupuesto de ampliación'});await expect(row).toContainText('18/11/2026');await expect(row).toContainText('Obra de prueba');await expect(row).toContainText('Comitente');
 await page.reload();await expect(panel.locator('tbody')).toContainText('Enviar presupuesto de ampliación');
 await panel.locator('tr').filter({hasText:'Enviar presupuesto de ampliación'}).hover();
 await panel.getByRole('button',{name:'Editar recordatorio Enviar presupuesto de ampliación',exact:true}).click();
 await panel.getByLabel('Recordatorio',{exact:true}).fill('Enviar presupuesto revisado');
 await panel.getByRole('button',{name:'Guardar recordatorio',exact:true}).click();
 await expect(panel.locator('tbody')).toContainText('Enviar presupuesto revisado');
 await page.screenshot({path:test.info().outputPath('home-reminders.png'),fullPage:true});
});

test('reminders paginate at twenty and put expired and completed history after current reminders',async({page})=>{
 const reminders=Array.from({length:22},(_,i)=>({id:'10000000-0000-4000-8000-'+String(100+i).padStart(12,'0'),revision:1,title:'Comprar material '+String(i+1).padStart(2,'0'),due_date:'2026-11-20',kind:'materials',project_id:null,person_id:null,project_name:'',person_name:'',notes:'',completed:false}));
 reminders.push({...reminders[0],id:'20000000-0000-4000-8000-000000000001',title:'Certificado vencido',due_date:'2026-11-15',kind:'client_certificate'});
 await bridge(page,{now:'2026-11-16T12:00:00Z',reminders});
 const panel=page.getByRole('complementary',{name:'Recordatorios',exact:true});await expect(panel.locator('[data-reminder-id]')).toHaveCount(20);await expect(panel).not.toContainText('Certificado vencido');
 await panel.getByRole('button',{name:'Recordatorios: página siguiente',exact:true}).click();
 await expect(panel.locator('[data-reminder-id]')).toHaveCount(3);
 const old=panel.locator('tr').filter({hasText:'Certificado vencido'});await expect(old).toHaveClass('reminder-history');await expect(old).toContainText('Vencido');await expect(panel.getByRole('button',{name:'Recordatorios: página siguiente',exact:true})).toBeDisabled();
 await old.hover();page.once('dialog',d=>d.dismiss());await panel.getByRole('button',{name:'Eliminar recordatorio Certificado vencido',exact:true}).click();await expect(old).toBeVisible();
 await panel.getByRole('button',{name:'Recordatorios: página anterior',exact:true}).click();
 await panel.locator('tr').filter({hasText:'Comprar material 01'}).hover();
 await panel.getByRole('button',{name:'Resolver recordatorio Comprar material 01',exact:true}).click();
 await expect(panel.locator('[data-reminder-id]')).toHaveCount(20);await expect(panel.locator('tbody')).not.toContainText('Comprar material 01');
 await panel.getByRole('button',{name:'Recordatorios: página siguiente',exact:true}).click();await expect(panel.locator('tbody tr').last()).toContainText('Resuelto');
});

test('failed reminder saves retain the draft',async({page})=>{
 await bridge(page,{now:'2026-11-16T12:00:00Z',reminderSaveFails:true});
 const panel=page.getByRole('complementary',{name:'Recordatorios',exact:true});await panel.getByRole('button',{name:'＋ Nuevo',exact:true}).click();
 await panel.getByLabel('Recordatorio',{exact:true}).fill('Certificar al contratista');await panel.getByRole('combobox',{name:'Tipo de recordatorio',exact:true}).selectOption('contractor_certificate');await panel.getByRole('button',{name:'Guardar recordatorio',exact:true}).click();
 await expect(panel.getByRole('alert')).toContainText('No se pudo guardar');await expect(panel.getByLabel('Recordatorio',{exact:true})).toHaveValue('Certificar al contratista');
});

test('reminders become gray history after midnight without restarting the app',async({page})=>{
 const one={id:'10000000-0000-4000-8000-000000000100',revision:1,title:'Certificado de hoy',due_date:'2026-11-16',kind:'client_certificate',project_id:null,person_id:null,project_name:'',person_name:'',notes:'',completed:false};
 await bridge(page,{now:'2026-11-16T23:59:50Z',reminders:[one,{...one,id:'10000000-0000-4000-8000-000000000101',title:'Compra de mañana',due_date:'2026-11-17',kind:'materials'}]});
 const panel=page.getByRole('complementary',{name:'Recordatorios',exact:true});await expect(panel.locator('[data-reminder-id]').first()).toContainText('Certificado de hoy');
 await page.clock.fastForward(20000);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await expect(panel.locator('[data-reminder-id]').first()).toContainText('Compra de mañana');await expect(panel.locator('[data-reminder-id]').last()).toHaveClass('reminder-history');await expect(panel.locator('[data-reminder-id]').last()).toContainText('Vencido');
});

test('overnight reminder refresh does not overwrite an unfinished project dialog',async({page})=>{
 const reminder={id:'10000000-0000-4000-8000-000000000100',revision:1,title:'Compra pendiente',due_date:'2026-11-16',kind:'materials',project_id:null,person_id:null,project_name:'',person_name:'',notes:'',completed:false};
 await bridge(page,{now:'2026-11-16T23:59:50Z',reminders:[reminder]});
 await page.getByRole('button',{name:'＋ Nueva obra',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Nueva obra',exact:true});await dialog.getByLabel('Nombre de la obra',{exact:true}).fill('Obra sin guardar');
 const before=await page.evaluate(()=>window.__calls.filter(c=>c.command==='list_reminders').length);
 await page.clock.fastForward(20000);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='list_reminders').length)).toBe(before);
 await expect(dialog.getByLabel('Nombre de la obra',{exact:true})).toHaveValue('Obra sin guardar');
 page.once('dialog',d=>d.accept());await dialog.getByRole('button',{name:'Cerrar',exact:true}).last().click();
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await expect(page.locator('[data-reminder-id]')).toContainText('Vencido');
});

test('reminder actions stay compact and horizontal, reveal on hover or keyboard focus and remain available on touch',async({page,browser})=>{
 const reminder={id:'10000000-0000-4000-8000-000000000100',revision:1,title:'Cotizar ampliación',due_date:'2026-11-20',kind:'client_quote',project_id:null,person_id:null,project_name:'',person_name:'',notes:'',completed:false};
 await bridge(page,{reminders:[reminder]});
 const row=page.locator('[data-reminder-id]'),group=row.getByRole('group',{name:'Acciones de recordatorio Cotizar ampliación',exact:true});
 await page.getByRole('heading',{name:'Obras',exact:true}).hover();await expect(group).toHaveCSS('opacity','0');
 const before=await row.boundingBox();await row.hover();await expect(group).toHaveCSS('opacity','1');
 const boxes=await group.getByRole('button').evaluateAll(buttons=>buttons.map(b=>{const r=b.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};}));
 expect(boxes).toHaveLength(3);for(const box of boxes){expect(box.y).toBe(boxes[0].y);expect(box.width).toBeLessThanOrEqual(24);expect(box.height).toBeLessThanOrEqual(24);}expect(boxes[2].x).toBeGreaterThan(boxes[1].x);
 expect((await row.boundingBox()).height).toBe(before.height);
 await page.getByRole('heading',{name:'Obras',exact:true}).hover();await group.getByRole('button',{name:'Editar recordatorio Cotizar ampliación',exact:true}).focus();await expect(group).toHaveCSS('opacity','1');
 await page.keyboard.press('Enter');await expect(page.getByRole('heading',{name:'Editar recordatorio',exact:true})).toBeVisible();
 const context=await browser.newContext({hasTouch:true,viewport:{width:1280,height:800}});
 try{const touch=await context.newPage();await bridge(touch,{reminders:[reminder]});const actions=touch.locator('.reminder-actions');await expect(actions).toHaveCSS('opacity','1');await actions.getByRole('button',{name:'Resolver recordatorio Cotizar ampliación',exact:true}).tap();await expect(touch.locator('[data-reminder-id]')).toContainText('Resuelto');}finally{await context.close();}
});

test('selecting a budget section shows its cost breakdown and resources including subsections', async ({ page }) => {
  await bridge(page, { sectionSummary: true });
  await page.getByRole('button', { name: 'Abrir ›', exact: true }).click();

  const sectionTitle = title => page.locator('.budget-section-title').filter({ hasText: title });
  const summary = page.getByRole('region', { name: 'Desglose del rubro' });
  const category = kind => summary.locator(`.section-cost-row[data-kind="${kind}"]`);
  const supplies = summary.getByRole('table', { name: 'Insumos del rubro' });
  const steel = supplies.getByRole('row', { name: /Acero/ });

  await sectionTitle('Preliminares').click();
  await expect(summary.getByRole('heading', { name: /Preliminares/ })).toBeVisible();
  for (const [kind, amount, share] of [
    ['material', '140,00', '35'],
    ['labor', '40,00', '10'],
    ['subcontract', '50,00', '12,5'],
    ['equipment', '30,00', '7,5'],
    ['unallocated', '140,00', '35'],
  ]) {
    await expect(category(kind)).toContainText(`ARS ${amount}`);
    await expect(category(kind)).toContainText(new RegExp(`\\b${share}\\s*%`));
  }
  await expect(steel.getByRole('cell', { name: '7', exact: true })).toBeVisible();
  await expect(steel.getByRole('cell', { name: 'kg', exact: true })).toBeVisible();
  await expect(supplies.getByRole('row', { name: /Arena/ })).toHaveCount(0);

  await sectionTitle('Zapatas').click();
  await expect(summary.getByRole('heading', { name: /Zapatas/ })).toBeVisible();
  await expect(category('material')).toContainText('ARS 60,00');
  await expect(category('material')).toContainText(/\b30\s*%/);
  await expect(steel.getByRole('cell', { name: '3', exact: true })).toBeVisible();

  await page.getByRole('tab', { name: 'Insumos', exact: true }).click();
  await expect(summary).toHaveCount(0);
  await expect(page.locator('.detail-content').getByRole('row', { name: /Arena/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Desglose', exact: true }).click();
  await expect(summary.getByRole('heading', { name: /Zapatas/ })).toBeVisible();

  await sectionTitle('Cubierta').click();
  await expect(summary.getByRole('heading', { name: /Cubierta/ })).toBeVisible();
  await expect(summary).toContainText('0,00');
  await expect(steel).toHaveCount(0);

  await page.locator('.line-row').getByText('Hormigón', { exact: false }).click();
  await expect(summary).toHaveCount(0);
  await expect(page.locator('.detail-content').getByText('Insumos de esta partida')).toBeVisible();
});

test('section dragging moves whole blocks, renumbers items and supports keyboard and end placement',async({page})=>{
 await bridge(page,{twoLines:true,sectionDrag:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 const section=title=>page.locator('.section-row[data-id]').filter({has:page.locator('.budget-section-title').filter({hasText:title})});
 const sectionTitles=page.locator('.section-row[data-id] .budget-section-title');
 const first=section('Preliminares'),cover=section('Cubierta');
 await cover.locator('.section-drag-handle').dragTo(first,{targetPosition:{x:130,y:2}});
 await expect(sectionTitles).toHaveText(['Cubierta','Preliminares','Zapatas','Estructura']);
 await expect(cover.locator('.budget-order-code')).toHaveText('1');await expect(first.locator('.budget-order-code')).toHaveText('2');await expect(page.locator('.line-row').filter({hasText:'Hormigón'}).locator('.budget-order-code')).toHaveText('2.1.1');
 await cover.locator('.section-drag-handle').focus();await page.keyboard.press('Alt+ArrowDown');await expect(sectionTitles.first()).toHaveText('Preliminares');
 await cover.locator('.section-drag-handle').dragTo(section('Estructura'),{targetPosition:{x:130,y:25}});
 await expect(sectionTitles).toHaveText(['Preliminares','Zapatas','Estructura','Cubierta']);
 await first.locator('.section-drag-handle').dragTo(page.locator('[data-drop-unassigned]'));
 await expect(sectionTitles).toHaveText(['Estructura','Cubierta','Preliminares','Zapatas']);
 const moved=await page.evaluate(()=>window.__calls.filter(c=>c.command==='move_budget_section').map(c=>c.args));expect(moved).toHaveLength(4);expect(moved.at(-1).beforeId).toBeNull();
 expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='move_budget_line').length)).toBe(0);
});

test('issued section drag handles are disabled',async({page})=>{
 await bridge(page,{twoLines:true,sectionDrag:true,issued:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 for(const handle of await page.locator('.section-drag-handle').all()){await expect(handle).toBeDisabled();await expect(handle).toHaveAttribute('draggable','false');}
});

test('ACU bulbs exclude only the charged cost, show gray rows and a red warning while supply totals stay complete',async({page})=>{
 await bridge(page,{twoLines:true,composition:true,inclusion:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();
 const group=page.locator('.group-row').filter({hasText:'MATERIALES'}),bulb=group.locator('.inclusion-bulb');await page.locator('.brand').hover();await expect(bulb).toHaveCSS('opacity','0');await group.hover();await expect(bulb).toHaveCSS('opacity','1');await page.locator('.brand').hover();await bulb.focus();await expect(bulb).toHaveCSS('opacity','1');
 const line=page.locator('.line-row').filter({hasText:'Hormigón'}),other=page.locator('.line-row').filter({hasText:'Revoque'});
 const acero=page.locator('.line-resource-row').filter({hasText:'Acero'});await acero.hover();await acero.getByRole('button',{name:'Excluir Acero del costo',exact:true}).click();
 await expect(line.getByRole('img',{name:'Hay insumos sin sumar',exact:true})).toBeVisible();await expect(other.getByRole('img',{name:'Hay insumos sin sumar',exact:true})).toHaveCount(0);
 await expect(acero).toHaveClass(/component-excluded/);await expect(acero).toContainText('100,00');await expect(acero.locator('td').nth(5)).toHaveText('0,00');await expect(line.locator('td').nth(4)).toHaveText('100,00');await expect(other.locator('td').nth(4)).toHaveText('400,00');
 await page.getByRole('tab',{name:'Insumos',exact:true}).click();
 const candidates=page.locator('table tbody tr').filter({hasText:'Acero'});await expect(candidates.first()).toContainText('1.200,00');
 await page.getByRole('tab',{name:'ACU',exact:true}).click();
 await page.locator('.group-row').filter({hasText:'MATERIALES'}).hover();await page.getByRole('button',{name:'Incluir grupo Materiales del costo',exact:true}).click();await expect(line.getByRole('img',{name:'Hay insumos sin sumar',exact:true})).toHaveCount(0);await expect(line.locator('td').nth(4)).toHaveText('400,00');
 await page.locator('.group-row').filter({hasText:'MATERIALES'}).hover();await page.getByRole('button',{name:'Excluir grupo Materiales del costo',exact:true}).click();await expect(page.locator('.line-resource-row.component-excluded')).toHaveCount(2);await expect(line.locator('td').nth(4)).toHaveText('50,00');
});

test('home options contain database and about, while work views hide file controls',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Opciones',exact:true}).click();await expect(page.getByRole('heading',{name:'Acerca de…',exact:true})).toBeVisible();await expect(page.locator('.options-page .project-card').filter({has:page.getByRole('heading',{name:'Acerca de…',exact:true})})).toContainText('Autor Gianluca Fiore');await page.getByRole('button',{name:'Volver a Inicio',exact:true}).click();await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await expect(page.getByRole('button',{name:'Opciones',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Abrir base de datos…',exact:true})).toHaveCount(0);await page.getByRole('navigation',{name:'Navegación principal'}).getByRole('button',{name:'Proyecto',exact:true}).click();await expect(page.locator('.database-menu')).toHaveCount(0);
});

test('ACU insertion previews selected resources, rejects empty recipes and starts quantity at zero',async({page})=>{
 await bridge(page,{acuPicker:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.locator('[data-action=modal-from-acu]').click();const dialog=page.getByRole('dialog',{name:'Insertar partida desde ACU',exact:true});await expect(dialog.locator('tbody')).toContainText('Acero');await expect(dialog.locator('tbody')).toContainText('350,00');await page.screenshot({path:test.info().outputPath('acu-picker.png'),fullPage:true});await expect(dialog.getByLabel('Cantidad',{exact:true})).toHaveCount(0);await dialog.locator('[data-id=empty-acu]').click();await expect(dialog.getByRole('button',{name:'Agregar',exact:true})).toBeDisabled();await dialog.getByRole('searchbox',{name:'Buscar ACU',exact:true}).fill('estructura');await expect(dialog.locator('[data-id=empty-acu]')).toBeHidden();await dialog.locator('[data-id=library-acu]').click();await expect(dialog.getByRole('button',{name:'Agregar',exact:true})).toBeEnabled();await dialog.getByRole('button',{name:'Agregar',exact:true}).click();await expect.poll(()=>page.evaluate(()=>window.__calls.find(c=>c.command==='add_line_from_analysis')?.args)).toMatchObject({analysisId:'library-acu',quantity:'0'});
});

test('home cash cards register an expense against a searchable grouped budget and refresh the actual ledger',async({page})=>{
 await bridge(page,{context:true});const expenses=page.getByRole('region',{name:'Últimos egresos',exact:true});await page.getByRole('button',{name:'＋ Egreso',exact:true}).click();const d=page.getByRole('dialog',{name:'Agregar egreso',exact:true});const combo=d.getByRole('combobox',{name:'Proyecto y presupuesto',exact:true});await combo.fill('obra');await expect(d.locator('.cash-project-heading').first()).toContainText('Obra de prueba');await expect(d.locator('.cash-project-heading button')).toHaveCount(0);await combo.press('ArrowDown');await page.keyboard.press('Enter');await d.getByLabel('Concepto',{exact:true}).fill('Compra urgente de tornillos');await d.getByLabel('Importe',{exact:true}).fill('1234.56');await page.screenshot({path:test.info().outputPath('home-cash-popup.png'),fullPage:true});await d.getByRole('button',{name:'Registrar egreso',exact:true}).click();await expect(d).toHaveCount(0);await expect(page.locator('.home-cash-card').filter({hasText:'Últimos egresos'})).toContainText('Compra urgente de tornillos');await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='post_operation').at(-1)?.args.operation)).toMatchObject({project_id:'10000000-0000-4000-8000-000000000001',estimate_id:'estimate-1',kind:'direct_payment',currency:'ARS',amount:'1234.56'});await page.screenshot({path:test.info().outputPath('home-cash-cards.png'),fullPage:true});
});

test('home quick income requires an actual origin and cannot save typed text as a budget selection',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'＋ Ingreso',exact:true}).click();const d=page.getByRole('dialog',{name:'Agregar ingreso',exact:true});await d.getByRole('combobox',{name:'Proyecto y presupuesto',exact:true}).fill('obra');await d.getByRole('option').first().click();await d.getByLabel('Concepto',{exact:true}).fill('Ingreso de fondos');await d.getByLabel('Importe',{exact:true}).fill('500');await d.getByRole('button',{name:'Registrar ingreso',exact:true}).click();await expect(d.getByRole('alert')).toContainText('origen');expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='post_operation').length)).toBe(0);await d.getByRole('combobox',{name:'Tipo de movimiento',exact:true}).selectOption('fund_contribution');await d.getByRole('combobox',{name:'Proyecto y presupuesto',exact:true}).fill('texto libre');await d.getByRole('button',{name:'Registrar ingreso',exact:true}).click();await expect(d.getByRole('alert')).toContainText('Seleccioná un presupuesto');await d.getByRole('combobox',{name:'Proyecto y presupuesto',exact:true}).fill('obra');await d.getByRole('option').first().click();await d.getByRole('button',{name:'Registrar ingreso',exact:true}).click();await expect(d).toHaveCount(0);await expect(page.locator('.home-cash-card').filter({hasText:'Últimos ingresos'})).toContainText('500,00');expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='post_operation').at(-1).args.operation.kind)).toBe('fund_contribution');
});

test('quick income keeps its source document, partner and budget and preserves a failed save',async({page})=>{
 const source={id:'invoice-source',kind:'receivable',number:'FAC-001',project_id:'10000000-0000-4000-8000-000000000001',estimate_id:'estimate-1',currency:'ARS',date:'2026-11-10',amount:'1000',partner_id:'client-1',notes:'Factura cliente'};
 await bridge(page,{operations:[source],homeCashPostFails:true});await page.getByRole('button',{name:'＋ Ingreso',exact:true}).click();const d=page.getByRole('dialog',{name:'Agregar ingreso',exact:true});await d.getByRole('combobox',{name:'Proyecto y presupuesto'}).fill('obra');await d.getByRole('option').first().click();await d.getByRole('combobox',{name:'Documento de origen'}).selectOption('invoice-source');await d.getByLabel('Concepto',{exact:true}).fill('Cobro parcial');await d.getByLabel('Importe',{exact:true}).fill('250');await d.getByRole('button',{name:'Registrar ingreso',exact:true}).click();await expect(d.getByRole('alert')).toContainText('No se pudo registrar');await expect(d.getByLabel('Concepto',{exact:true})).toHaveValue('Cobro parcial');await expect(d.getByLabel('Importe',{exact:true})).toHaveValue('250');expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='post_operation').at(-1).args.operation)).toMatchObject({kind:'collection',reference_id:'invoice-source',partner_id:'client-1',estimate_id:'estimate-1',amount:'250'});
});

test('home cards stay below projects beside reminders and the AI launcher defaults above the bottom edge',async({page})=>{
 await page.setViewportSize({width:1920,height:1080});await bridge(page);await expect(page.getByRole('button',{name:'＋ Egreso',exact:true})).toBeEnabled();const main=await page.locator('.home-project-main').boundingBox(),cards=await page.locator('.home-cash-cards').boundingBox(),table=await page.locator('.home-project-main>.list-table-pane').boundingBox(),reminders=await page.locator('.reminders-panel').boundingBox(),launcher=await page.locator('.ai-launch').boundingBox();expect(cards.y).toBeGreaterThanOrEqual(table.y+table.height-1);expect(cards.x+cards.width).toBeLessThanOrEqual(reminders.x+1);expect(cards.y+cards.height).toBeLessThanOrEqual(main.y+main.height+1);expect(1080-launcher.y-launcher.height).toBeGreaterThanOrEqual(70);const pagination=await page.locator('.reminders-pagination').boundingBox();expect(pagination.y+pagination.height).toBeLessThan(launcher.y);await page.screenshot({path:test.info().outputPath('home-cash-desktop.png'),fullPage:true});await page.setViewportSize({width:390,height:844});await expect(page.locator('.home-cash-card')).toHaveCount(2);const a=await page.locator('.home-cash-card').first().boundingBox(),b=await page.locator('.home-cash-card').last().boundingBox();expect(b.y).toBeGreaterThan(a.y+a.height-1);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
});

test('opening quick cash protects an unfinished reminder before starting another form',async({page})=>{
 await bridge(page);const reminders=page.getByRole('complementary',{name:'Recordatorios',exact:true});await reminders.getByRole('button',{name:'＋ Nuevo',exact:true}).click();await reminders.getByLabel('Recordatorio',{exact:true}).fill('Comprar materiales mañana');page.once('dialog',dialog=>dialog.dismiss());await page.getByRole('button',{name:'＋ Egreso',exact:true}).click();await expect(page.getByRole('dialog',{name:'Agregar egreso',exact:true})).toHaveCount(0);await expect(reminders.getByLabel('Recordatorio',{exact:true})).toHaveValue('Comprar materiales mañana');
});

test('direct costs keep totals in view while the table scrolls', async ({page}) => {
  await page.setViewportSize({width: 1440, height: 700});
  await bridge(page, {directCostCount: 20});
  await page.getByRole('button', {name: 'Abrir ›', exact: true}).first().click();
  await page.getByRole('tab', {name: 'Gastos Directos', exact: true}).click();

  const table = page.locator('.direct-costs-panel > .table-scroll');
  const totals = page.getByText('Total del detalle:', {exact: false});
  await expect(totals).toBeInViewport({ratio: 1});
  await expect(totals).toContainText('2.000,00');
  await table.hover();
  await page.mouse.wheel(0, 1500);
  await expect.poll(() => table.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await expect(table.getByText('Insumo 20', {exact: true})).toBeInViewport({ratio: 1});
  await expect(totals).toBeInViewport({ratio: 1});
});

test('budget direct costs share one enabled price concept and autosave months without creating a line',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).first().click();await page.getByRole('tab',{name:'Gastos Directos',exact:true}).click();
 await expect(page.getByRole('tablist',{name:'Partida seleccionada',exact:true})).toBeVisible();await expect(page.getByRole('tablist',{name:'Presupuesto',exact:true})).toBeVisible();await page.getByRole('button',{name:'＋ Agregar insumo',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Agregar insumo a Gastos Directos',exact:true});await dialog.getByRole('combobox',{name:'Buscar insumo 1',exact:true}).fill('acero');await page.getByRole('option',{name:'MAT-1 · Acero (kg)',exact:true}).click();await dialog.getByLabel('Cantidad',{exact:true}).fill('2');await dialog.getByRole('combobox',{name:'Periodicidad',exact:true}).selectOption('monthly');await dialog.getByLabel('Usar meses distintos',{exact:true}).check();await dialog.getByLabel('Meses propios',{exact:true}).fill('3');await dialog.getByRole('button',{name:'Guardar',exact:true}).click();await expect(dialog).toHaveCount(0);
 await expect(page.locator('.direct-costs-panel')).toContainText('600,00');await page.getByRole('spinbutton',{name:'Meses propios Acero',exact:true}).fill('2');await expect(page.locator('[data-price-save-status]').first()).toContainText('Guardado automáticamente');
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='save_price_definition').at(-1)?.args.definition.rows.find(r=>r.role==='direct_costs')?.items[0]?.months)).toBe('2');expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='add_estimate_line'||c.command==='add_line_from_analysis').length)).toBe(0);
 await page.screenshot({path:test.info().outputPath('direct-costs-budget.png'),fullPage:true});await page.getByRole('button',{name:'Determinación de precio',exact:true}).click();await expect(page.getByRole('checkbox',{name:'Activar Gastos Directos',exact:true})).toBeChecked();await expect(page.locator('.price-left')).toContainText('400,00');await page.getByRole('checkbox',{name:'Activar Gastos Directos',exact:true}).uncheck();await expect(page.locator('.price-status')).toContainText('Guardado automáticamente');await page.getByRole('button',{name:'← Presupuesto',exact:true}).click();await page.getByRole('tab',{name:'Gastos Directos',exact:true}).click();await expect(page.getByRole('spinbutton',{name:'Meses propios Acero',exact:true})).toHaveValue('2');await expect(page.getByRole('checkbox',{name:'Incluir Gastos Directos en el presupuesto',exact:true})).not.toBeChecked();
});

test('price determination saves numeric edits automatically and keeps values when reopened',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).click();await page.getByRole('button',{name:'Determinación de precio',exact:true}).click();await page.getByRole('button',{name:'Monto manual',exact:true}).click();await page.getByRole('spinbutton',{name:'Monto manual del concepto',exact:true}).fill('123.45');
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='save_price_definition').at(-1)?.args.definition.rows.find(r=>r.role==='overhead')?.amount)).toBe('123.45');await expect(page.locator('.price-status')).toContainText('Guardado automáticamente');await page.getByRole('button',{name:'← Presupuesto',exact:true}).click();await page.getByRole('button',{name:'Determinación de precio',exact:true}).click();await expect(page.getByRole('spinbutton',{name:'Monto manual del concepto',exact:true})).toHaveValue('123.45');
});

test('an interrupted price edit recovers its local draft after restarting the page',async({page})=>{
 await bridge(page);const open=async()=>{await page.getByRole('button',{name:'Abrir ›',exact:true}).click();await page.getByRole('button',{name:'Determinación de precio',exact:true}).click();};
 await open();await page.getByRole('button',{name:'Monto manual',exact:true}).click();await page.getByRole('spinbutton',{name:'Monto manual del concepto',exact:true}).fill('987.65');await page.reload();await open();await expect(page.getByRole('spinbutton',{name:'Monto manual del concepto',exact:true})).toHaveValue('987.65');await expect(page.locator('.price-status')).toContainText('Guardado automáticamente');
});

test('autosave failures remain visible, preserve edited amounts and block navigation until resolved',async({page})=>{
 await bridge(page,{priceSaveFails:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).click();await page.getByRole('button',{name:'Determinación de precio',exact:true}).click();await page.getByRole('button',{name:'Monto manual',exact:true}).click();await page.getByRole('spinbutton',{name:'Monto manual del concepto',exact:true}).fill('333');await expect(page.locator('.price-status')).toContainText('Error al guardar');await expect(page.locator('[data-price-error-message]')).toContainText('Disco no disponible');await page.getByRole('button',{name:'← Presupuesto',exact:true}).click();await expect(page.getByRole('spinbutton',{name:'Monto manual del concepto',exact:true})).toHaveValue('333');expect(await page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('cpobras.price-draft.v1:')))).toBe(true);
});

test('memory editor formats and autosaves an introduction alongside the quotation',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).click();
 await page.getByRole('tab',{name:'Memoria descriptiva',exact:true}).click();
 const editor=page.locator('[data-memory-editor]'),text=editor.getByRole('textbox',{name:'Memoria descriptiva',exact:true});
 await text.fill('Propuesta de obra\n\nAlcance y condiciones.');
 await text.evaluate(el=>el.setSelectionRange(0,9));await editor.getByRole('button',{name:'Negrita (Ctrl+B)',exact:true}).click();
 await editor.getByRole('button',{name:'Título',exact:true}).click();
 await text.evaluate(el=>{const start=el.value.indexOf('obra');el.focus();el.setSelectionRange(start,start+4);});await page.keyboard.press('Control+i');
 await editor.getByRole('button',{name:'Vista previa',exact:true}).click();
 const preview=editor.getByRole('region',{name:'Vista previa de la memoria descriptiva',exact:true});
 await expect(preview.getByRole('heading',{name:'Propuesta de obra',exact:true})).toBeVisible();await expect(preview.locator('strong')).toHaveText('Propuesta');await expect(preview.locator('em')).toHaveText('obra');await expect(editor.getByRole('button',{name:'Negrita (Ctrl+B)',exact:true})).toBeDisabled();await page.screenshot({path:test.info().outputPath('memory-editor.png')});await editor.getByRole('button',{name:'Ver texto',exact:true}).click();await expect(text).toHaveValue('## **Propuesta** de *obra*\n\nAlcance y condiciones.');
 await expect.poll(()=>page.evaluate(()=>window.__calls.filter(c=>c.command==='save_budget_presentation').at(-1)?.args.data.memory)).toBe('## **Propuesta** de *obra*\n\nAlcance y condiciones.');
 await page.getByRole('button',{name:'Imprimir presupuesto',exact:true}).click();
 await expect(page.getByRole('combobox',{name:'Contenido para el cliente',exact:true})).toHaveValue('memory_sheet_price');
 await expect(page.locator('.print-memory-cover strong')).toHaveText('Propuesta');
 await expect(page.locator('.print-preview-table')).toContainText('Hormigón');
 await page.getByRole('button',{name:'Generar documento',exact:true}).click();await expect(page.locator('.print-export-result')).toContainText('.pdf');
 const bytes=await page.evaluate(()=>window.__calls.filter(c=>c.command==='write_export').at(-1).args.bytes),pdf=Buffer.from(bytes).toString('latin1');
 const streams=[...pdf.matchAll(/\nstream\n([\s\S]*?)\nendstream/g)].map(m=>m[1]);
 expect(streams).toHaveLength(1);
 expect(streams[0]).toContain('(Propuesta de )');
 expect(streams[0]).toContain('Hormig');
 expect(streams[0]).toContain('TOTAL ARS');
 expect(streams[0].indexOf('(Propuesta de )')).toBeLessThan(streams[0].indexOf('Hormig'));
 await page.getByRole('button',{name:'Volver al presupuesto',exact:true}).click();await page.getByRole('tab',{name:'Memoria descriptiva',exact:true}).click();await expect(text).toHaveValue('## **Propuesta** de *obra*\n\nAlcance y condiciones.');
});

test('issued budget memory keeps formatting controls read-only',async({page})=>{
 await bridge(page,{issued:true});await page.getByRole('button',{name:'Abrir ›',exact:true}).click();await page.getByRole('tab',{name:'Memoria descriptiva',exact:true}).click();
 const editor=page.locator('[data-memory-editor]');await expect(editor.locator('textarea')).toHaveAttribute('readonly','');await expect(editor.getByRole('button',{name:'Negrita (Ctrl+B)',exact:true})).toBeDisabled();
 await editor.getByRole('button',{name:'Vista previa',exact:true}).click();await expect(editor.getByRole('region',{name:'Vista previa de la memoria descriptiva',exact:true})).toBeVisible();
 expect(await page.evaluate(()=>window.__calls.filter(c=>c.command==='save_budget_presentation').length)).toBe(0);
});

test('memory formatting combines emphasis and handles a list at the first empty line',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).click();await page.getByRole('tab',{name:'Memoria descriptiva',exact:true}).click();
 const editor=page.locator('[data-memory-editor]'),text=editor.locator('textarea');await text.fill('\nAlcance');await text.evaluate(el=>el.setSelectionRange(0,0));await editor.getByRole('button',{name:'Lista con viñetas',exact:true}).click();await expect(text).toHaveValue('- Texto\nAlcance');
 await text.fill('Oferta');await text.evaluate(el=>{el.focus();el.setSelectionRange(0,el.value.length);});await editor.getByRole('button',{name:'Negrita (Ctrl+B)',exact:true}).click();await expect(text).toHaveValue('**Oferta**');
 await page.keyboard.press('Control+i');await expect(text).toHaveValue('***Oferta***');await page.keyboard.press('Control+i');await expect(text).toHaveValue('**Oferta**');await page.keyboard.press('Control+b');await expect(text).toHaveValue('Oferta');
});

test('client printing defaults to memory and quotation and remembers a later explicit choice',async({page})=>{
 await bridge(page);await page.getByRole('button',{name:'Abrir ›',exact:true}).click();await page.getByRole('button',{name:'Imprimir presupuesto',exact:true}).click();
 const layout=page.getByRole('combobox',{name:'Contenido para el cliente',exact:true});await expect(layout).toHaveValue('memory_sheet_price');await layout.selectOption('sheet_price');
 await page.getByRole('button',{name:'Volver al presupuesto',exact:true}).click();await page.getByRole('button',{name:'Imprimir presupuesto',exact:true}).click();await expect(layout).toHaveValue('sheet_price');
 await page.getByRole('button',{name:'Volver al presupuesto',exact:true}).click();await page.getByRole('button',{name:'Herramientas / exportar',exact:true}).click();await page.getByRole('combobox',{name:'Presentación',exact:true}).selectOption('client');await expect(layout).toHaveValue('memory_sheet_price');
});


test('release notice opens the announced version and Options keep language and appearance', async ({page}) => {
  await bridge(page, {releaseTag:"v26.2.0"});
  await expect(page.getByRole("status").filter({hasText:"CP Obras 26.2.0 disponible"})).toBeVisible();
  await page.getByRole("link",{name:"Abrir release y descargar"}).click();
  await expect.poll(()=>page.evaluate(()=>window.__calls.find(c=>c.command==="open_release")?.args.tag)).toBe("v26.2.0");
  await page.getByRole("button",{name:"Cerrar aviso de actualización"}).click();
  await page.getByRole("button",{name:"Opciones",exact:true}).click();
  await page.getByRole("radio",{name:"City Night"}).check();
  await expect(page.locator("html")).toHaveAttribute("data-color-palette","city-night");
  await page.getByRole("combobox",{name:"Idioma",exact:true}).selectOption("en");
  await expect(page.getByRole("heading",{name:"Appearance",exact:true})).toBeVisible();
  await page.getByRole("link",{name:"Suggestions and issues"}).click();
  await expect.poll(()=>page.evaluate(()=>window.__calls.find(c=>c.command==="open_project_link")?.args.link)).toBe("issues");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang","en");
  await expect(page.locator("html")).toHaveAttribute("data-color-palette","city-night");
});

test("operational views follow the selected language and keep project data unchanged", async ({page}) => {
  await bridge(page, {indirectCosts:true});
  await page.getByRole("button", {name:"Opciones",exact:true}).click();
  await page.getByRole("combobox", {name:"Idioma",exact:true}).selectOption("en");
  await page.getByRole("button", {name:"Back to Home",exact:true}).click();
  await expect(page.getByRole("heading", {name:"Projects",exact:true})).toBeVisible();
  await expect(page.locator(".list-table-pane thead th")).toHaveText(["PROJECT", "ORGANIZATION", "CLIENT", "CURRENCY", ""]);
  await expect(page.locator(".home-cash-card h2")).toHaveText(["Recent expenses", "Recent income"]);
  await expect(page.getByText("Obra de prueba",{exact:true}).first()).toBeVisible();
  await page.getByRole("button", {name:"Open ›",exact:true}).first().click();
  await expect(page.locator(".budget-grid th").last()).toHaveText("AMOUNT");
  await page.getByRole("tab", {name:"Quantity takeoffs",exact:true}).click();
  await expect(page.getByText("Factor × Length × Width × Height",{exact:true})).toBeVisible();
  await expect(page.locator(".takeoff-table th").nth(3)).toHaveText("W");
  await expect(page.locator(".budget-grid")).toContainText("Hormigón");
  await page.getByRole("tab", {name:"Scope of work",exact:true}).click();
  const editor = page.locator("[data-memory-editor]");
  await expect(editor.getByRole("textbox", {name:"Scope of work",exact:true})).toBeVisible();
  await expect(editor.getByRole("button", {name:"Bulleted list",exact:true})).toHaveText("• List");
  await expect(page.locator("[data-presentation-status]")).toHaveText("Saved");
  await page.locator('[data-action="open-price-determination"]').first().click();
  await expect(page.locator(".price-detail-heading h2")).toHaveText("Indirect costs");
  const concept = page.locator(".price-row.selected [data-price-label]");
  await expect(concept).toHaveValue("Indirect costs");
  await concept.fill("Custom indirect costs");
  await concept.fill("Indirect costs");
  await page.locator('[name="price-reference"]').fill("5");
  await page.getByRole("button", {name:"Save pricing",exact:true}).click();
  await expect.poll(() => page.evaluate(() => window.__calls.findLast(c => c.command === "save_price_definition")?.args.definition.rows.find(row => row.role === "overhead").label)).toBe("Gastos indirectos");
  await page.getByRole("button", {name:"← Home",exact:true}).click();
  await page.getByRole("button", {name:"Options",exact:true}).click();
  await page.getByRole("combobox", {name:"Language",exact:true}).selectOption("fr");
  await expect(page.getByRole("heading", {name:"Apparence",exact:true})).toBeVisible();
  await expect(page.getByRole("link", {name:"Dépôt du projet",exact:true})).toBeVisible();
  await page.getByRole("combobox", {name:"Langue",exact:true}).selectOption("pt-BR");
  await expect(page.getByRole("heading", {name:"Aparência",exact:true})).toBeVisible();
  await expect(page.getByRole("button", {name:"Importar banco de dados…",exact:true})).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang","pt-BR");
  await expect(page.locator(".list-table-pane thead th")).toHaveText(["OBRA", "ORGANIZAÇÃO", "CLIENTE", "MOEDA", ""]);
  await expect(page.getByText("Obra de prueba",{exact:true}).first()).toBeVisible();
});

for (const [locale, projectHeading, estimateHeading, tabs, warning, requestHeading, pricingSheet, remaining] of [
  ["en", "Project overview", "Project estimates", ["Materials and stock", "Subcontracting", "Site logbook", "Progress certificates", "Finance", "Dashboard"], "The reference estimate is still a draft", "Requests for quotes", "Pricing spreadsheet", "Outstanding: 1"],
  ["pt-BR", "Ficha da obra", "Orçamentos da obra", ["Materiais e estoque", "Subcontratações", "Diário de obra", "Medições", "Finanças", "Painel"], "O orçamento de referência ainda está em elaboração", "Solicitações de cotação", "Planilha para preencher preços", "Pendente: 1"],
  ["fr", "Fiche du chantier", "Devis du chantier", ["Matériaux et stock", "Sous-traitance", "Journal de chantier", "Décomptes de travaux", "Finances", "Tableau de bord"], "Le devis de référence est encore à l’état de brouillon", "Demandes de devis", "Tableur de saisie des prix", "Restant : 1"],
]) {
  test(`project and procurement labels follow the selected language (${locale})`, async ({page}) => {
    await page.addInitScript(language => localStorage.setItem("cpobras:interface-language", language), locale);
    await bridge(page, {financialReport: {alerts: ["El presupuesto de referencia aún es un borrador"]}});
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await page.locator('[data-action="open-project"]').first().click();
    await page.locator('[data-action="open-management"]').click();
    await expect(page.getByRole("heading", {name: projectHeading, exact: true})).toBeVisible();
    await expect(page.getByRole("heading", {name: estimateHeading, exact: true})).toBeVisible();
    await expect(page.getByText("Presupuesto inicial", {exact: true}).first()).toBeVisible();
    await page.evaluate(() => {
      window.__quotationRequests = [{
        id: "quote-1", kind: "material", title: "Corralón", number: "SOL-0001", date: "2026-11-05", currency: "ARS",
        items: [{id: "quote-row-1", description: "Acero", unit: "kg", quantity: "1"}],
      }];
    });
    await page.locator('[data-action="manage-dashboard-budget"]').first().click();
    await page.getByRole("button", {name: {en: "Project management", "pt-BR": "Gestão da obra", fr: "Gestion du chantier"}[locale], exact: true}).click();
    await expect(page.locator(".operations-tabs button")).toHaveText(tabs);
    await expect(page.locator(".operations-alert")).toHaveText(warning);
    await expect(page.getByRole("heading", {name: requestHeading, exact: true})).toBeVisible();
    await expect(page.getByRole("button", {name: pricingSheet, exact: true})).toBeVisible();
    await expect(page.locator(".quote-quantity").getByText(remaining, {exact: true})).toBeVisible();
    await expect(page.getByRole("heading", {name: "Corralón", exact: true})).toBeVisible();
  });
}

test("contextual AI expands the memory, creates items with catalog pricing and links PERT tasks", async ({page}) => {
  await bridge(page, {aiForms:true});
  await page.getByRole("button", {name:"Opciones",exact:true}).click();
  await page.getByRole("button", {name:"Configurar IA",exact:true}).click();
  const dialog = page.locator(".ai-action-dialog");
  await dialog.getByLabel("Proveedor de IA").selectOption("lmstudio");
  const modelPicker = dialog.getByRole("combobox", {name:"Modelo de IA"});
  await expect(modelPicker.getByRole("option", {name:"Modelo local de prueba · Cargado"})).toBeAttached();
  await modelPicker.selectOption("local-test-model");
  await dialog.getByRole("button", {name:"Guardar configuración de IA",exact:true}).click();
  await expect(dialog.getByLabel("Modelo de IA")).toHaveValue("local-test-model");
  await dialog.getByRole("button", {name:"Cerrar",exact:true}).click();
  await page.getByRole("button", {name:"Volver a Inicio",exact:true}).click();
  await page.getByRole("button", {name:"Abrir ›",exact:true}).click();

  await page.getByRole("tab", {name:"Memoria descriptiva",exact:true}).click();
  const memory = page.locator("[name=budget-memory]");
  await memory.fill("Deck de 12 m².");
  await page.getByRole("button", {name:"Ampliar memoria con IA",exact:true}).click();
  await expect(dialog.getByLabel("Borrador de la memoria")).toHaveValue("## Alcance\nMontaje del deck y revisión final.");
  await expect(memory).toHaveValue("Deck de 12 m².");
  await dialog.getByRole("button", {name:"Usar este borrador",exact:true}).click();
  await expect(memory).toHaveValue("## Alcance\nMontaje del deck y revisión final.");

  await page.getByRole("button", {name:"Proponer partidas con IA",exact:true}).click();
  await dialog.getByLabel("Descripción o instrucciones").fill("Colocación de 12 m² de deck.");
  await dialog.getByRole("button", {name:"Generar propuesta",exact:true}).click();
  await expect(dialog.getByLabel("Cantidad Colocación de deck")).toHaveValue("12");
  await expect(dialog).toContainText("200,00");
  expect(await page.evaluate(() => window.__calls.filter(c => c.command === "apply_reviewed_budget_batch").length)).toBe(0);
  await dialog.getByRole("button", {name:"Incorporar partidas",exact:true}).click();
  await expect(page.locator(".budget-grid")).toContainText("Colocación de deck");
  const batch = await page.evaluate(() => window.__calls.find(c => c.command === "apply_reviewed_budget_batch").args.batch);
  expect(batch.acus[0].components[0].expected_resource.price).toBe("100");

  await page.getByRole("button", {name:"Planificación",exact:true}).click();
  await page.getByRole("button", {name:"Proponer tareas con IA",exact:true}).click();
  await dialog.getByRole("button", {name:"Generar propuesta",exact:true}).click();
  const days = dialog.getByLabel("Duración de Colocar deck");
  await expect(days).toHaveValue("3");
  await expect(dialog).toContainText("Según el ACU (Acero)");
  await days.fill("4");
  await dialog.getByRole("button", {name:"Incorporar al PERT",exact:true}).click();
  await expect(page.locator("[data-pert-canvas]")).toContainText("Colocar deck");
  const tasks = await page.evaluate(() => window.__calls.findLast(c => c.command === "save_project_plan").args.plan.tasks);
  expect(tasks[0]).toMatchObject({duration_days:4, estimate_line_id:batch.creates[0].id});
  expect(tasks[1].predecessors).toEqual([{task_id:tasks[0].id, kind:"FS", lag_days:0}]);
});

test('P2P section editors reserve planning, site book and pricing independently', async ({page}) => {
  await bridge(page, { remoteEditors: ['planning', 'site_book', 'price'] });
  await page.locator('[data-action=open-sharing]').first().click();
  await page.getByLabel('Invitación del propietario').fill('cpobras1:colaborador');
  await page.getByRole('button', { name: 'Vincular obra' }).click();
  await page.getByRole('button', { name: 'Inicio / Obras', exact: true }).click();
  await page.locator('.external-project-row').getByRole('button', { name: 'Abrir ›' }).click();
  await expect(page.locator('.remote-context')).toContainText('Edición compartida');
  const events = () => page.evaluate(() => window.__calls
    .filter(c => c.command === 'p2p_live' && !['status','renew'].includes(c.args.request.action))
    .map(c => c.args.request));

  await page.locator('[data-action=open-planning]').first().click();
  await page.locator('[data-action=plan-edit]').first().click();
  expect(await events()).toMatchObject([{action:'acquire',resource:'planning'}]);
  await page.getByLabel('Nombre', {exact:true}).fill('Replanteo actualizado');
  await page.getByRole('button', {name:'Guardar tarea y recalcular'}).click();
  await expect(page.locator('.pert-node')).toContainText('Replanteo actualizado');

  await page.locator('[data-action=open-operations]').first().click();
  await page.getByRole('button', {name:'Libro de obra', exact:true}).click();
  await page.getByLabel('Descripción del parte').fill('Borrador compartido');
  await page.getByRole('button', {name:'Guardar borrador', exact:true}).click();
  await expect(page.locator('.site-book tbody')).toContainText('Borrador compartido');
  await page.locator('[data-action=ops-book-edit]').click();
  await page.locator('[data-action=ops-book-cancel]').click();

  await page.locator('[data-action=open-price-determination]').first().click();
  await page.locator('[data-action=price-add-group]').click();
  await page.getByLabel('Descripción del detalle').fill('Grupo compartido');
  await page.locator('#price-item-form [type=submit]').click();
  await expect(page.locator('.price-group')).toContainText('Grupo compartido');

  const requests = await events();
  expect(requests.map(r => [r.action,r.resource])).toEqual([
    ['acquire','planning'], ['apply','planning'], ['release','planning'],
    ['acquire','site_book'], ['apply','site_book'], ['release','site_book'],
    ['acquire','site_book'], ['release','site_book'],
    ['acquire','price:remote-estimate'], ['apply','price:remote-estimate'], ['release','price:remote-estimate'],
  ]);
  const writes = ['save_project_plan', 'save_site_entry', 'save_price_definition'];
  expect(requests.filter(r => r.action === 'apply').map(r => r.command)).toEqual(writes);
  expect(await page.evaluate(names => window.__calls.some(c => names.includes(c.command)), writes)).toBe(false);
});

test('P2P profile editor keeps the lease across autosaves and preserves private fields', async ({page}) => {
  await bridge(page, { remoteEditors: ['project_data'], remotePermissions: { planning: false } });
  await page.locator('[data-action=open-sharing]').first().click();
  await page.getByLabel('Invitación del propietario').fill('cpobras1:perfil');
  await page.getByRole('button', { name: 'Vincular obra' }).click();
  await page.getByRole('button', { name: 'Inicio / Obras', exact: true }).click();
  await page.locator('.external-project-row').getByRole('button', { name: 'Abrir ›' }).click();
  await expect(page.locator('.remote-context')).toContainText('Edición compartida');
  const requests = () => page.evaluate(() => window.__calls
    .filter(c => c.command === 'p2p_live' && c.args.request.resource === 'project_data' &&
      c.args.request.action !== 'renew')
    .map(c => c.args.request));

  await page.getByRole('button', {name:'Proyecto',exact:true}).click();
  await page.locator('[data-action=manage-dashboard-profile]').first().click();
  const form = page.locator('.physical-profile-editor');
  await expect(form.locator('[name=attr-tax_percent]')).toBeDisabled();
  await expect(form.locator('[name=attr-responsible_id]')).toBeDisabled();
  await form.locator('[name=attr-estimated_area]').fill('125,25');
  await page.clock.fastForward(600);
  await expect(form.locator('[data-profile-save-status]')).toHaveAttribute('data-status', 'saved');
  expect(await requests()).toMatchObject([
    { action:'acquire' },
    { action:'apply', command:'save_project_profile', args: {id:null, revision:0, attributes:{estimated_area:'125,25'}} },
  ]);
  await form.locator('[name=attr-description]').fill('Edificio de oficinas');
  await form.locator('[type=submit]').click();
  await expect(page.locator('.card-profile')).toContainText('Edificio de oficinas');
  const changes = await requests();
  expect(changes.at(-2)).toMatchObject({
    action:'apply', command:'save_project_profile', args:{id:'profile', revision:1},
  });
  expect(changes.at(-2).args.attributes).not.toHaveProperty('tax_percent');
  expect(changes.at(-1).action).toBe('release');
  expect(await page.evaluate(() => window.__calls.some(c => c.command === 'save_management_record'))).toBe(false);
});


test('a remote certificate editor reserves the issued estimate, saves a draft and cannot issue', async ({page}) => {
  await bridge(page, {remoteIssued:true, remoteEditors:['certificates']});
  await page.locator('[data-action=open-sharing]').first().click();
  await page.getByLabel('Invitación del propietario').fill('cpobras1:certificados');
  await page.getByRole('button', {name:'Vincular obra'}).click();
  await page.getByRole('button', {name:'Inicio / Obras', exact:true}).click();
  await page.locator('.external-project-row').getByRole('button', {name:'Abrir ›'}).click();
  await expect(page.locator('.remote-context')).toContainText('Edición compartida');
  await page.locator('[data-action=open-operations]').first().click();
  await page.getByRole('button', {name:'Certificaciones', exact:true}).click();
  await page.locator('[data-action=ops-cert-resume]').click();
  const editor = page.locator('#certificate-workflow-form');
  await expect(editor.locator('[data-action=ops-cert-issue]')).toHaveCount(0);
  await expect(editor.locator('[name=notes]')).toHaveValue('Borrador original');
  await editor.locator('[name=notes]').fill('Avance compartido');
  await editor.locator('[data-action=ops-cert-close]').click();
  await expect(editor).toHaveCount(0);
  const calls = await page.evaluate(() => window.__calls);
  const edits = calls.filter(c => c.command === 'p2p_live' &&
    c.args.request.resource === 'certificates:remote-estimate').map(c => c.args.request);
  expect(edits[0].action).toBe('acquire');
  expect(edits.at(-1)).toMatchObject({action:'release',lease:'granted'});
  expect(edits.find(e => e.command === 'save_certificate_draft')).toMatchObject({
    lease:'granted',args:{draft:{id:'remote-draft',operation:{notes:'Avance compartido'}}},
  });
  expect(calls.some(c => ['save_certificate_draft','issue_certificate_draft'].includes(c.command))).toBe(false);
});
