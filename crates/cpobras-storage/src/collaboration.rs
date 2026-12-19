//! Connection-local guards for owner commands, including bulk operations.
//! The coordinator mirrors reservations under the same mutex used for writes.
//! TEMP objects stay out of exports, backups and the persistent schema.
use crate::{LocalStore, Result, StorageError};
use rusqlite::{params, Connection};
use uuid::Uuid;

const BLOCKED: &str =
    "Hay una edición en curso en esta obra. Esperá a que termine antes de guardar.";

impl LocalStore {
    /// A cheap invalidation hint for a single connection. Lease renewals and
    /// rolled-back writes may advance this counter too.
    pub fn collaboration_revision(&self) -> u64 {
        self.conn.total_changes()
    }

    /// Replace all guards atomically. Each tuple identifies the project,
    /// the reserved resource and its expiry on the owner's Unix clock.
    pub fn set_edit_locks(&self, locks: &[(Uuid, String, u64)]) -> Result<()> {
        let installed = self.edit_guards_installed()?;
        if (installed && self.same_edit_locks(locks)?) || (!installed && locks.is_empty()) {
            return Ok(());
        }

        let tx = self.conn.unchecked_transaction()?;
        if !installed {
            install_guards(&tx)?;
        }
        tx.execute("DELETE FROM temp.cpobras_edit_locks", [])?;
        for (project, resource, expiry) in locks {
            let parts: Vec<_> = resource.split(':').collect();
            let (kind, estimate, line) = match parts.as_slice() {
                ["line", estimate, line] => (
                    "line",
                    Some(Uuid::parse_str(estimate)?.to_string()),
                    Some(Uuid::parse_str(line)?.to_string()),
                ),
                ["budget" | "price" | "certificates", estimate] => {
                    (parts[0], Some(Uuid::parse_str(estimate)?.to_string()), None)
                }
                ["project_data" | "site_book" | "planning" | "materials" | "subcontracts"
                | "accounting"] => (parts[0], None, None),
                _ => {
                    return Err(StorageError::InvalidValue(
                        "Reserva de edición inválida".into(),
                    ))
                }
            };
            tx.execute(
                "INSERT INTO temp.cpobras_edit_locks(project_id,resource,expires,kind,estimate_id,line_id)
                 VALUES (?1,?2,?3,?4,?5,?6)",
                params![project.to_string(), resource, expiry, kind, estimate, line],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    fn same_edit_locks(&self, locks: &[(Uuid, String, u64)]) -> Result<bool> {
        let mut statement = self.conn.prepare(
            "SELECT project_id, resource, expires FROM temp.cpobras_edit_locks ORDER BY rowid",
        )?;
        let mut rows = statement.query([])?;
        for (project, resource, expiry) in locks {
            let Some(row) = rows.next()? else {
                return Ok(false);
            };
            if row.get::<_, String>(0)? != project.to_string()
                || row.get::<_, String>(1)? != *resource
                || row.get::<_, u64>(2)? != *expiry
            {
                return Ok(false);
            }
        }
        Ok(rows.next()?.is_none())
    }

    fn edit_guards_installed(&self) -> Result<bool> {
        Ok(self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_temp_schema WHERE type='table' AND name='cpobras_edit_locks')",
            [],
            |r| r.get(0),
        )?)
    }

    pub(crate) fn ensure_no_edit_locks(&self) -> Result<()> {
        if self.edit_guards_installed()?
            && self.conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM temp.cpobras_edit_locks WHERE expires>unixepoch())",
                [],
                |r| r.get::<_, bool>(0),
            )?
        {
            return Err(StorageError::InvalidValue(BLOCKED.into()));
        }
        Ok(())
    }
}

