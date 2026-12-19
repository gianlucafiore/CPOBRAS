//! Typed, project-scoped edits. The network never dispatches Tauri commands.
//! The coordinator holds the store and the verified lease until commit.
use crate::commands::{budgets::LineView, measurements::takeoff_view};
use cpobras_core::Currency;
use cpobras_storage::{
    budget_sections::BudgetSection,
    budget_tools::LineEdit,
    estimates::{EstimateItem, SectionAssignment},
    line_workflows::LineResourceInput,
    takeoffs::TakeoffRow,
    LocalStore,
};
use rust_decimal::Decimal;
use serde::{Deserialize, Deserializer};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use uuid::Uuid;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const WRONG_TARGET: &str = "Los datos no corresponden a la edición reservada";
const NEED_RESOURCES: &str = "Se necesita permiso de edición de insumos y composiciones";

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct LineFields {
    description: String,
    unit: String,
    quantity: String,
    unit_cost: String,
    #[serde(default, deserialize_with = "section_choice")]
    section_id: Option<SectionAssignment>,
}

// Missing means preserve the assignment. Explicit null means remove the assignment.
fn section_choice<'de, D: Deserializer<'de>>(
    d: D,
) -> std::result::Result<Option<SectionAssignment>, D::Error> {
    Ok(Some(SectionAssignment::Set(Option::<Uuid>::deserialize(
        d,
    )?)))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "snake_case")]
enum LineEditRequest {
    UpdateEstimateLine(LineFields),
    SaveTakeoff {
        id: Option<Uuid>,
        note: String,
        factor: String,
        length: String,
        width: String,
        height: String,
        sign: i64,
        position: i64,
    },
    ApplyTakeoff {},
    DeleteTakeoff {
        id: Uuid,
    },
    DeleteEstimateLine {},
    SetLineFormula {
        expression: String,
        variables: BTreeMap<String, Decimal>,
    },
}

#[derive(Deserialize)]
#[serde(
    deny_unknown_fields,
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
enum BudgetEditRequest {
    AddEstimateLine(LineFields),
    AddLineFromAnalysis {
        analysis_id: Uuid,
        quantity: String,
        section_id: Option<Uuid>,
    },
    DuplicateBudgetLine {
        line_id: Uuid,
    },
    MoveBudgetLine {
        line_id: Uuid,
        before_id: Option<Uuid>,
        section_id: Option<Uuid>,
    },
    AssignLineSection {
        line_id: Uuid,
        section_id: Uuid,
    },
    EditBudgetLines {
        changes: Vec<LineEdit>,
        order: Vec<Uuid>,
    },
    SaveBudgetSection {
        id: Option<Uuid>,
        parent_id: Option<Uuid>,
        code: String,
        title: String,
        position: i64,
    },
    MoveBudgetSection {
        section_id: Uuid,
        before_id: Option<Uuid>,
    },
    DeleteBudgetSectionContents {
        section_id: Uuid,
        expected_title: String,
        expected_sections: Vec<Uuid>,
        expected_lines: Vec<Uuid>,
    },
    SaveLineResources {
        line_id: Uuid,
        components: Vec<LineResourceInput>,
    },
    RemoveLineResource {
        line_id: Uuid,
        component_index: usize,
        resource_id: Uuid,
    },
    SetLineComponentsIncluded {
        line_id: Uuid,
        analysis_id: Uuid,
        indices: Vec<usize>,
        included: bool,
    },
}

pub(super) fn apply(
    store: &mut LocalStore,
    project: Uuid,
    resource: &str,
    command: &str,
    args: Value,
    can_edit_resources: bool,
) -> std::result::Result<Value, String> {
    let edit = Edit {
        project,
        can_edit_resources,
    };
    edit.run(store, resource, command, args)
        .map_err(|e| e.to_string())
}

struct Edit {
    project: Uuid,
    can_edit_resources: bool,
}

