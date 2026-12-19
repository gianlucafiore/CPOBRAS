//! The owner serializes lease transitions and writes. Lock order is always
//! grants -> coordinator -> store. No network IO or open transaction during editing.
use super::*;
use cpobras_storage::LocalStore;
use std::time::Instant;

const TTL: Duration = Duration::from_secs(30);
const PRESENCE: Duration = Duration::from_secs(8);
const STALE: &str = "El registro cambió. Actualizá la vista antes de editar.";
const LOST: &str = "La reserva venció. Conservá tu borrador y volvé a abrir el editor.";
const READ_ONLY: &str = "No tenés permiso de edición en este apartado.";
const AREAS: [&str; 10] = [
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
];

fn readable(p: &SharingPermissions, area: &str) -> bool {
    match area {
        "budget" => p.budget,
        "resources" => p.resources,
        "planning" => p.planning,
        "price" => p.price,
        "project_data" => p.project_data,
        "site_book" => p.site_book.unwrap_or(p.operations),
        "materials" => p.materials.unwrap_or(p.operations),
        "subcontracts" => p.subcontracts.unwrap_or(p.operations),
        "certificates" => p.certificates.unwrap_or(p.operations && p.accounting),
        "accounting" => p.accounting,
        _ => false,
    }
}
pub(super) fn validate_editors(p: &SharingPermissions, editors: &[String]) -> Result<()> {
    if editors.len() > AREAS.len()
        || editors.iter().enumerate().any(|(i, k)| {
            !readable(p, k)
                || editors[..i].contains(k)
                || match k.as_str() {
                    "resources" => !editors.iter().any(|v| v == "budget"),
                    "planning" => !p.accounting || !p.budget || !p.resources,
                    "materials" | "subcontracts" | "certificates" | "accounting" => {
                        AREAS.iter().any(|k| !readable(p, k))
                    }
                    _ => false,
                }
        })
    {
        return Err("Revisá los permisos de lectura necesarios para editar cada apartado.".into());
    }
    Ok(())
}

