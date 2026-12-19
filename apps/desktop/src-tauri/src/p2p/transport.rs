//! A dedicated ALPN keeps the existing one-shot read protocol compatible.
//! Each live link multiplexes short request/response streams on one QUIC
//! connection. Only an already paired device can use this protocol.
use super::{
    live::{Action, Projection},
    *,
};
use iroh::endpoint::Connection;
use tokio::time::timeout;

pub(super) const LIVE: &[u8] = b"cpobras/collaboration/1";
pub(super) const DENIED: &str = "Acceso revocado o invitación utilizada por otro equipo";
pub(super) const OFFLINE: &str =
    "El propietario no está disponible. Se conserva la última copia recibida";
pub(super) const UNKNOWN: &str =
    "Guardado sin confirmar. Actualizá la obra antes de volver a editar.";
const MAX_EDIT: usize = 2 * 1024 * 1024;
pub(super) type Channel = tokio::sync::Mutex<Option<Connection>>;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Wire {
    pub grant_id: Uuid,
    pub token: String,
    pub known: Option<String>,
    pub request: LiveRequest,
}

// Never dial a relay from a direct-only configuration, even when an old
// invitation contains one. Direct invitations carry the LAN address and port.
fn direct(addr: &EndpointAddr) -> Result<EndpointAddr> {
    let mut dest = EndpointAddr::new(addr.id);
    for a in addr
        .ip_addrs()
        .filter(|a| match a.ip() {
            std::net::IpAddr::V4(ip) => ip.is_private() || ip.is_link_local() || ip.is_loopback(),
            std::net::IpAddr::V6(ip) => {
                ip.is_unique_local() || ip.is_unicast_link_local() || ip.is_loopback()
            }
        })
        .take(16)
    {
        dest = dest.with_ip_addr(*a);
    }
    if dest.is_empty() {
        return Err("No hay una dirección de red local disponible.".into());
    }
    Ok(dest)
}
pub(super) async fn local_address(endpoint: &Endpoint) -> Result<EndpointAddr> {
    for _ in 0..60 {
        if let Ok(addr) = direct(&endpoint.addr()) {
            return Ok(addr);
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    Err("Conectate a una red local antes de crear la invitación.".into())
}

pub(super) async fn serve<R: tauri::Runtime>(app: tauri::AppHandle<R>, connection: Connection) {
    let peer = connection.remote_id().to_string();
    let mut view = None;
    // One projection belongs to one grant. Never diff across different grants.
    let mut grant = None;
    while let Ok(Ok((mut tx, mut rx))) =
        timeout(Duration::from_secs(15), connection.accept_bi()).await
    {
        let Ok(Ok(bytes)) = timeout(Duration::from_secs(10), rx.read_to_end(MAX_EDIT)).await else {
            break;
        };
        let Ok(wire) = serde_json::from_slice::<Wire>(&bytes) else {
            break;
        };
        if *grant.get_or_insert(wire.grant_id) != wire.grant_id {
            break;
        }
        let handle = app.clone();
        let id = peer.clone();
        let Ok((bytes, next)) = tauri::async_runtime::spawn_blocking(move || {
            let result = handle
                .state::<P2p>()
                .remote(&handle.state::<Db>(), &id, wire, &mut view);
            (serde_json::to_vec(&result), view)
        })
        .await
        else {
            break;
        };
        view = next;
        let Ok(bytes) = bytes else { break };
        if !matches!(
            timeout(Duration::from_secs(10), tx.write_all(&bytes)).await,
            Ok(Ok(()))
        ) || tx.finish().is_err()
        {
            break;
        }
    }
}

// Replace only changed leaves or changed-length collections. Paths are JSON
// pointers. Application fails closed on a missing base, invalid path or hash.
fn diff(old: &Value, new: &Value, path: &str, out: &mut Vec<(String, Value)>) {
    if old == new || out.len() > 4096 {
        return;
    }
    match (old, new) {
        (Value::Object(a), Value::Object(b))
            if a.len() == b.len() && a.keys().all(|k| b.contains_key(k)) =>
        {
            for (k, v) in b {
                let key = k.replace('~', "~0").replace('/', "~1");
                diff(&a[k], v, &format!("{path}/{key}"), out);
            }
        }
        (Value::Array(a), Value::Array(b)) if a.len() == b.len() => {
            for (i, (x, y)) in a.iter().zip(b).enumerate() {
                diff(x, y, &format!("{path}/{i}"), out);
            }
        }
        _ => out.push((path.to_string(), new.clone())),
    }
}
pub(super) fn changes(
    reply: &mut Value,
    old: Option<&Projection>,
    current: &Projection,
    known: Option<&str>,
) {
    reply["revision"] = json!(current.revision);
    if known == Some(current.revision.as_str()) {
        return;
    }
    if let Some(base) = old.filter(|o| known == Some(o.revision.as_str())) {
        let mut ops = Vec::new();
        diff(&base.data, &current.data, "", &mut ops);
        if ops.len() <= 4096 && serde_json::to_vec(&ops).is_ok_and(|v| v.len() < MAX_SNAPSHOT / 2) {
            reply["patch"] = json!(ops);
            reply["base"] = json!(base.revision);
            return;
        }
    }
    reply["snapshot"] = current.data.clone();
}

impl P2p {
    pub(super) fn destination(&self, s: &Subscription) -> Result<EndpointAddr> {
        if lock(&self.saved)?.lan_only {
            direct(&s.ticket.owner)
        } else {
            Ok(s.ticket.owner.clone())
        }
    }
    pub(super) fn channel(&self, id: Uuid) -> Result<Arc<Channel>> {
        if !lock(&self.saved)?.subscriptions.iter().any(|s| s.id == id) {
            return Err("Vinculación inexistente".into());
        }
        Ok(lock(&self.channels)?.entry(id).or_default().clone())
    }
    fn receive<R: tauri::Runtime>(
        &self,
        app: &tauri::AppHandle<R>,
        sub: &Subscription,
        reply: &mut Value,
    ) -> Result<()> {
        let revision = reply["revision"].as_str().map(String::from);
        let update = if let Some(revision) = revision.filter(|r| Some(r) != sub.revision.as_ref()) {
            let data = if !reply["snapshot"].is_null() {
                reply["snapshot"].take()
            } else {
                if reply["base"].as_str() != sub.revision.as_deref() {
                    return Err("Copia desactualizada".into());
                }
                let mut data = self.read(sub.id)?["data"].take();
                let patch: Vec<(String, Value)> = serde_json::from_value(reply["patch"].take())
                    .map_err(|_| "Cambios inválidos")?;
                if patch.len() > 4096 {
                    return Err("Demasiados cambios".into());
                }
                for (path, v) in patch {
                    *data
                        .pointer_mut(&path)
                        .ok_or("Cambios incompatibles con la copia local")? = v;
                }
                data
            };
            Some(self.cache_snapshot(app, sub, revision, data)?)
        } else {
            None
        };
        let mut saved = lock(&self.saved)?;
        if !saved.enabled {
            return Err(OFFLINE.into());
        }
        let s = saved
            .subscriptions
            .iter_mut()
            .find(|s| s.id == sub.id && !s.revoked)
            .ok_or(DENIED)?;
        let changed = update.is_some() || s.error.is_some();
        if let Some((revision, name, editors)) = update {
            s.metadata = None;
            s.revision = Some(revision);
            s.editors = editors;
            s.name = name;
            s.last_sync = Some(now());
        }
        s.error = None;
        s.last_checked = Some(now());
        if changed {
            self.persist(&saved)?;
        }
        Ok(())
    }
    pub(crate) async fn live<R: tauri::Runtime>(
        &self,
        app: &tauri::AppHandle<R>,
        project: Uuid,
        id: Option<Uuid>,
        request: LiveRequest,
    ) -> Result<Value> {
        let Some(id) = id else {
            return self.owner(&app.state::<Db>(), project, request);
        };
        let channel = self.channel(id)?;
        let mut slot = timeout(Duration::from_secs(5), channel.lock())
            .await
            .map_err(|_| OFFLINE)?;
        let sub = {
            let saved = lock(&self.saved)?;
            if !saved.enabled {
                return Err(OFFLINE.into());
            }
            saved
                .subscriptions
                .iter()
                .find(|s| s.id == id && s.ticket.project_id == project && !s.revoked)
                .cloned()
                .ok_or(DENIED)?
        };
        let apply = request.action == Action::Apply;
        let wire = Wire {
            grant_id: sub.ticket.grant_id,
            token: sub.ticket.token.clone(),
            known: sub.revision.clone(),
            request,
        };
        let payload = serde_json::to_vec(&wire).map_err(|e| e.to_string())?;
        if payload.len() > MAX_EDIT {
            return Err("La edición supera los 2 MB.".into());
        }
        let result = timeout(Duration::from_secs(5), async {
            if slot.as_ref().is_none_or(|c| c.close_reason().is_some()) {
                let ep = self.endpoint(app).await?;
                *slot = Some(
                    ep.connect(self.destination(&sub)?, LIVE)
                        .await
                        .map_err(|_| OFFLINE)?,
                );
            }
            let (mut send, mut recv) = slot
                .as_ref()
                .ok_or(OFFLINE)?
                .open_bi()
                .await
                .map_err(|_| OFFLINE)?;
            send.write_all(&payload).await.map_err(|_| OFFLINE)?;
            send.finish().map_err(|_| OFFLINE)?;
            let bytes = recv
                .read_to_end(MAX_SNAPSHOT + MAX_EDIT)
                .await
                .map_err(|_| OFFLINE)?;
            serde_json::from_slice::<Result<Value>>(&bytes).map_err(|_| OFFLINE.to_owned())
        })
        .await;
        // Do not retry a mutation after losing its acknowledgement.
        let mut reply = match result {
            Ok(Ok(Ok(reply))) => reply,
            Ok(Ok(Err(e))) => {
                if e == DENIED {
                    let mut saved = lock(&self.saved)?;
                    if let Some(s) = saved.subscriptions.iter_mut().find(|s| s.id == id) {
                        s.revoked = true;
                        s.error = Some(e.clone());
                        self.persist(&saved)?;
                    }
                }
                return Err(e);
            }
            _ => {
                *slot = None;
                return Err(if apply { UNKNOWN } else { OFFLINE }.into());
            }
        };
        if let Err(e) = self.receive(app, &sub, &mut reply) {
            *slot = None;
            return Err(if apply { UNKNOWN.to_string() } else { e });
        }
        Ok(reply)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn patches_replace_moved_rows_and_escaped_fields() {
        let mut before = json!({"x/0~":[1,{"a":"b"}],"rows":[1,2,3]});
        let after = json!({"x/0~":[1,{"a":"c"}],"rows":[2,1,3,4]});
        let mut ops = vec![];
        diff(&before, &after, "", &mut ops);
        assert_eq!(ops.len(), 2);
        for (path, v) in ops {
            *before.pointer_mut(&path).unwrap() = v;
        }
        assert_eq!(before, after);
    }
}