impl Edit {
    fn run(
        &self,
        store: &mut LocalStore,
        resource: &str,
        command: &str,
        mut args: Value,
    ) -> Result<Value> {
        let parts: Vec<_> = resource.split(':').collect();
        let (estimate, line) = match parts.as_slice() {
            ["line", estimate, line] => (Uuid::parse_str(estimate)?, Some(Uuid::parse_str(line)?)),
            ["budget", estimate] => (Uuid::parse_str(estimate)?, None),
            _ => return Err(WRONG_TARGET.into()),
        };
        // There must be exactly one spelling of each key in the lease table.
        let canonical = match line {
            Some(id) => format!("line:{estimate}:{id}"),
            None => format!("budget:{estimate}"),
        };
        if resource != canonical {
            return Err(WRONG_TARGET.into());
        }
        let params = args.as_object_mut().ok_or(WRONG_TARGET)?;
        let mut check_id = |field: &str, expected: Uuid| -> Result<()> {
            match params.remove(field) {
                Some(id) if id == json!(expected) => Ok(()),
                None if command == "delete_takeoff" => Ok(()),
                _ => Err(WRONG_TARGET.into()),
            }
        };
        check_id("estimateId", estimate)?;
        if let Some(id) = line {
            check_id("lineId", id)?;
        }
        if !store.list_projects()?.iter().any(|p| p.id == self.project)
            || store.project_organization(self.project)?.ownership != "own"
            || !store
                .list_project_estimates(self.project)?
                .iter()
                .any(|e| e.id == estimate && !e.issued)
        {
            return Err("El presupuesto no pertenece a la obra o no está en elaboración".into());
        }

        let request = Value::Object([(command.to_owned(), args)].into_iter().collect());
        if let Some(id) = line {
            let change: LineEditRequest = serde_json::from_value(request)?;
            let item = store
                .estimate_items(estimate)?
                .into_iter()
                .find(|l| l.id == id)
                .ok_or(WRONG_TARGET)?;
            self.line(store, item, change)
        } else {
            let change: BudgetEditRequest = serde_json::from_value(request)?;
            self.budget(store, estimate, change)
        }
    }

    fn require_resources(&self) -> Result<()> {
        if !self.can_edit_resources {
            return Err(NEED_RESOURCES.into());
        }
        Ok(())
    }

    // Match export_budget's line_analyses projection. A UUID known from some
    // other project never grants access to the owner's private catalog.
    fn shared_analyses(
        &self,
        store: &LocalStore,
        currency: Option<Currency>,
    ) -> Result<BTreeSet<Uuid>> {
        let mut ids = BTreeSet::new();
        for budget in store.list_project_estimates(self.project)? {
            if currency.is_some_and(|c| c != budget.currency) {
                continue;
            }
            for item in store.estimate_items(budget.id)? {
                if let Some(id) = item.analysis_id {
                    if !ids.contains(&id) && store.is_line_analysis(id)? {
                        ids.insert(id);
                    }
                }
            }
        }
        Ok(ids)
    }

    fn check_override(&self, item: &EstimateItem, unit: &str, cost: Decimal) -> Result<()> {
        if item.analysis_id.is_some() && (item.unit != unit || item.unit_cost_snapshot != cost) {
            self.require_resources()?;
        }
        Ok(())
    }

    fn check_deletion(&self, store: &LocalStore, estimate: Uuid, ids: &[Uuid]) -> Result<()> {
        let selected = ids.iter().copied().collect::<BTreeSet<_>>();
        if !self.can_edit_resources
            && store
                .estimate_items(estimate)?
                .iter()
                .any(|l| selected.contains(&l.id) && l.analysis_id.is_some())
        {
            return Err(NEED_RESOURCES.into());
        }
        // The normal deletion path also revises linked plans. A budget lease
        // alone cannot authorize a change to the planning document.
        if store.project_plan(self.project)?.is_some_and(|p| {
            p.plan
                .tasks
                .iter()
                .any(|t| t.estimate_line_id.is_some_and(|id| selected.contains(&id)))
        }) {
            return Err("Desvinculá la partida de la planificación antes de eliminarla".into());
        }
        Ok(())
    }

