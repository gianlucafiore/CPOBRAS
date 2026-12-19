//! Certificate drafts are editable only under a lease on an issued estimate.
//! Emission and payment remain local commands on the owner's computer.
use cpobras_storage::{construction_workflow::CertificateDraft, LocalStore};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::BTreeSet;
use uuid::Uuid;

const WRONG_TARGET: &str = "El certificado no corresponde al presupuesto compartido";
type Checked<T> = Result<T, Box<dyn std::error::Error>>;

pub(super) fn include_drafts(
    store: &LocalStore,
    project: Uuid,
    data: &mut Value,
) -> Result<(), String> {
    if data["project"]["id"] != json!(project)
        || [
            "budget",
            "resources",
            "planning",
            "price",
            "project_data",
            "site_book",
            "materials",
            "subcontracts",
            "certificates",
            "accounting",
        ]
        .iter()
        .any(|key| data["permissions"][*key] != true)
    {
        return Err("Se requiere lectura de toda la obra para editar certificados".into());
    }
    let differences = store
        .pending_adjustment_differences(
            project,
            data["as_of"].as_str().ok_or("Falta la fecha de consulta")?,
        )
        .map_err(|e| e.to_string())?;
    for budget in data["budgets"].as_array_mut().ok_or(WRONG_TARGET)? {
        if budget["estimate"]["issued"] != true {
            continue;
        }
        let id: Uuid =
            serde_json::from_value(budget["estimate"]["id"].clone()).map_err(|_| WRONG_TARGET)?;
        if budget["estimate"]["project_id"] != json!(project) {
            return Err(WRONG_TARGET.into());
        }
        let mut drafts = store
            .certificate_drafts(project, id)
            .map_err(|e| e.to_string())?;
        drafts.retain(|d| d.issued_id.is_none() && d.project_id == project && d.estimate_id == id);
        budget["certificate_drafts"] = json!(drafts);
        budget["available_progress"] = json!(store
            .available_progress(project, id)
            .map_err(|e| e.to_string())?);
        budget["pending_adjustment_differences"] = json!(differences
            .iter()
            .filter(|d| d.estimate_id == id)
            .collect::<Vec<_>>());
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(
    deny_unknown_fields,
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
enum Request {
    OpenNextClientCertificate {
        project_id: Uuid,
        estimate_id: Uuid,
    },
    OpenCertificateDraft {
        project_id: Uuid,
        estimate_id: Uuid,
        contract_id: Uuid,
        start: String,
        end: String,
    },
    SaveCertificateDraft {
        draft: CertificateDraft,
    },
    CalculateCertificatePreview {
        draft: CertificateDraft,
    },
    PreviewCertificateDraft {
        id: Uuid,
    },
    CertificateEditorSheet {
        id: Uuid,
    },
}

pub(super) fn apply(
    store: &mut LocalStore,
    project: Uuid,
    resource: &str,
    command: &str,
    args: Value,
) -> Result<Value, String> {
    let estimate: Uuid = resource
        .strip_prefix("certificates:")
        .and_then(|s| s.parse().ok())
        .ok_or(WRONG_TARGET)?;
    if resource != format!("certificates:{estimate}")
        || !store
            .list_project_estimates(project)
            .map_err(|e| e.to_string())?
            .iter()
            .any(|e| e.id == estimate && e.issued)
    {
        return Err(WRONG_TARGET.into());
    }
    let request = serde_json::from_value(Value::Object(
        [(command.to_owned(), args)].into_iter().collect(),
    ))
    .map_err(|_| "Acción de certificado no autorizada o datos inválidos")?;
    execute(store, project, estimate, request).map_err(|e| e.to_string())
}

fn valid_date(value: &str) -> bool {
    value.len() == 10 && chrono::NaiveDate::parse_from_str(value, "%Y-%m-%d").is_ok()
}

fn execute(
    store: &mut LocalStore,
    project: Uuid,
    estimate: Uuid,
    request: Request,
) -> Checked<Value> {
    use Request::*;
    let find = |store: &LocalStore, id: Uuid| -> Checked<CertificateDraft> {
        store
            .certificate_drafts(project, estimate)?
            .into_iter()
            .find(|d| {
                d.id == id
                    && d.issued_id.is_none()
                    && d.project_id == project
                    && d.estimate_id == estimate
            })
            .ok_or_else(|| WRONG_TARGET.into())
    };
    match request {
        OpenNextClientCertificate {
            project_id,
            estimate_id,
        } if (project_id, estimate_id) == (project, estimate) => {
            Ok(json!(store.open_next_client_certificate(project, estimate)?))
        }
        // The client period must come from the plan. Only subcontract periods
        // can be entered by the operator; LocalStore verifies the contract.
        OpenCertificateDraft {
            project_id,
            estimate_id,
            contract_id,
            start,
            end,
        } if (project_id, estimate_id) == (project, estimate)
            && valid_date(&start)
            && valid_date(&end) =>
        {
            Ok(json!(store.open_certificate_draft(
                project,
                estimate,
                Some(contract_id),
                &start,
                &end
            )?))
        }
        CertificateEditorSheet { id } => {
            find(store, id)?;
            Ok(json!(store.certificate_editor_sheet(id)?))
        }
        PreviewCertificateDraft { id } => {
            find(store, id)?;
            Ok(json!(store.preview_certificate_draft(id)?))
        }
        SaveCertificateDraft { draft } => {
            let previous = find(store, draft.id)?;
            validate(store, previous, &draft)?;
            Ok(json!(store.save_certificate_draft(&draft)?))
        }
        CalculateCertificatePreview { draft } => {
            let previous = find(store, draft.id)?;
            validate(store, previous, &draft)?;
            Ok(json!(store.calculate_certificate_preview(&draft)?))
        }
        _ => Err(WRONG_TARGET.into()),
    }
}

// Accept only fields of the progress form. In particular, the complete operation
// submitted for preview cannot redirect a payment, replace the counterparty,
// change contractual terms or attach records from a different project.
fn validate(
    store: &LocalStore,
    mut current: CertificateDraft,
    input: &CertificateDraft,
) -> Checked<()> {
    if input.revision != current.revision {
        return Err("El borrador cambió. Volvé a abrir el certificado".into());
    }
    let op = &input.operation;
    if ![&op.date, &op.period_start, &op.period_end]
        .into_iter()
        .all(|v| valid_date(v))
        || op.period_end < op.period_start
    {
        return Err("Revisá las fechas del certificado".into());
    }
    let target = &mut current.operation;
    target.date.clone_from(&op.date);
    target.notes.clone_from(&op.notes);
    target.extras.clone_from(&op.extras);
    if current.kind == "subcertificate" {
        target.period_start.clone_from(&op.period_start);
        target.period_end.clone_from(&op.period_end);
        target.work_units = op.work_units;
    } else if current.kind == "certificate" {
        let mut eligible = store
            .pending_adjustment_differences(current.project_id, &op.date)?
            .into_iter()
            .filter(|d| d.estimate_id == current.estimate_id)
            .map(|d| d.source_id)
            .collect::<BTreeSet<_>>();
        if op.reconcile_ids.iter().any(|id| !eligible.remove(id)) {
            return Err("La diferencia de ajuste no corresponde al certificado".into());
        }
        target.reconcile_ids.clone_from(&op.reconcile_ids);
    } else {
        return Err(WRONG_TARGET.into());
    }
    // Storage recomputes line amounts and approved sources, and verifies the
    // percentages and quantities against the actual contractual rows.
    let line_ids = |d: &CertificateDraft| {
        d.progress
            .iter()
            .map(|p| p.line_id)
            .collect::<BTreeSet<_>>()
    };
    if line_ids(input) != line_ids(&current) {
        return Err(WRONG_TARGET.into());
    }
    current.progress.clone_from(&input.progress);
    if serde_json::to_value(&current)? != serde_json::to_value(input)? {
        return Err(WRONG_TARGET.into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use cpobras_core::{Client, Currency, Project};
    use cpobras_storage::{
        estimates::{Estimate, EstimateItem},
        sharing::{restrict_shared_document, SharingPermissions},
    };

    #[test]
    fn certificate_access_is_scoped_to_the_issued_budget_and_editable_fields() {
        let mut db = LocalStore::in_memory().unwrap();
        let client = Client {
            id: Uuid::new_v4(),
            name: "Cliente".into(),
            cuit: None,
        };
        db.save_client(&client).unwrap();
        let project = Uuid::new_v4();
        db.save_project(&Project {
            id: project,
            name: "Obra".into(),
            client_id: client.id,
            currency: Currency::Ars,
        })
        .unwrap();
        let id = Uuid::new_v4();
        db.create_estimate(&Estimate {
            id,
            project_id: project,
            title: "Presupuesto".into(),
            currency: Currency::Ars,
            issued: false,
        })
        .unwrap();
        db.add_estimate_item(&EstimateItem {
            id: Uuid::new_v4(),
            estimate_id: id,
            position: 0,
            analysis_id: None,
            description: "Muro".into(),
            unit: "m".into(),
            quantity: 2.into(),
            unit_cost_snapshot: 100.into(),
        })
        .unwrap();
        let key = format!("certificates:{id}");
        let cmd = "save_certificate_draft";
        let mut draft = db
            .open_certificate_draft(project, id, None, "2026-10-01", "2026-10-31")
            .unwrap();
        draft.progress[0].accumulated_percent = 50.into();
        let make_args = || json!({"draft":draft});
        assert!(apply(&mut db, project, &key, cmd, make_args()).is_err());
        db.issue_estimate(id).unwrap();
        for contract in [Value::Null, json!(Uuid::new_v4())] {
            assert!(apply(
                &mut db,
                project,
                &key,
                "open_certificate_draft",
                json!({"projectId":project,"estimateId":id,"contractId":contract,
                "start":"2026-10-01","end":"2026-10-31"}),
            )
            .is_err());
        }
        let mut difference = make_args();
        difference["draft"]["operation"]["reconcile_ids"] = json!([Uuid::new_v4()]);
        assert!(apply(&mut db, project, &key, cmd, difference).is_err());
        let mut other = make_args();
        other["draft"]["operation"]["partner_id"] = json!(Uuid::new_v4());
        assert!(apply(&mut db, project, &key, cmd, other).is_err());
        let mut other_line = make_args();
        other_line["draft"]["progress"][0]["line_id"] = json!(Uuid::new_v4());
        assert!(apply(&mut db, project, &key, cmd, other_line).is_err());
        assert!(apply(
            &mut db,
            Uuid::new_v4(),
            &key,
            "certificate_editor_sheet",
            json!({"id":draft.id})
        )
        .is_err());
        assert!(apply(
            &mut db,
            project,
            &key,
            "preview_certificate_draft",
            json!({"id":Uuid::new_v4()})
        )
        .is_err());
        let preview = apply(
            &mut db,
            project,
            &key,
            "calculate_certificate_preview",
            make_args(),
        )
        .unwrap();
        assert_eq!(preview["preliminary"], true);
        assert_eq!(db.certificate_drafts(project, id).unwrap()[0].revision, 0);
        let saved = apply(&mut db, project, &key, cmd, make_args()).unwrap();
        assert_eq!(saved["revision"], 1);
        assert!(apply(&mut db, project, &key, cmd, make_args()).is_err());
        assert!(apply(
            &mut db,
            project,
            &key,
            "issue_certificate_draft",
            json!({"id":draft.id,"revision":1,"date":"2026-10-31"})
        )
        .is_err());
        assert!(db.operation_documents(Some(project)).unwrap().is_empty());
        let raw = db.shared_project_document(project, "2026-10-31").unwrap();
        let mut projection = restrict_shared_document(raw, &SharingPermissions::default());
        assert!(projection["budgets"][0]["certificate_drafts"].is_null());
        let mut limited = projection.clone();
        limited["permissions"]["materials"] = json!(false);
        assert!(include_drafts(&db, project, &mut limited).is_err());
        include_drafts(&db, project, &mut projection).unwrap();
        assert_eq!(projection["budgets"][0]["certificate_drafts"][0], saved);
        db.issue_certificate_draft(draft.id, 1, "2026-10-31")
            .unwrap();
        assert!(apply(
            &mut db,
            project,
            &key,
            "preview_certificate_draft",
            json!({"id":draft.id})
        )
        .is_err());
    }
}
