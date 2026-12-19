//! Explicit owner-side operations for the additional collaborative sections.
//! The caller has authenticated the peer and checked its live, unexpired lease.
//! Never forward an arbitrary IPC command or trust the project supplied by a peer.
use cpobras_core::{planning::Plan, price_determination::PriceDefinition};
use cpobras_storage::{management::ManagementRecord, LocalStore};
use serde::{de::DeserializeOwned, Deserialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use uuid::Uuid;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Rename {
    project_id: Uuid,
    project_name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProfileEdit {
    project_id: Uuid,
    id: Option<Uuid>,
    revision: u32,
    name: String,
    attributes: BTreeMap<String, String>,
}

// Do not take the owner's organization, contacts, financial defaults or
// directory references from a remote profile form. An owner creates its ID.
fn save_profile(
    store: &mut LocalStore,
    project: Uuid,
    a: ProfileEdit,
) -> Result<ManagementRecord, String> {
    check_project(a.project_id, project)?;
    let existing = store
        .management_records("project_profile", Some(project))
        .map_err(|e| e.to_string())?
        .into_iter()
        .next();
    if existing.as_ref().map(|r| r.id) != a.id
        || existing.as_ref().map_or(0, |r| r.revision) != a.revision
    {
        return Err("La ficha cambió. Recargá antes de guardar".into());
    }
    let mut record = if let Some(r) = existing {
        r
    } else {
        let p = store
            .get_project(project)
            .map_err(|e| e.to_string())?
            .ok_or("La obra ya no existe")?;
        ManagementRecord {
            id: Uuid::new_v4(),
            kind: "project_profile".into(),
            name: String::new(),
            code: String::new(),
            project_id: Some(project),
            revision: 0,
            parent_id: None,
            client_id: Some(p.client_id),
            company_id: store
                .project_organization(project)
                .map_err(|e| e.to_string())?
                .company_id,
            attributes: BTreeMap::new(),
        }
    };
    record.name = a.name.trim().to_owned();
    for (key, raw) in a.attributes {
        let value = raw.trim();
        match key.as_str() {
            "address" | "locality" | "province" => {
                if record.attributes.get(&key).map_or("", String::as_str) != value {
                    record.attributes.remove("address_lookup_status");
                    record.attributes.remove("address_lookup_point");
                }
            }
            "status" if matches!(value, "planned" | "active" | "paused" | "finished") => {}
            "estimated_area"
                if value.is_empty()
                    || value
                        .replace(',', ".")
                        .parse::<rust_decimal::Decimal>()
                        .is_ok_and(|d| d >= rust_decimal::Decimal::ZERO) => {}
            "building_type"
            | "estimated_dimensions"
            | "description"
            | "start_date"
            | "end_date" => {}
            _ => return Err("Campo o valor no admitido en la ficha compartida".into()),
        }
        record.attributes.insert(key, value.to_string());
    }
    // Local storage validates the profile, date range and revision in the same way as the owner UI.
    store
        .save_management_record(&record)
        .map_err(|e| e.to_string())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PlanEdit {
    project_id: Uuid,
    revision: u32,
    plan: Plan,
    as_of: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PriceEdit {
    estimate_id: Uuid,
    revision: u32,
    definition: PriceDefinition,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SiteDraft {
    project_id: Uuid,
    id: Option<Uuid>,
    revision: u32,
    description: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ConfirmEntry {
    project_id: Uuid,
    id: Uuid,
    revision: u32,
}

fn decode<T: DeserializeOwned>(args: Value) -> Result<T, String> {
    serde_json::from_value(args).map_err(|_| "Datos de edición inválidos".to_owned())
}

fn check_project(requested: Uuid, owner: Uuid) -> Result<(), String> {
    if requested != owner {
        return Err("La edición no corresponde a la obra compartida".into());
    }
    Ok(())
}

fn resources(store: &LocalStore, project: Uuid) -> Result<BTreeSet<Uuid>, String> {
    let mut ids = BTreeSet::new();
    for estimate in store
        .list_project_estimates(project)
        .map_err(|e| e.to_string())?
    {
        ids.extend(
            store
                .estimate_resource_prices(estimate.id)
                .map_err(|e| e.to_string())?
                .into_keys(),
        );
    }
    Ok(ids)
}

// LocalStore validates each line against the project and checks dependencies,
// but its local assignment picker can use the owner's entire resource library.
// Limit a peer to existing assignments and resources in this project's budgets.
fn check_assignments(store: &LocalStore, project: Uuid, plan: &Plan) -> Result<(), String> {
    if plan.tasks.iter().all(|t| t.assignments.is_empty()) {
        return Ok(());
    }
    let known = resources(store, project)?;
    let crews = store
        .management_records("crew", Some(project))
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|c| c.id)
        .collect::<BTreeSet<_>>();
    let previous = store
        .project_plan(project)
        .map_err(|e| e.to_string())?
        .into_iter()
        .flat_map(|p| p.plan.tasks)
        .flat_map(|t| t.assignments)
        .map(|a| (a.kind, a.resource_id))
        .collect::<BTreeSet<_>>();
    for a in plan.tasks.iter().flat_map(|t| &t.assignments) {
        let belongs = match a.kind.as_str() {
            "crew" => crews.contains(&a.resource_id),
            "equipment" | "resource" => known.contains(&a.resource_id),
            _ => false,
        };
        if !belongs && !previous.contains(&(a.kind.clone(), a.resource_id)) {
            return Err("La asignación no pertenece a la obra compartida".into());
        }
    }
    Ok(())
}

/// Only call this for a grant authorizing edits to the site book. Ordinary
/// observers keep receiving the original, confirmed-only document.
pub(super) fn include_site_drafts(
    store: &LocalStore,
    project: Uuid,
    data: &mut Value,
) -> Result<(), String> {
    if data["permissions"]["site_book"] != true || data["project"]["id"] != project.to_string() {
        return Err("El libro de obra no está habilitado".into());
    }
    data["site_book"] = serde_json::to_value(
        store
            .site_entries_for_editor(project)
            .map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub(super) fn apply(
    store: &mut LocalStore,
    project: Uuid,
    resource: &str,
    command: &str,
    args: Value,
) -> Result<Value, String> {
    if !store
        .list_projects()
        .map_err(|e| e.to_string())?
        .iter()
        .any(|p| p.id == project)
        || store
            .project_organization(project)
            .map_err(|e| e.to_string())?
            .ownership
            != "own"
    {
        return Err("La obra no está disponible para editar".into());
    }
    match (resource, command) {
        ("project_data", "save_project_profile") => {
            serde_json::to_value(save_profile(store, project, decode(args)?)?)
        }
        ("project_data", "update_project") => {
            let a: Rename = decode(args)?;
            check_project(a.project_id, project)?;
            let mut p = store
                .get_project(project)
                .map_err(|e| e.to_string())?
                .ok_or("La obra ya no existe")?;
            p.name = a.project_name.trim().to_owned();
            store.save_project(&p).map_err(|e| e.to_string())?;
            serde_json::to_value(p)
        }
        ("planning", "save_project_plan") => {
            let a: PlanEdit = decode(args)?;
            check_project(a.project_id, project)?;
            check_assignments(store, project, &a.plan)?;
            serde_json::to_value(
                store
                    .save_project_plan(project, a.revision, a.plan, &a.as_of)
                    .map_err(|e| e.to_string())?,
            )
        }
        (_, "save_price_definition") => {
            let a: PriceEdit = decode(args)?;
            if resource != format!("price:{}", a.estimate_id)
                || !store
                    .list_project_estimates(project)
                    .map_err(|e| e.to_string())?
                    .iter()
                    .any(|e| e.id == a.estimate_id)
            {
                return Err("El presupuesto no corresponde a esta edición".into());
            }
            let mut known = resources(store, project)?;
            if let Some(current) = store
                .stored_price_definition(a.estimate_id)
                .map_err(|e| e.to_string())?
            {
                known.extend(
                    current
                        .rows
                        .iter()
                        .flat_map(|r| &r.items)
                        .filter_map(|i| i.resource_id),
                );
            }
            if a.definition
                .rows
                .iter()
                .flat_map(|r| &r.items)
                .filter_map(|i| i.resource_id)
                .any(|id| !known.contains(&id))
            {
                return Err("El insumo no pertenece a la obra compartida".into());
            }
            serde_json::to_value(
                store
                    .save_price_definition(a.estimate_id, a.revision, &a.definition)
                    .map_err(|e| e.to_string())?,
            )
        }
        ("site_book", "save_site_entry") => {
            let a: SiteDraft = decode(args)?;
            check_project(a.project_id, project)?;
            // The storage UPDATE checks record, project, revision and draft state atomically.
            serde_json::to_value(
                store
                    .save_site_entry(project, a.id, a.revision, &a.description)
                    .map_err(|e| e.to_string())?,
            )
        }
        ("site_book", "confirm_site_entry") => {
            let a: ConfirmEntry = decode(args)?;
            check_project(a.project_id, project)?;
            serde_json::to_value(
                store
                    .confirm_site_entry(project, a.id, a.revision)
                    .map_err(|e| e.to_string())?,
            )
        }
        _ => return Err("La operación no pertenece al apartado reservado".into()),
    }
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use cpobras_core::{Client, Currency, Project};
    use cpobras_storage::{
        estimates::Estimate,
        sharing::{restrict_shared_document, SharingPermissions},
    };
    use serde_json::json;

    fn add_project(store: &mut LocalStore) -> Uuid {
        let client = Client {
            id: Uuid::new_v4(),
            name: "Cliente".into(),
            cuit: None,
        };
        store.save_client(&client).unwrap();
        let p = Project {
            id: Uuid::new_v4(),
            client_id: client.id,
            currency: Currency::Ars,
            name: "Proyecto".into(),
        };
        store.save_project(&p).unwrap();
        p.id
    }

    #[test]
    fn drafts_require_editor_projection_and_cannot_cross_projects() {
        let mut db = LocalStore::in_memory().unwrap();
        let p = add_project(&mut db);
        let other = add_project(&mut db);
        let d = apply(
            &mut db,
            p,
            "site_book",
            "save_site_entry",
            json!({
                "projectId":p,"revision":0,"description":"Borrador"
            }),
        )
        .unwrap();
        let other_entry = db.save_site_entry(other, None, 0, "Privado").unwrap();
        let mut doc = restrict_shared_document(
            db.shared_project_document(p, "2026-11-05").unwrap(),
            &SharingPermissions::default(),
        );
        assert_eq!(doc["site_book"], json!([]));
        assert!(include_site_drafts(&db, other, &mut doc).is_err());
        include_site_drafts(&db, p, &mut doc).unwrap();
        assert_eq!(doc["site_book"], json!([&d]));
        doc["permissions"]["site_book"] = Value::Bool(false);
        assert!(include_site_drafts(&db, p, &mut doc).is_err());
        assert!(apply(
            &mut db,
            p,
            "site_book",
            "confirm_site_entry",
            json!({
                "projectId":p,"id":other_entry.id,"revision":other_entry.revision
            })
        )
        .is_err());
        assert!(db.shared_site_entries(other).unwrap().is_empty());
        let confirm = json!({"projectId":p, "id":d["id"], "revision":d["revision"]});
        assert!(apply(
            &mut db,
            p,
            "planning",
            "confirm_site_entry",
            confirm.clone()
        )
        .is_err());
        apply(
            &mut db,
            p,
            "site_book",
            "confirm_site_entry",
            confirm.clone(),
        )
        .unwrap();
        assert!(apply(&mut db, p, "site_book", "confirm_site_entry", confirm).is_err());
        assert_eq!(db.shared_site_entries(p).unwrap().len(), 1);
    }

    #[test]
    fn rename_and_price_edits_are_scoped_and_versioned() {
        let mut db = LocalStore::in_memory().unwrap();
        let p = add_project(&mut db);
        let other = add_project(&mut db);
        for args in [
            json!({"projectId":other,"projectName":"Ajena"}),
            json!({"projectId":p,"projectName":"Cambio","clientId":Uuid::new_v4()}),
        ] {
            assert!(apply(&mut db, p, "project_data", "update_project", args).is_err());
        }
        apply(
            &mut db,
            p,
            "project_data",
            "update_project",
            json!({"projectId":p,"projectName":" Nueva "}),
        )
        .unwrap();
        assert_eq!(db.get_project(p).unwrap().unwrap().name, "Nueva");
        let e = Estimate {
            id: Uuid::new_v4(),
            project_id: p,
            title: "Precio".into(),
            currency: Currency::Ars,
            issued: false,
        };
        db.create_estimate(&e).unwrap();
        let def = db.get_price_definition(e.id).unwrap();
        let key = format!("price:{}", e.id);
        let args = json!({"estimateId":e.id,"definition":def.definition,"revision":def.revision});
        assert!(apply(&mut db, other, &key, "save_price_definition", args.clone()).is_err());
        assert!(apply(&mut db, p, "price", "save_price_definition", args.clone()).is_err());
        apply(&mut db, p, &key, "save_price_definition", args.clone()).unwrap();
        assert!(apply(&mut db, p, &key, "save_price_definition", args).is_err());
    }

    #[test]
    fn profile_edits_preserve_owner_fields_and_verify_identity() {
        let mut db = LocalStore::in_memory().unwrap();
        let p = add_project(&mut db);
        let mut edit = json!({"projectId":p,"revision":0,"name":"Fábrica","attributes":{"estimated_area":"27,2"}});
        let save = |s: &mut LocalStore, value: &Value| {
            apply(s, p, "project_data", "save_project_profile", value.clone())
        };
        let saved = save(&mut db, &edit).unwrap();
        assert!(save(&mut db, &edit).is_err());
        let id = saved["id"].as_str().unwrap().parse().unwrap();
        let mut original = db.management_record(id).unwrap().unwrap();
        original
            .attributes
            .insert("tax_percent".into(), "21".into());
        let owner_edit = db.save_management_record(&original).unwrap();
        edit["revision"] = json!(owner_edit.revision);
        edit["id"] = json!(Uuid::new_v4());
        assert!(save(&mut db, &edit).is_err());
        edit["id"] = json!(id);
        for invalid in [
            json!({"tax_percent":"14"}),
            json!({"estimated_area":"-1"}),
            json!({"start_date":"invalid"}),
            json!({"responsible_id":Uuid::new_v4()}),
        ] {
            edit["attributes"] = invalid;
            assert!(save(&mut db, &edit).is_err());
        }
        edit["attributes"] = json!({"building_type":"Industrial"});
        let result = save(&mut db, &edit).unwrap();
        assert_eq!(result["attributes"]["tax_percent"], "21");
        assert_eq!(result["attributes"]["building_type"], "Industrial");
    }

    #[test]
    fn planning_rejects_unrelated_assignments_and_stale_saves() {
        let mut db = LocalStore::in_memory().unwrap();
        let p = add_project(&mut db);
        let mut args = json!({
            "projectId":p,"revision":0,"asOf":"2026-11-05",
            "plan":{
                "calendar":{"start_date":"2026-11-05","nonworking_weekdays":[5,6],"holidays":[]},
                "tasks":[{"id":Uuid::new_v4(),"name":"Tarea","duration_days":1,
                    "assignments":[{"resource_id":Uuid::new_v4(),"kind":"resource","units_per_day":"1"}],
                    "budget":"0","actual_progress":"0","predecessors":[]}]
            }
        });
        assert!(
            apply(&mut db, p, "planning", "save_project_plan", args.clone())
                .unwrap_err()
                .contains("asignación")
        );
        args["plan"]["tasks"][0]["assignments"] = json!([]);
        apply(&mut db, p, "planning", "save_project_plan", args.clone()).unwrap();
        assert!(apply(&mut db, p, "planning", "save_project_plan", args).is_err());
    }
}