    fn line(
        &self,
        store: &mut LocalStore,
        mut item: EstimateItem,
        change: LineEditRequest,
    ) -> Result<Value> {
        use LineEditRequest::*;
        let (estimate, line) = (item.estimate_id, item.id);
        let check_takeoff = |store: &LocalStore, id: Uuid| -> Result<()> {
            if !store
                .list_takeoff_rows(estimate, line)?
                .iter()
                .any(|row| row.id == id)
            {
                return Err(WRONG_TARGET.into());
            }
            Ok(())
        };
        match change {
            UpdateEstimateLine(fields) => {
                let cost = decimal(&fields.unit_cost)?;
                let unit = fields.unit.trim();
                self.check_override(&item, unit, cost)?;
                if item.unit != unit || item.unit_cost_snapshot != cost {
                    item.analysis_id = None;
                }
                item.description = fields.description.trim().to_owned();
                item.unit = unit.to_owned();
                item.quantity = decimal(&fields.quantity)?;
                item.unit_cost_snapshot = cost;
                store.update_estimate_item_with_section(
                    &item,
                    fields.section_id.unwrap_or(SectionAssignment::Keep),
                )?;
                return Ok(json!(LineView::from(item)));
            }
            DeleteEstimateLine {} => {
                self.check_deletion(store, estimate, &[line])?;
                store.delete_estimate_item(estimate, line)?;
            }
            SaveTakeoff {
                id,
                note,
                factor,
                length,
                width,
                height,
                sign,
                position,
            } => {
                // The SQL upsert is keyed only by id. A caller-supplied id must
                // already exist under this exact line. New ids are owner-generated.
                if let Some(id) = id {
                    check_takeoff(store, id)?;
                }
                let row = TakeoffRow {
                    id: id.unwrap_or_else(Uuid::new_v4),
                    estimate_id: estimate,
                    line_id: line,
                    note,
                    factor: decimal(&factor)?,
                    length: decimal(&length)?,
                    width: decimal(&width)?,
                    height: decimal(&height)?,
                    sign,
                    position,
                };
                let result = takeoff_view(row.clone())?;
                store.save_applied_takeoff_row(&row)?;
                return Ok(json!(result));
            }
            ApplyTakeoff {} => {
                return Ok(json!(store
                    .apply_takeoff_to_line(estimate, line)?
                    .to_string()))
            }
            DeleteTakeoff { id } => {
                check_takeoff(store, id)?;
                store.delete_takeoff_row(id)?;
            }
            SetLineFormula {
                expression,
                variables,
            } => {
                return Ok(json!(store
                    .set_line_formula(estimate, line, &expression, &variables)?
                    .to_string()))
            }
        }
        Ok(Value::Null)
    }

