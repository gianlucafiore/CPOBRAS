//! New immutable documents only. The owner validates access to the entire
//! projection for these editors and serializes each post under an area lease.
use cpobras_storage::{operations::Operation, LocalStore};
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashSet;
use uuid::Uuid;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Post {
    operation: Operation,
}

const INVALID: &str = "El documento no corresponde al apartado de edición.";
const OUTSIDE: &str = "El documento contiene referencias ajenas a la obra compartida.";

fn allowed(area: &str, kind: &str) -> bool {
    matches!(
        (area, kind),
        (
            "materials",
            "request"
                | "purchase_order"
                | "service_order"
                | "stock_opening"
                | "receipt"
                | "service_receipt"
                | "consumption"
                | "return"
                | "transfer"
        ) | ("subcontracts", "subcontract")
            | (
                "accounting",
                "payable"
                    | "receivable"
                    | "retention_payable"
                    | "retention_receivable"
                    | "forecast"
            )
    )
}

fn rows(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

fn id(row: &Value) -> Option<Uuid> {
    row["id"].as_str()?.parse().ok()
}

// Local operations may refer to other sites' warehouses or the full company
// catalog. A peer can name only records already exposed to this project.
fn check_references(data: &Value, op: &Operation) -> Result<(), String> {
    let project = op.project_id.to_string();
    let project_row = |row: &&Value| row["project_id"] == project;
    let partners = rows(&data["records"])
        .chain(rows(&data["parties"]))
        .filter(|row| row["project_id"].is_null() || project_row(row))
        .filter_map(id)
        .collect::<HashSet<_>>();
    let warehouses = rows(&data["warehouses"])
        .filter(project_row)
        .filter_map(id)
        .collect::<HashSet<_>>();
    if op
        .partner_id
        .is_some_and(|partner| !partners.contains(&partner))
        || [op.warehouse_id, op.destination_id]
            .into_iter()
            .flatten()
            .any(|wh| !warehouses.contains(&wh))
    {
        return Err(OUTSIDE.into());
    }
    if let Some(reference) = op.reference_id {
        let origin = rows(&data["operations"])
            .filter(project_row)
            .find(|r| id(r) == Some(reference))
            .ok_or(OUTSIDE)?;
        // Standard owner validation also checks compatible kind, supplier,
        // currency and dates. Service acceptances cannot post to a subcontract
        // through a materials-only grant.
        if op.kind == "service_receipt" && origin["kind"] != "service_order" {
            return Err(INVALID.into());
        }
    }

    let mut lines = HashSet::new();
    let mut visible = false;
    for budget in rows(&data["budgets"]) {
        let estimate = &budget["estimate"];
        if estimate["project_id"] == project
            && op.estimate_id.is_none_or(|e| id(estimate) == Some(e))
        {
            visible = true;
            lines.extend(rows(&budget["document"]["lines"]).filter_map(id));
        }
    }
    let resources = rows(&data["resources"])
        .filter_map(id)
        .collect::<HashSet<_>>();
    if (op.estimate_id.is_some() && !visible)
        || op.lines.iter().any(|l| {
            l.resource_id.is_some_and(|v| !resources.contains(&v))
                || l.line_id.is_some_and(|v| !lines.contains(&v))
                || l.center_id.is_some_and(|v| !partners.contains(&v))
        })
    {
        return Err(OUTSIDE.into());
    }
    Ok(())
}

pub(super) fn apply(
    store: &mut LocalStore,
    project: Uuid,
    resource: &str,
    command: &str,
    args: Value,
) -> Result<Value, String> {
    // Require an explicit request identity. Retrying the same operation after
    // a lost answer will hit the immutable document's unique ID.
    if command != "post_operation" || !args["operation"]["id"].is_string() {
        return Err(INVALID.into());
    }
    let Post { operation: op } = serde_json::from_value(args).map_err(|_| INVALID)?;
    if op.project_id != project
        || op.id.get_version_num() != 4
        || !allowed(resource, &op.kind)
        || !op.photos.is_empty()
        || op.quotation_request.is_some()
        || op.price_cost.is_some()
        || op.index_snapshot.is_some()
        || !op.progress_sources.is_empty()
        || !op.extras.is_empty()
        || !op.reconcile_ids.is_empty()
        || !op.reconciliations.is_empty()
        || !op.calculated.is_empty()
        || op.advance_percent.is_some()
        || (op.kind == "subcontract") != op.contract_terms.is_some()
        || (resource == "accounting" && !op.lines.is_empty())
        || (op.kind != "transfer" && op.destination_id.is_some())
        || (op.warehouse_id.is_some()
            && !matches!(
                op.kind.as_str(),
                "stock_opening" | "receipt" | "consumption" | "return" | "transfer"
            ))
        || (op.reference_id.is_some()
            && matches!(
                op.kind.as_str(),
                "request" | "stock_opening" | "consumption" | "transfer" | "forecast"
            ))
    {
        return Err(INVALID.into());
    }
    let data = store
        .shared_project_document(project, &super::live::date()?)
        .map_err(|_| OUTSIDE)?;
    check_references(&data, &op)?;
    // Keep all stock, credit, outstanding balance and duplicate checks in
    // the same savepoint as the document and its generated entries.
    let saved = store.post_operation(&op).map_err(|e| e.to_string())?;
    serde_json::to_value(saved).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use cpobras_core::{Client, Currency, Project, ResourceKind};
    use cpobras_storage::{
        management::ManagementRecord, operations::Warehouse, resource_catalog::Resource,
    };
    use serde_json::json;

    fn project(store: &mut LocalStore) -> Uuid {
        let client = Uuid::new_v4();
        store
            .save_client(&Client {
                id: client,
                name: "Comitente".into(),
                cuit: None,
            })
            .unwrap();
        let id = Uuid::new_v4();
        store
            .save_project(&Project {
                id,
                client_id: client,
                name: "Obra".into(),
                currency: Currency::Ars,
            })
            .unwrap();
        id
    }

    fn document(project: Uuid, kind: &str) -> Value {
        json!({
            "id":Uuid::new_v4(),"project_id":project,"kind":kind,"date":"2026-02-10",
            "due_date":"2026-02-28","number":"DOC-1", "amount":"120"
        })
    }
    fn post(
        db: &mut LocalStore,
        project: Uuid,
        area: &str,
        operation: &Value,
    ) -> Result<Value, String> {
        apply(
            db,
            project,
            area,
            "post_operation",
            json!({"operation":operation}),
        )
    }

    #[test]
    fn immutable_documents_check_permissions_and_reject_duplicate_writes() {
        let mut db = LocalStore::in_memory().unwrap();
        let p = project(&mut db);
        let other = project(&mut db);
        let mut forecast = document(p, "forecast");
        assert!(post(&mut db, other, "accounting", &forecast).is_err());
        assert!(post(&mut db, p, "materials", &forecast).is_err());
        forecast["photos"] = json!(["data:image/png;base64,AAAA"]);
        assert!(post(&mut db, p, "accounting", &forecast).is_err());
        forecast["photos"] = json!([]);
        assert!(post(&mut db, p, "accounting", &document(p, "direct_payment")).is_err());
        assert!(apply(
            &mut db,
            p,
            "accounting",
            "post_operation",
            json!({"operation":forecast,"proof":{}})
        )
        .is_err());
        assert!(apply(
            &mut db,
            p,
            "accounting",
            "register_fund_movement",
            json!({"operation":forecast})
        )
        .is_err());
        let saved = post(&mut db, p, "accounting", &forecast).unwrap();
        assert_eq!(saved["id"], forecast["id"]);
        assert!(post(&mut db, p, "accounting", &forecast).is_err());
        let mut order = document(p, "purchase_order");
        order["lines"] = json!([{"description":"Material", "quantity":"2","unit_price":"3"}]);
        let partner = Uuid::new_v4();
        db.save_management_record(&ManagementRecord {
            id: partner,
            project_id: Some(p),
            name: "Proveedor".into(),
            kind: "subcontractor".into(),
            client_id: None,
            company_id: None,
            parent_id: None,
            code: String::new(),
            revision: 0,
            attributes: Default::default(),
        })
        .unwrap();
        order["partner_id"] = json!(partner);
        assert!(post(&mut db, p, "subcontracts", &order).is_err());
        assert_eq!(
            post(&mut db, p, "materials", &order).unwrap()["amount"],
            "6"
        );
        order["kind"] = json!("subcontract");
        order["id"] = json!(Uuid::new_v4());
        order["contract_terms"] = json!({});
        assert!(post(&mut db, p, "materials", &order).is_err());
        post(&mut db, p, "subcontracts", &order).unwrap();
        assert_eq!(db.operation_documents(Some(p)).unwrap().len(), 3);
        assert!(db.operation_documents(Some(other)).unwrap().is_empty());
    }

    #[test]
    fn no_cross_project_transfers_or_private_catalog_references() {
        let mut db = LocalStore::in_memory().unwrap();
        let p = project(&mut db);
        let other = project(&mut db);
        let mut warehouse = |project_id, name: &str| {
            let id = Uuid::new_v4();
            db.create_operation_warehouse(&Warehouse {
                id,
                project_id,
                name: name.into(),
                location: String::new(),
            })
            .unwrap();
            id
        };
        let from = warehouse(p, "Origen");
        let to = warehouse(p, "Destino");
        let external = warehouse(other, "Otra obra");
        let resource = Uuid::new_v4();
        db.save_resource(&Resource {
            id: resource,
            code: "A".into(),
            description: "Arena".into(),
            kind: ResourceKind::Material,
            unit: "m3".into(),
            active: true,
        })
        .unwrap();
        let mut stock = document(p, "stock_opening");
        stock["warehouse_id"] = json!(from);
        stock["lines"] =
            json!([{"resource_id":resource,"description":"Arena","quantity":"5","unit_price":"1"}]);
        // Merely existing in the owner's catalog is insufficient.
        assert_eq!(post(&mut db, p, "materials", &stock).unwrap_err(), OUTSIDE);
        db.post_operation(&serde_json::from_value(stock.clone()).unwrap())
            .unwrap();
        stock["id"] = json!(Uuid::new_v4());
        stock["kind"] = json!("transfer");
        stock["destination_id"] = json!(external);
        assert_eq!(post(&mut db, p, "materials", &stock).unwrap_err(), OUTSIDE);
        stock["destination_id"] = json!(to);
        stock["lines"][0]["quantity"] = json!("6");
        assert!(post(&mut db, p, "materials", &stock).is_err());
        assert_eq!(db.operation_documents(Some(p)).unwrap().len(), 1);
        stock["lines"][0]["quantity"] = json!("3");
        post(&mut db, p, "materials", &stock).unwrap();
        let balances = db.operation_stock("2026-02-28").unwrap();
        assert_eq!(balances.len(), 2);
        assert!(balances
            .iter()
            .any(|b| b.warehouse_id == to && b.quantity == 3.into()));
        assert!(balances
            .iter()
            .any(|b| b.warehouse_id == from && b.quantity == 2.into()));
    }
}