fn install_guards(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "CREATE TEMP TABLE cpobras_edit_locks(
            project_id TEXT NOT NULL, resource TEXT NOT NULL, expires INTEGER NOT NULL,
            kind TEXT NOT NULL, estimate_id TEXT, line_id TEXT
        )",
    )?;

    // Estimate and line UUIDs are global primary keys. A write reaching a
    // protected line through a formula, takeoff or ACU has the same guard.
    const LINE_REF: &str = "l.line_id=@.line_id OR (l.kind='budget' AND
        l.estimate_id=(SELECT estimate_id FROM main.estimate_lines WHERE id=@.line_id))";
    const BUDGET: &str = "l.kind='budget' AND l.estimate_id=@.estimate_id";
    const PRICE: &str = "l.kind IN ('price','budget') AND l.estimate_id=@.estimate_id";
    const PROJECT: &str = "l.kind='project_data' AND l.project_id=@.project_id";
    const PLAN: &str = "l.kind='planning' AND l.project_id=@.project_id";
    for (table, predicate) in [
        ("estimates", "l.estimate_id=@.id"),
        (
            "estimate_lines",
            "l.line_id=@.id OR (l.kind='budget' AND l.estimate_id=@.estimate_id)",
        ),
        ("takeoff_rows", LINE_REF),
        ("line_formulas", LINE_REF),
        ("measured_lines", LINE_REF),
        ("line_analysis_sources", LINE_REF),
        ("estimate_line_sections", LINE_REF),
        ("budget_sections", BUDGET),
        ("estimate_resource_prices", BUDGET),
        ("estimate_pricing", PRICE),
        ("estimate_price_definitions", PRICE),
        ("estimate_adjustment_agreements", PRICE),
        ("certificate_drafts", "l.kind='certificates' AND l.estimate_id=@.estimate_id"),
        ("operation_documents", "l.project_id=@.project_id AND (
            (l.kind='certificates' AND l.estimate_id=@.estimate_id AND @.kind IN ('certificate','subcertificate'))
            OR (l.kind='materials' AND @.kind IN ('request','rfq','quote','purchase_order','service_order',
                'stock_opening','receipt','service_receipt','consumption','return','transfer'))
            OR (l.kind='subcontracts' AND @.kind='subcontract')
            OR (l.kind='accounting' AND @.kind IN ('payable','receivable','retention_payable','retention_receivable',
                'payment','collection','advance_paid','advance_received','direct_payment','fund_contribution',
                'fund_reimbursement','forecast'))
        ) OR (l.kind='materials' AND @.kind='transfer' AND l.project_id=(
            SELECT project_id FROM main.operation_warehouses WHERE id=@.destination_id
        ))"),
        ("projects", "l.kind='project_data' AND l.project_id=@.id"),
        ("project_organizations", PROJECT),
        ("project_suppliers", PROJECT),
        (
            "management_records",
            "@.kind='project_profile' AND l.kind='project_data' AND l.project_id=@.project_id",
        ),
        (
            "site_book_entries",
            "l.kind='site_book' AND l.project_id=@.project_id",
        ),
        ("project_plans", PLAN),
        ("plan_baselines", PLAN),
        ("plan_task_references", PLAN),
        ("plan_assignment_references", PLAN),
        (
            "entity_archives",
            "(@.kind='project' AND l.project_id=@.entity_id) OR
            (@.kind='estimate' AND l.estimate_id=@.entity_id)",
        ),
    ] {
        // Only fixed SQL fragments are interpolated. An UPDATE must protect
        // both ends, e.g. a measurement moved between two lines.
        let old = predicate.replace('@', "OLD");
        let new = predicate.replace('@', "NEW");
        let both = format!("({old}) OR ({new})");
        for (op, condition) in [("INSERT", new), ("DELETE", old), ("UPDATE", both)] {
            conn.execute_batch(&format!(
                "CREATE TEMP TRIGGER cpobras_guard_{table}_{op} BEFORE {op} ON main.{table}
                 WHEN EXISTS(SELECT 1 FROM temp.cpobras_edit_locks l
                             WHERE l.expires>unixepoch() AND ({condition}))
                 BEGIN SELECT RAISE(ABORT,'{BLOCKED}'); END;"
            ))?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{budget_tools::LineEdit, takeoffs::TakeoffRow, workflow_tests::fixture};
    use cpobras_core::PricingRates;
    use rust_decimal::Decimal;

    const FUTURE: u64 = i64::MAX as u64;

    fn assert_blocked<T>(result: Result<T>) {
        let error = result.err().expect("escritura no bloqueada");
        assert!(error.to_string().contains(BLOCKED), "{error}");
    }

    #[test]
    fn collaboration_owner_cannot_write_around_line_lease() {
        let (mut db, project, estimate, line) = fixture();
        let other = db.duplicate_budget_line(estimate.id, line.id).unwrap();
        let locks = [(
            project.id,
            format!("line:{}:{}", estimate.id, line.id),
            FUTURE,
        )];
        db.set_edit_locks(&locks).unwrap();
        let revision = db.collaboration_revision();
        db.set_edit_locks(&locks).unwrap();
        assert_eq!(revision, db.collaboration_revision());
        assert!(db
            .set_edit_locks(&[(project.id, "line:bad:id".into(), FUTURE)])
            .is_err());

        assert_blocked(db.update_estimate_item(&line));
        assert_blocked(db.delete_estimate_item(estimate.id, line.id));
        assert_blocked(db.issue_estimate(estimate.id));
        assert_blocked(db.set_entity_archived("estimate", estimate.id, true));
        assert_blocked(db.set_entity_archived("project", project.id, true));
        assert_blocked(db.save_applied_takeoff_row(&TakeoffRow {
            id: Uuid::new_v4(),
            estimate_id: estimate.id,
            line_id: line.id,
            note: String::new(),
            factor: Decimal::ONE,
            length: Decimal::ONE,
            width: Decimal::ONE,
            height: Decimal::ONE,
            sign: 1,
            position: 0,
        }));
        assert_blocked(db.set_line_formula(estimate.id, line.id, "2+3", &Default::default()));
        assert!(db
            .list_takeoff_rows(estimate.id, line.id)
            .unwrap()
            .is_empty());

        let edit = |id| LineEdit {
            id,
            description: "Cambio".into(),
            unit: "m".into(),
            quantity: Decimal::ONE,
            unit_cost: Decimal::ONE,
        };
        let before = db.estimate_items(estimate.id).unwrap();
        assert_blocked(db.edit_budget_lines(estimate.id, &[edit(other), edit(line.id)], &[]));
        assert_eq!(before, db.estimate_items(estimate.id).unwrap());
        db.edit_budget_lines(estimate.id, &[edit(other)], &[])
            .unwrap();
        db.set_edit_locks(&[]).unwrap();
        db.update_estimate_item(&line).unwrap();
    }

    #[test]
    fn collaboration_shared_price_cannot_change_a_reserved_line_indirectly() {
        let (mut db, project, estimate, line, _, resource_id, _) =
            crate::workflow_tests::stock_fixture();
        let input = |price| crate::line_workflows::LineResourceInput {
            resource_id,
            price_pending: false,
            daily_output: None,
            included: None,
            quantity: Decimal::ONE,
            unit_price: Decimal::from(price),
        };
        db.save_line_resources(estimate.id, line.id, &[input(10)])
            .unwrap();
        let other = db.duplicate_budget_line(estimate.id, line.id).unwrap();
        let before = db.estimate_items(estimate.id).unwrap();
        db.set_edit_locks(&[(
            project.id,
            format!("line:{}:{}", estimate.id, line.id),
            FUTURE,
        )])
        .unwrap();
        assert_blocked(db.save_line_resources(estimate.id, other, &[input(20)]));
        assert_eq!(db.estimate_items(estimate.id).unwrap(), before);
        assert_eq!(
            db.estimate_resource_prices(estimate.id).unwrap()[&resource_id],
            Decimal::TEN
        );
        db.set_edit_locks(&[]).unwrap();
        db.save_line_resources(estimate.id, other, &[input(20)])
            .unwrap();
        assert_eq!(
            db.estimate_items(estimate.id).unwrap()[0].unit_cost_snapshot,
            Decimal::from(20)
        );
    }

    #[test]
    fn collaboration_budget_and_project_guards_are_scoped_and_expire() {
        let (mut db, project, estimate, line) = fixture();
        let copy = db.duplicate_estimate(estimate.id, "Copia").unwrap();
        db.set_edit_locks(&[(project.id, format!("price:{}", estimate.id), FUTURE)])
            .unwrap();
        db.update_estimate_item(&line).unwrap();
        assert_blocked(db.save_estimate_pricing(estimate.id, PricingRates::default()));

        db.set_edit_locks(&[
            (project.id, format!("budget:{}", estimate.id), FUTURE),
            (project.id, "planning".into(), FUTURE),
            (project.id, "project_data".into(), FUTURE),
            (project.id, "site_book".into(), FUTURE),
        ])
        .unwrap();
        assert_blocked(db.update_estimate_item(&line));
        assert_blocked(db.save_estimate_pricing(estimate.id, PricingRates::default()));
        db.save_estimate_pricing(copy.id, PricingRates::default())
            .unwrap();
        assert_blocked(db.save_project(&project));
        assert_blocked(db.save_site_entry(project.id, None, 0, "Hoy"));
        assert_blocked(
            db.conn
                .execute(
                    "INSERT INTO project_plans(project_id,revision,plan_json) VALUES (?1,1,'{}')",
                    [project.id.to_string()],
                )
                .map_err(Into::into),
        );

        db.set_edit_locks(&[(project.id, format!("budget:{}", estimate.id), 1)])
            .unwrap();
        db.issue_estimate(estimate.id).unwrap();
        db.save_site_entry(project.id, None, 0, "Hoy").unwrap();
    }

    #[test]
    fn collaboration_documents_respect_area_and_estimate_leases() {
        let (mut db, project, estimate, _) = fixture();
        let copy = db.duplicate_estimate(estimate.id, "Otra").unwrap();
        db.issue_estimate(estimate.id).unwrap();
        db.set_edit_locks(&[
            (project.id, "materials".into(), FUTURE),
            (project.id, "subcontracts".into(), FUTURE),
            (project.id, "accounting".into(), FUTURE),
            (project.id, format!("certificates:{}", estimate.id), FUTURE),
        ])
        .unwrap();
        for kind in [
            "request",
            "purchase_order",
            "subcontract",
            "payable",
            "forecast",
            "certificate",
            "subcertificate",
        ] {
            assert_blocked(db.conn.execute(
                "INSERT INTO operation_documents(id,project_id,kind,date,payload,estimate_id)
                 VALUES (?1,?2,?3,'2026-12-01','{}',?4)",
                params![Uuid::new_v4().to_string(), project.id.to_string(), kind, estimate.id.to_string()],
            ).map_err(Into::into));
        }
        assert_blocked(db.conn.execute(
            "INSERT INTO certificate_drafts(id,project_id,estimate_id,scope,kind,revision,payload_json)
             VALUES (?1,?2,?3,'owner','certificate',1,'{}')",
            params![Uuid::new_v4().to_string(), project.id.to_string(), estimate.id.to_string()],
        ).map_err(Into::into));
        assert_blocked(db.reopen_estimate(estimate.id));
        db.issue_estimate(copy.id).unwrap();
        db.save_site_entry(project.id, None, 0, "Obra").unwrap();
        db.set_edit_locks(&[]).unwrap();
        db.reopen_estimate(estimate.id).unwrap();
    }

    #[test]
    fn collaboration_locks_do_not_travel_in_backups() {
        let (mut db, project, estimate, line) = fixture();
        let path = std::env::temp_dir().join(format!("cpobras-{}.sqlite", Uuid::new_v4()));
        db.set_edit_locks(&[(project.id, format!("budget:{}", estimate.id), FUTURE)])
            .unwrap();
        db.backup_to(&path).unwrap();
        assert_blocked(db.restore_from(&path));
        let mut copy = LocalStore::open_existing(&path).unwrap();
        assert!(!copy.edit_guards_installed().unwrap());
        copy.update_estimate_item(&line).unwrap();
        drop(copy);
        db.set_edit_locks(&[]).unwrap();
        db.restore_from(&path).unwrap();
        std::fs::remove_file(path).unwrap();
    }
}