    fn budget(
        &self,
        store: &mut LocalStore,
        estimate: Uuid,
        change: BudgetEditRequest,
    ) -> Result<Value> {
        use BudgetEditRequest::*;
        match change {
            AddEstimateLine(fields) => {
                let item = EstimateItem {
                    id: Uuid::new_v4(),
                    estimate_id: estimate,
                    position: next_position(store, estimate)?,
                    analysis_id: None,
                    description: fields.description.trim().to_owned(),
                    unit: fields.unit.trim().to_owned(),
                    quantity: decimal(&fields.quantity)?,
                    unit_cost_snapshot: decimal(&fields.unit_cost)?,
                };
                store.add_estimate_item_with_section(
                    &item,
                    fields.section_id.unwrap_or(SectionAssignment::Keep),
                )?;
                return Ok(json!(LineView::from(item)));
            }
            AddLineFromAnalysis {
                analysis_id,
                quantity,
                section_id,
            } => {
                self.require_resources()?;
                if !store
                    .get_estimate(estimate)?
                    .is_some_and(|e| e.currency == Currency::Ars)
                    || !self
                        .shared_analyses(store, Some(Currency::Ars))?
                        .contains(&analysis_id)
                {
                    return Err("Seleccioná un ACU compartido de la obra en pesos".into());
                }
                let analysis = store.get_analysis(analysis_id)?.ok_or(WRONG_TARGET)?;
                let item = EstimateItem {
                    id: Uuid::new_v4(),
                    estimate_id: estimate,
                    position: next_position(store, estimate)?,
                    analysis_id: Some(analysis_id),
                    unit_cost_snapshot: analysis.direct_unit_cost().map_err(|e| e.to_string())?,
                    description: analysis.description,
                    unit: analysis.unit,
                    quantity: decimal(&quantity)?,
                };
                store.add_estimate_item_with_section(&item, SectionAssignment::Set(section_id))?;
                // Estimate-specific prices may produce a different immutable ACU.
                let saved = store
                    .estimate_items(estimate)?
                    .into_iter()
                    .find(|l| l.id == item.id)
                    .ok_or(WRONG_TARGET)?;
                return Ok(json!(LineView::from(saved)));
            }
            DuplicateBudgetLine { line_id } => {
                return Ok(json!(store.duplicate_budget_line(estimate, line_id)?))
            }
            MoveBudgetLine {
                line_id,
                before_id,
                section_id,
            } => {
                store.move_budget_line(estimate, line_id, before_id, section_id)?;
            }
            AssignLineSection {
                line_id,
                section_id,
            } => {
                store.assign_line_section(estimate, line_id, section_id)?;
            }
            EditBudgetLines { changes, order } => {
                let mut current: BTreeMap<_, _> = store
                    .estimate_items(estimate)?
                    .into_iter()
                    .map(|l| (l.id, l))
                    .collect();
                for change in &changes {
                    let item = current.remove(&change.id).ok_or(WRONG_TARGET)?;
                    self.check_override(&item, &change.unit, change.unit_cost)?;
                }
                store.edit_budget_lines(estimate, &changes, &order)?;
            }
            SaveBudgetSection {
                id,
                parent_id,
                mut code,
                title,
                position,
            } => {
                let sections = store.list_budget_sections(estimate)?;
                for existing in [id, parent_id].into_iter().flatten() {
                    if !sections.iter().any(|s| s.id == existing) {
                        return Err(WRONG_TARGET.into());
                    }
                }
                if title.trim().is_empty() || position < 0 {
                    return Err("Rubro inválido".into());
                }
                if code.trim().is_empty() {
                    code = store.automatic_code(&format!("section:{estimate}"))?;
                }
                let section = BudgetSection {
                    id: id.unwrap_or_else(Uuid::new_v4),
                    estimate_id: estimate,
                    parent_id,
                    code,
                    title,
                    position,
                };
                store.save_budget_section(&section)?;
                return Ok(json!(section));
            }
            MoveBudgetSection {
                section_id,
                before_id,
            } => store.move_budget_section(estimate, section_id, before_id)?,
            DeleteBudgetSectionContents {
                section_id,
                expected_title,
                expected_sections,
                expected_lines,
            } => {
                self.check_deletion(store, estimate, &expected_lines)?;
                return Ok(json!(store.delete_budget_section_contents(
                    estimate,
                    section_id,
                    &expected_title,
                    &expected_sections,
                    &expected_lines
                )?));
            }
            SaveLineResources {
                line_id,
                components,
            } => {
                self.require_resources()?;
                let mut requested = components
                    .iter()
                    .map(|c| c.resource_id)
                    .collect::<BTreeSet<_>>();
                for id in self.shared_analyses(store, None)? {
                    if let Some(analysis) = store.get_analysis(id)? {
                        for component in analysis.components {
                            requested.remove(&component.resource_id);
                        }
                    }
                    if requested.is_empty() {
                        break;
                    }
                }
                if !requested.is_empty() {
                    return Err("El insumo no forma parte de las composiciones compartidas".into());
                }
                return Ok(json!(store.save_estimate_resources_only(
                    estimate,
                    line_id,
                    &components
                )?));
            }
            RemoveLineResource {
                line_id,
                component_index,
                resource_id,
            } => {
                self.require_resources()?;
                store.remove_line_resource(estimate, line_id, component_index, resource_id)?;
            }
            SetLineComponentsIncluded {
                line_id,
                analysis_id,
                indices,
                included,
            } => {
                self.require_resources()?;
                store.set_line_components_included(
                    estimate,
                    line_id,
                    analysis_id,
                    &indices,
                    included,
                )?;
            }
        }
        Ok(Value::Null)
    }
}