pub(super) fn date() -> Result<String> {
    chrono::DateTime::from_timestamp(now() as i64, 0)
        .map(|d| d.format("%Y-%m-%d").to_string())
        .ok_or_else(|| "Fecha inválida".into())
}
pub(super) fn snapshot(store: &LocalStore, grant: &Grant) -> Result<(String, Value)> {
    let data = store
        .shared_project_document(grant.project_id, &date()?)
        .map_err(|e| e.to_string())?;
    let mut data = restrict_shared_document(data, &grant.permissions);
    if grant.editors.iter().any(|v| v == "site_book") {
        sections::include_site_drafts(store, grant.project_id, &mut data)?;
    }
    if grant.editors.iter().any(|v| v == "certificates") {
        certificates::include_drafts(store, grant.project_id, &mut data)?;
    }
    data["editors"] = json!(grant.editors);
    let bytes = serde_json::to_vec(&data).map_err(|e| e.to_string())?;
    if bytes.len() > MAX_SNAPSHOT - 1024 {
        return Err("La obra supera el tamaño admitido para compartir (32 MB)".into());
    }
    Ok((hash(&bytes), data))
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(super) enum Action {
    Status,
    Acquire,
    Renew,
    Release,
    Apply,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct LiveRequest {
    pub(super) action: Action,
    resource: Option<String>,
    lease: Option<Uuid>,
    revision: Option<String>,
    generation: Option<u64>,
    command: Option<String>,
    #[serde(default)]
    args: Value,
}

// Kept on one authenticated connection. A change of permissions invalidates
// the projection even if not a single SQLite row has changed.
pub(super) struct Projection {
    pub revision: String,
    pub data: Value,
    stamp: u64,
    id: Uuid,
    permissions: SharingPermissions,
    editors: Vec<String>,
}
impl Projection {
    fn current(&self, stamp: u64, g: &Grant) -> bool {
        self.id == g.id
            && self.permissions == g.permissions
            && self.editors == g.editors
            && self.stamp == stamp
            && date().is_ok_and(|d| self.data["as_of"] == d)
    }
    fn load(store: &LocalStore, stamp: u64, g: &Grant) -> Result<Self> {
        let (revision, data) = snapshot(store, g)?;
        Ok(Self {
            revision,
            data,
            stamp,
            id: g.id,
            permissions: g.permissions.clone(),
            editors: g.editors.clone(),
        })
    }
}
#[derive(Clone)]
struct Lease {
    token: Uuid,
    grant: Option<Uuid>,
    project: Uuid,
    resource: String,
    label: String,
    deadline: Instant,
    expires: u64,
}
impl Lease {
    fn renew(&mut self) {
        self.deadline = Instant::now() + TTL;
        self.expires = now() + TTL.as_secs() + 1;
    }
    fn live(&self) -> bool {
        self.deadline > Instant::now() && self.expires > now()
    }
}

fn area(resource: &str) -> &str {
    match resource.split(':').next().unwrap_or("") {
        "line" => "budget",
        k => k,
    }
}
fn overlaps(a: &str, b: &str) -> bool {
    a == b
        || ((a.starts_with("budget:") || b.starts_with("budget:"))
            && a.split(':').nth(1) == b.split(':').nth(1))
}

// Resources are never interpreted as SQL. Canonical IDs prevent aliases for
// the same record. Reject grants targeting a different project at acquire time.
fn validate_resource(store: &LocalStore, project: Uuid, name: &str) -> Result<()> {
    let bad = "El registro no pertenece a esta obra o ya no admite cambios.";
    let id = |s: &str| {
        Uuid::parse_str(s)
            .ok()
            .filter(|i| i.to_string() == s)
            .ok_or(bad)
    };
    let parts = name.split(':').collect::<Vec<_>>();
    match parts.as_slice() {
        ["planning" | "site_book" | "project_data" | "materials" | "subcontracts" | "accounting"] =>
            {}
        ["line", e, _] | ["budget" | "price" | "certificates", e] => {
            let estimate = id(e)?;
            if !store
                .get_estimate(estimate)
                .map_err(|e| e.to_string())?
                .is_some_and(|e| {
                    e.project_id == project && e.issued == (parts[0] == "certificates")
                })
            {
                return Err(bad.into());
            }
            if let Some(line) = parts.get(2) {
                let line = id(line)?;
                if !store
                    .estimate_items(estimate)
                    .map_err(|e| e.to_string())?
                    .iter()
                    .any(|v| v.id == line)
                {
                    return Err(bad.into());
                }
            }
        }
        _ => return Err(bad.into()),
    }
    Ok(())
}

#[derive(Default)]
pub(super) struct Coordinator {
    leases: Vec<Lease>,
    presence: HashMap<Uuid, Instant>,
    changes: HashMap<Uuid, u64>,
    guard_changes: u64,
    // Bounded, owner-only session history. Never store arguments, credentials
    // or the contents of the edits in the activity list.
    pub(super) activity: std::collections::VecDeque<Value>,
}

impl Coordinator {
    pub(super) fn reset(&mut self, db: &Db, grant: Option<Uuid>) -> Result<()> {
        if let Some(id) = grant {
            self.leases.retain(|l| l.grant != Some(id));
            self.presence.remove(&id);
        } else {
            self.leases.clear();
            self.presence.clear();
        }
        self.mirror(&*lock(db)?, None)
    }

    // Local commands see the remote reservations. While a peer writes, also
    // protect the owner's open editors and exclude only the verified token.
    fn mirror(&mut self, store: &LocalStore, applying: Option<Uuid>) -> Result<()> {
        let locks = self
            .leases
            .iter()
            .filter(|l| applying.map_or(l.grant.is_some(), |token| token != l.token))
            .map(|l| (l.project, l.resource.clone(), l.expires))
            .collect::<Vec<_>>();
        let before = store.collaboration_revision();
        let result = store.set_edit_locks(&locks).map_err(|e| e.to_string());
        // SQLite total_changes also counts TEMP writes. A heartbeat or
        // release should never require re-exporting every connected project.
        self.guard_changes = self
            .guard_changes
            .wrapping_add(store.collaboration_revision().wrapping_sub(before));
        result
    }
    fn stamp(&self, store: &LocalStore) -> u64 {
        store
            .collaboration_revision()
            .wrapping_sub(self.guard_changes)
    }

    fn execute(
        &mut self,
        store: &mut LocalStore,
        session: &Session<'_>,
        req: LiveRequest,
        revision: Option<&str>,
    ) -> Result<Value> {
        let Session {
            saved,
            grant,
            project,
        } = *session;
        let principal = grant.map(|g| g.id);
        let label = grant.map_or("Propietario", |g| g.label.as_str());
        let allows = |key: &str| grant.is_none_or(|g| g.editors.iter().any(|s| s == key));
        let mut reply = json!({"active":true});
        self.presence.retain(|_, t| t.elapsed() < PRESENCE);
        if let Some(id) = principal {
            self.presence.insert(id, Instant::now());
        }
        let count = self.leases.len();
        self.leases.retain(Lease::live);
        if count != self.leases.len() {
            self.mirror(store, None)?;
        }
        if req.action != Action::Status {
            let resource = req.resource.ok_or("Falta el registro de la reserva")?;
            if resource.len() > 100 || !allows(area(&resource)) {
                return Err(READ_ONLY.into());
            }
            match req.action {
                Action::Acquire => {
                    validate_resource(store, project, &resource)?;
                    if let Some(held) = self
                        .leases
                        .iter()
                        .find(|l| l.project == project && overlaps(&l.resource, &resource))
                    {
                        return Err(format!("{} está editando este registro.", held.label));
                    }
                    if self.leases.iter().filter(|l| l.grant == principal).count() >= 12 {
                        return Err("Cerrá algún editor antes de continuar.".into());
                    }
                    // Posting creates an immutable document with a fresh ID.
                    // Validate its references and stock at commit, without
                    // invalidating it when a different estimate changes.
                    let new_document = matches!(
                        resource.as_str(),
                        "materials" | "subcontracts" | "accounting"
                    );
                    let stale = if grant.is_some() {
                        revision.is_none() || req.revision.as_deref() != revision
                    } else {
                        req.generation != Some(self.generation(project))
                    };
                    if !new_document && stale {
                        return Err(STALE.into());
                    }
                    let token = Uuid::new_v4();
                    self.leases.push(Lease {
                        token,
                        grant: principal,
                        project,
                        resource,
                        label: label.into(),
                        deadline: Instant::now() + TTL,
                        expires: now() + TTL.as_secs() + 1,
                    });
                    if let Err(e) = self.mirror(store, None) {
                        self.leases.pop();
                        return Err(e);
                    }
                    reply["lease"] = json!(token);
                }
                Action::Renew | Action::Release | Action::Apply => {
                    let i = self
                        .leases
                        .iter()
                        .position(|l| {
                            l.project == project
                                && l.resource == resource
                                && l.grant == principal
                                && Some(l.token) == req.lease
                                && l.live()
                        })
                        .ok_or(LOST)?;
                    if req.action == Action::Release {
                        self.leases.remove(i);
                    } else {
                        self.leases[i].renew();
                    }
                    self.mirror(store, None)?;
                    if req.action == Action::Apply {
                        let command = req.command.ok_or("Falta la acción a guardar")?;
                        self.mirror(store, req.lease)?;
                        let result = if area(&resource) == "budget" {
                            edits::apply(
                                store,
                                project,
                                &resource,
                                &command,
                                req.args,
                                allows("resources"),
                            )
                        } else if area(&resource) == "certificates" {
                            certificates::apply(store, project, &resource, &command, req.args)
                        } else if matches!(
                            resource.as_str(),
                            "materials" | "subcontracts" | "accounting"
                        ) {
                            operations::apply(store, project, &resource, &command, req.args)
                        } else {
                            sections::apply(store, project, &resource, &command, req.args)
                        };
                        self.mirror(store, None).map_err(|_| transport::UNKNOWN)?;
                        reply["result"] = result?;
                        if !matches!(
                            command.as_str(),
                            "preview_certificate_draft"
                                | "calculate_certificate_preview"
                                | "certificate_editor_sheet"
                        ) {
                            *self.changes.entry(project).or_default() += 1;
                            let section = match command.as_str() {
                                "save_line_resources"
                                | "remove_line_resource"
                                | "set_line_components_included"
                                | "add_line_from_analysis" => "resources",
                                _ => area(&resource),
                            };
                            self.activity.push_front(json!({
                                "project_id":project,"label":label,"at":now(),"area":section,
                                "resource":resource,"command":command
                            }));
                            self.activity.truncate(50);
                        }
                    }
                }
                Action::Status => unreachable!(),
            }
        }
        let mut participants = vec!["Propietario"];
        participants.extend(
            saved
                .grants
                .iter()
                .filter(|g| {
                    !g.revoked && g.project_id == project && self.presence.contains_key(&g.id)
                })
                .map(|g| g.label.as_str()),
        );
        reply["participants"] = json!(participants);
        reply["locks"] = json!(self
            .leases
            .iter()
            .filter(|l| l.project == project
                && grant.is_none_or(|g| readable(&g.permissions, area(&l.resource))))
            .map(|l| json!({"resource":l.resource,"label":l.label}))
            .collect::<Vec<_>>());
        reply["editors"] = grant.map_or_else(|| json!(AREAS), |g| json!(g.editors));
        if grant.is_none() {
            reply["generation"] = json!(self.generation(project));
        }
        Ok(reply)
    }
    fn generation(&self, project: Uuid) -> u64 {
        self.changes.get(&project).copied().unwrap_or_default()
    }
}

struct Session<'a> {
    saved: &'a Saved,
    grant: Option<&'a Grant>,
    project: Uuid,
}
impl P2p {
    pub(super) fn owner(&self, db: &Db, project: Uuid, req: LiveRequest) -> Result<Value> {
        let saved = lock(&self.saved)?;
        if !saved.enabled
            || !saved
                .grants
                .iter()
                .any(|g| g.project_id == project && !g.revoked && !g.editors.is_empty())
        {
            return if req.action == Action::Status {
                Ok(json!({"active":false,"editors":[],"locks":[],"participants":[]}))
            } else {
                Err(LOST.into())
            };
        }
        let mut c = lock(&self.coordinator)?;
        let mut store = lock(db)?;
        c.execute(
            &mut store,
            &Session {
                saved: &saved,
                grant: None,
                project,
            },
            req,
            None,
        )
    }

    pub(super) fn remote(
        &self,
        db: &Db,
        peer: &str,
        wire: transport::Wire,
        view: &mut Option<Projection>,
    ) -> Result<Value> {
        let mut saved = lock(&self.saved)?;
        if !saved.enabled {
            return Err(transport::OFFLINE.into());
        }
        let index = saved
            .grants
            .iter()
            .position(|g| {
                g.id == wire.grant_id
                    && !g.revoked
                    && g.peer.as_deref() == Some(peer)
                    && wire.token.len() == 64
                    && g.token_hash == hash(wire.token.as_bytes())
            })
            .ok_or(transport::DENIED)?;
        saved.grants[index].last_seen = Some(now());
        let grant = &saved.grants[index];
        validate_editors(&grant.permissions, &grant.editors)?;
        let mut c = lock(&self.coordinator)?;
        let mut store = lock(db)?;
        let action = wire.request.action;
        let mut fresh = None;
        let before = c.stamp(&store);
        if matches!(action, Action::Status | Action::Acquire | Action::Apply)
            && !view.as_ref().is_some_and(|p| p.current(before, grant))
        {
            fresh = Some(Projection::load(&store, before, grant)?);
        }
        let revision = fresh
            .as_ref()
            .or(view.as_ref())
            .map(|v| v.revision.as_str());
        let mut reply = c.execute(
            &mut store,
            &Session {
                saved: &saved,
                grant: Some(grant),
                project: grant.project_id,
            },
            wire.request,
            revision,
        )?;
        if action == Action::Apply && c.stamp(&store) != before {
            fresh = Some(
                Projection::load(&store, c.stamp(&store), grant).map_err(|_| transport::UNKNOWN)?,
            );
        }
        drop(store);
        drop(c);
        drop(saved);
        if let Some(next) = fresh {
            let old = view.replace(next);
            if let Some(current) = view.as_ref() {
                transport::changes(&mut reply, old.as_ref(), current, wire.known.as_deref());
            }
        } else if let Some(current) = view
            .as_ref()
            .filter(|_| matches!(action, Action::Status | Action::Acquire | Action::Apply))
        {
            transport::changes(&mut reply, None, current, wire.known.as_deref());
        }
        Ok(reply)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn request(value: Value) -> LiveRequest {
        serde_json::from_value(value).unwrap()
    }

    #[test]
    fn expired_tokens_cannot_renew_release_or_write_over_new_holders() {
        let (_temp, app, project) = super::super::tests::app();
        let p = app.state::<P2p>();
        let store = app.state::<Db>();
        let mut store = store.lock().unwrap();
        let saved = lock(&p.saved).unwrap();
        let mut c = Coordinator::default();
        let grant = Grant {
            editors: vec!["project_data".into()],
            permissions: SharingPermissions::default(),
            id: Uuid::new_v4(),
            project_id: project.id,
            label: "Ana".into(),
            token_hash: String::new(),
            peer: None,
            revoked: false,
            last_seen: None,
        };
        let session = Session {
            saved: &saved,
            grant: Some(&grant),
            project: project.id,
        };
        let acquire =
            || request(json!({"action":"acquire","resource":"project_data","revision":"v"}));
        let first = c
            .execute(&mut store, &session, acquire(), Some("v"))
            .unwrap();
        assert!(store.save_project(&project).is_err());
        c.leases[0].deadline = Instant::now();
        let second = c
            .execute(&mut store, &session, acquire(), Some("v"))
            .unwrap();
        assert_ne!(first["lease"], second["lease"]);
        for action in ["renew", "release", "apply"] {
            let old = request(
                json!({"action":action,"resource":"project_data","lease":first["lease"],"command":"update_project","args":{"projectId":project.id,"projectName":"Cambio tardío"}}),
            );
            assert!(c.execute(&mut store, &session, old, None).is_err());
        }
        assert_eq!(c.leases.len(), 1);
        assert_eq!(
            store.get_project(project.id).unwrap().unwrap().name,
            project.name
        );
    }
    #[test]
    fn old_grants_are_read_only_and_hidden_data_cannot_be_edited() {
        let g:Grant=serde_json::from_value(json!({"id":Uuid::new_v4(),"project_id":Uuid::new_v4(),"label":"Observador","token_hash":"","revoked":false})).unwrap();
        assert!(g.editors.is_empty());
        assert!(validate_editors(&g.permissions, &["resources".into()]).is_err());
        let p = SharingPermissions {
            budget: false,
            ..Default::default()
        };
        for area in ["budget", "planning", "arbitrary"] {
            assert!(validate_editors(&p, &[area.into()]).is_err());
        }
    }
}
