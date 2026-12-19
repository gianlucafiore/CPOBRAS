use crate::p2p::P2p;
use serde_json::Value;
use uuid::Uuid;
#[tauri::command]
pub(crate) fn p2p_status(p2p: tauri::State<'_, P2p>) -> Result<Value, String> {
    p2p.status()
}
#[tauri::command]
pub(crate) async fn p2p_enable<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    p2p: tauri::State<'_, P2p>,
    enabled: bool,
    lan_only: Option<bool>,
) -> Result<Value, String> {
    p2p.set_network(&app, enabled, lan_only).await
}
#[tauri::command]
pub(crate) async fn p2p_invite<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    p2p: tauri::State<'_, P2p>,
    project_id: Uuid,
    label: String,
    editors: Option<Vec<String>>,
    permissions: Option<cpobras_storage::sharing::SharingPermissions>,
) -> Result<Value, String> {
    p2p.invite(
        &app,
        project_id,
        label,
        permissions.unwrap_or_default(),
        editors.unwrap_or_default(),
    )
    .await
}
#[tauri::command]
pub(crate) async fn p2p_join<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    p2p: tauri::State<'_, P2p>,
    invitation: String,
) -> Result<Value, String> {
    p2p.join(&app, &invitation).await
}
#[tauri::command]
pub(crate) async fn p2p_sync<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    p2p: tauri::State<'_, P2p>,
) -> Result<Value, String> {
    p2p.sync_all(&app).await
}
#[tauri::command]
pub(crate) fn p2p_revoke(
    db: tauri::State<'_, crate::Db>,
    p2p: tauri::State<'_, P2p>,
    id: Uuid,
) -> Result<Value, String> {
    p2p.revoke(&db, id)
}
#[tauri::command]
pub(crate) fn p2p_forget(p2p: tauri::State<'_, P2p>, id: Uuid) -> Result<Value, String> {
    p2p.forget(id)
}
#[tauri::command]
pub(crate) fn p2p_read(p2p: tauri::State<'_, P2p>, id: Uuid) -> Result<Value, String> {
    p2p.read(id)
}

#[tauri::command]
pub(crate) fn p2p_projects(p2p: tauri::State<'_, P2p>) -> Result<Value, String> {
    p2p.projects()
}
#[tauri::command]
pub(crate) fn p2p_set_permissions(
    db: tauri::State<'_, crate::Db>,
    editors: Option<Vec<String>>,
    p2p: tauri::State<'_, P2p>,
    id: Uuid,
    permissions: cpobras_storage::sharing::SharingPermissions,
) -> Result<Value, String> {
    p2p.set_permissions(&db, id, permissions, editors.unwrap_or_default())
}

#[tauri::command]
pub(crate) async fn p2p_live<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    p2p: tauri::State<'_, P2p>,
    project_id: Uuid,
    id: Option<Uuid>,
    request: crate::p2p::LiveRequest,
) -> Result<Value, String> {
    p2p.live(&app, project_id, id, request).await
}