fn next_position(store: &LocalStore, estimate: Uuid) -> Result<i64> {
    Ok(store
        .estimate_items(estimate)?
        .last()
        .map_or(Some(0), |l| l.position.checked_add(1))
        .ok_or("Orden fuera de rango")?)
}

fn decimal(s: &str) -> Result<Decimal> {
    Ok(s.trim().replace(',', ".").parse()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use cpobras_core::{Client, Currency, Project, ResourceKind};
    use cpobras_storage::{estimates::Estimate, resource_catalog::Resource};

    fn fixture() -> (LocalStore, Uuid, Uuid, Uuid) {
        let mut store = LocalStore::in_memory().unwrap();
        let client = Client {
            id: Uuid::new_v4(),
            name: "Comitente".into(),
            cuit: None,
        };
        store.save_client(&client).unwrap();
        let project = Project {
            id: Uuid::new_v4(),
            name: "Obra".into(),
            client_id: client.id,
            currency: Currency::Ars,
        };
        store.save_project(&project).unwrap();
        let estimate = Estimate {
            id: Uuid::new_v4(),
            project_id: project.id,
            title: "Base".into(),
            currency: Currency::Ars,
            issued: false,
        };
        store.create_estimate(&estimate).unwrap();
        let id = estimate.id;
        let row = apply(&mut store, project.id, &format!("budget:{id}"), "add_estimate_line",
            json!({"estimateId":id,"description":"Muro","quantity":"2","unitCost":"100","unit":"m"}), false).unwrap();
        (
            store,
            project.id,
            id,
            serde_json::from_value(row["id"].clone()).unwrap(),
        )
    }

    #[test]
    fn line_and_section_commit_together_and_reject_wrong_targets() {
        let (mut store, project, estimate, line) = fixture();
        let key = format!("line:{estimate}:{line}");
        let budget = format!("budget:{estimate}");
        let mut args = json!({"estimateId":estimate,"lineId":line,"description":"Otro","quantity":"2,5","unitCost":"120","unit":"m"});
        let command = "update_estimate_line";
        assert!(apply(&mut store, project, &budget, command, args.clone(), false).is_err());
        assert!(apply(
            &mut store,
            Uuid::new_v4(),
            &key,
            command,
            args.clone(),
            false
        )
        .is_err());
        assert!(apply(
            &mut store,
            project,
            &key,
            "issue_estimate",
            args.clone(),
            false
        )
        .is_err());
        args["sectionId"] = json!(Uuid::new_v4());
        assert!(apply(&mut store, project, &key, command, args.clone(), false).is_err());
        assert_eq!(store.estimate_total(estimate).unwrap(), Decimal::from(200));

        let section = apply(
            &mut store,
            project,
            &budget,
            "save_budget_section",
            json!({"estimateId":estimate,"code":"01","title":"Rubro","position":0}),
            false,
        )
        .unwrap();
        let section_id: Uuid = serde_json::from_value(section["id"].clone()).unwrap();
        args["sectionId"] = json!(section_id);
        apply(&mut store, project, &key, command, args.clone(), false).unwrap();
        assert_eq!(
            store.list_line_sections(estimate).unwrap(),
            vec![(line, section_id)]
        );
        assert_eq!(store.estimate_total(estimate).unwrap(), Decimal::from(300));
        args["sectionId"] = Value::Null;
        apply(&mut store, project, &key, command, args.clone(), false).unwrap();
        assert!(store.list_line_sections(estimate).unwrap().is_empty());
        store.issue_estimate(estimate).unwrap();
        assert!(apply(&mut store, project, &key, command, args, true).is_err());
    }

    #[test]
    fn takeoffs_require_their_own_line_even_when_the_peer_knows_the_row_id() {
        let (mut store, project, estimate, line) = fixture();
        let key = format!("line:{estimate}:{line}");
        let args = json!({"estimateId":estimate,"lineId":line,"note":"Tramo","factor":"1","length":"4","width":"1","height":"1","sign":1,"position":0});
        let row = apply(
            &mut store,
            project,
            &key,
            "save_takeoff",
            args.clone(),
            false,
        )
        .unwrap();
        let id = &row["id"];
        assert_eq!(store.estimate_total(estimate).unwrap(), Decimal::from(400));
        let other = store.duplicate_budget_line(estimate, line).unwrap();
        let other_key = format!("line:{estimate}:{other}");
        let mut altered = args;
        altered["lineId"] = json!(other);
        altered["id"] = id.clone();
        altered["length"] = json!("99");
        assert!(apply(
            &mut store,
            project,
            &key,
            "save_takeoff",
            altered.clone(),
            false
        )
        .is_err());
        assert!(apply(
            &mut store,
            project,
            &other_key,
            "save_takeoff",
            altered,
            false
        )
        .is_err());
        assert!(apply(
            &mut store,
            project,
            &other_key,
            "delete_takeoff",
            json!({"id":id}),
            false
        )
        .is_err());
        assert_eq!(
            store.measured_line_quantity(estimate, line).unwrap(),
            Decimal::from(4)
        );
        apply(
            &mut store,
            project,
            &key,
            "delete_takeoff",
            json!({"id":id}),
            false,
        )
        .unwrap();
        assert!(store.list_takeoff_rows(estimate, line).unwrap().is_empty());
    }

    #[test]
    fn resource_edits_require_both_permissions_and_preserve_catalog_defaults() {
        let (mut store, project, estimate, line) = fixture();
        let resource = Resource {
            id: Uuid::new_v4(),
            code: "A".into(),
            description: "Arena".into(),
            unit: "m3".into(),
            kind: ResourceKind::Material,
            active: true,
        };
        store.save_resource(&resource).unwrap();
        let budget = format!("budget:{estimate}");
        let component =
            json!({"resourceId":resource.id,"quantity":"1","unitPrice":"20","dailyOutput":"40"});
        let args = json!({"estimateId":estimate,"lineId":line,"components":[component]});
        let command = "save_line_resources";
        // Existing in the global catalog alone is not sufficient.
        assert!(apply(&mut store, project, &budget, command, args.clone(), true).is_err());
        store
            .save_line_resources(
                estimate,
                line,
                &[LineResourceInput {
                    resource_id: resource.id,
                    quantity: 1.into(),
                    unit_price: 10.into(),
                    daily_output: None,
                    price_pending: false,
                    included: None,
                }],
            )
            .unwrap();
        assert!(apply(&mut store, project, &budget, command, args.clone(), false).is_err());
        let analysis = apply(&mut store, project, &budget, command, args.clone(), true).unwrap();
        assert_eq!(store.estimate_total(estimate).unwrap(), Decimal::from(40));
        assert_eq!(store.resource_daily_output(resource.id).unwrap(), None);
        let insert = "add_line_from_analysis";
        let mut from_acu = json!({"estimateId":estimate,"analysisId":Uuid::new_v4(),"sectionId":null,"quantity":"1"});
        assert!(apply(&mut store, project, &budget, insert, from_acu.clone(), true).is_err());
        from_acu["analysisId"] = analysis;
        assert!(apply(
            &mut store,
            project,
            &budget,
            insert,
            from_acu.clone(),
            false
        )
        .is_err());
        apply(&mut store, project, &budget, insert, from_acu, true).unwrap();
        assert_eq!(store.estimate_total(estimate).unwrap(), Decimal::from(60));
        let mut repriced = args;
        repriced["components"][0]["unitPrice"] = json!("30");
        apply(&mut store, project, &budget, command, repriced, true).unwrap();
        assert_eq!(store.estimate_total(estimate).unwrap(), Decimal::from(90));
        let price_override = json!({"estimateId":estimate,"lineId":line,"description":"Otro","quantity":"2","unitCost":"50","unit":"m"});
        assert!(apply(
            &mut store,
            project,
            &format!("line:{estimate}:{line}"),
            "update_estimate_line",
            price_override,
            false
        )
        .is_err());
        assert!(store.estimate_items(estimate).unwrap()[0]
            .analysis_id
            .is_some());
    }
}
