use super::{tests::app, *};
use tauri::test::MockRuntime;

async fn connect(
    owner: &tauri::App<MockRuntime>,
    client: &tauri::App<MockRuntime>,
    project: Uuid,
    label: &str,
) -> Subscription {
    let invite = owner
        .state::<P2p>()
        .invite(
            owner.handle(),
            project,
            label.into(),
            SharingPermissions::default(),
            vec!["budget".into()],
        )
        .await
        .unwrap();
    let code = invite["invitation"].as_str().unwrap();
    let ticket = parse_ticket(code).unwrap();
    assert!(ticket.owner.relay_urls().next().is_none());
    assert!(ticket.owner.ip_addrs().next().is_some());
    let p = client.state::<P2p>();
    p.join(client.handle(), code).await.unwrap();
    let sub = lock(&p.saved).unwrap().subscriptions[0].clone();
    assert_eq!(sub.error, None);
    sub
}

async fn send(
    app: &tauri::App<MockRuntime>,
    project: Uuid,
    id: Option<Uuid>,
    request: Value,
) -> Result<Value> {
    app.state::<P2p>()
        .live(
            app.handle(),
            project,
            id,
            serde_json::from_value(request).unwrap(),
        )
        .await
}
fn acquire(resource: &str, revision: &Value) -> Value {
    json!({"action":"acquire","resource":resource,"revision":revision})
}

#[test]
fn three_lan_peers_share_committed_edits_exclusively_and_keep_offline_copies() {
    tauri::async_runtime::block_on(async {
        let (_temp, owner, project) = app();
        let (_a, ana, _) = app();
        let (_b, beto, _) = app();
        let project = project.id;
        let db = owner.state::<Db>();
        let (mut first, second) = {
            let mut store = db.lock().unwrap();
            let estimate = store.list_project_estimates(project).unwrap()[0].id;
            let a = store.estimate_items(estimate).unwrap()[0].clone();
            let b = cpobras_storage::estimates::EstimateItem {
                id: Uuid::new_v4(),
                position: 1,
                description: "Excavación".into(),
                ..a.clone()
            };
            store.add_estimate_item(&b).unwrap();
            (a, b)
        };
        let a = connect(&owner, &ana, project, "Ana").await;
        let b = connect(&owner, &beto, project, "Beto").await;
        let line = format!("line:{}:{}", first.estimate_id, first.id);
        let other = format!("line:{}:{}", second.estimate_id, second.id);
        let budget = format!("budget:{}", first.estimate_id);
        let o = owner.state::<P2p>();
        let p = ana.state::<P2p>();
        let q = beto.state::<P2p>();
        let status = json!({"action":"status"});
        let rev = send(&ana, project, Some(a.id), status.clone())
            .await
            .unwrap()["revision"]
            .clone();
        assert_eq!(p.read(a.id).unwrap()["revision"], rev);
        let held = send(&ana, project, Some(a.id), acquire(&line, &rev))
            .await
            .unwrap();
        let lease = &held["lease"];
        assert!(lease.is_string());
        let state = send(&beto, project, Some(b.id), status.clone())
            .await
            .unwrap();
        assert_eq!(state["locks"][0]["label"], "Ana");
        assert_eq!(state["participants"].as_array().unwrap().len(), 3);
        assert!(state["locks"][0].get("lease").is_none());
        for resource in [&line, &budget] {
            assert!(send(&beto, project, Some(b.id), acquire(resource, &rev))
                .await
                .unwrap_err()
                .contains("Ana"));
            assert!(send(
                &owner,
                project,
                None,
                json!({"action":"acquire","resource":resource,"generation":0})
            )
            .await
            .unwrap_err()
            .contains("Ana"));
        }
        assert!(send(
            &beto,
            project,
            Some(b.id),
            json!({"action":"renew","resource":line,"lease":lease})
        )
        .await
        .is_err());
        assert!(send(&ana, project, Some(a.id), acquire("planning", &rev))
            .await
            .is_err());
        first.description = "Intento local concurrente".into();
        assert!(db.lock().unwrap().update_estimate_item(&first).is_err());
        let held_b = send(&beto, project, Some(b.id), acquire(&other, &rev))
            .await
            .unwrap();
        let change = |line: &str, id: Uuid, key: &Value, name: &str| {
            json!({
                "action":"apply","resource":line,"lease":key,"command":"update_estimate_line",
                "args":{"estimateId":first.estimate_id,"lineId":id,"description":name,
                "unit":"m","quantity":"4","unitCost":"100"}
            })
        };
        assert!(send(
            &ana,
            project,
            Some(a.id),
            change(&line, second.id, lease, "Cruzada")
        )
        .await
        .is_err());
        send(
            &ana,
            project,
            Some(a.id),
            json!({"action":"renew","resource":line,"lease":lease}),
        )
        .await
        .unwrap();
        let updated = send(
            &ana,
            project,
            Some(a.id),
            change(&line, first.id, lease, "Revoque"),
        )
        .await
        .unwrap();
        assert_ne!(updated["revision"], rev);
        assert_eq!(updated["result"]["description"], "Revoque");
        // Concurrent unrelated changes do not invalidate an already granted lease.
        send(
            &beto,
            project,
            Some(b.id),
            change(&other, second.id, &held_b["lease"], "Pintura"),
        )
        .await
        .unwrap();
        let state = send(&ana, project, Some(a.id), status.clone())
            .await
            .unwrap();
        let activity = o.status().unwrap()["activity"].clone();
        assert_eq!(activity.as_array().unwrap().len(), 2);
        assert_eq!(activity[0]["label"], "Beto");
        assert_eq!(activity[1]["label"], "Ana");
        assert!(!activity.to_string().contains("Revoque"));
        assert!(state.get("activity").is_none());
        let copy = p.read(a.id).unwrap();
        assert_eq!(copy["revision"], state["revision"]);
        assert_eq!(
            copy["data"]["budgets"][0]["document"]["lines"][0]["description"],
            "Revoque"
        );
        assert_eq!(
            copy["data"]["budgets"][0]["document"]["lines"][1]["description"],
            "Pintura"
        );
        assert_eq!(
            send(&owner, project, None, status.clone()).await.unwrap()["generation"],
            2
        );
        send(
            &ana,
            project,
            Some(a.id),
            json!({"action":"release","resource":line,"lease":lease}),
        )
        .await
        .unwrap();
        assert!(send(&ana, project, Some(a.id), acquire(&line, &rev))
            .await
            .is_err());
        let local = send(
            &owner,
            project,
            None,
            json!({"action":"acquire","resource":line,"generation":2}),
        )
        .await
        .unwrap();
        assert!(send(
            &ana,
            project,
            Some(a.id),
            acquire(&line, &state["revision"])
        )
        .await
        .unwrap_err()
        .contains("Propietario"));
        send(
            &owner,
            project,
            None,
            json!({"action":"release","resource":line,"lease":local["lease"]}),
        )
        .await
        .unwrap();
        o.set_permissions(
            &db,
            b.ticket.grant_id,
            SharingPermissions::default(),
            vec![],
        )
        .unwrap();
        assert!(send(
            &beto,
            project,
            Some(b.id),
            change(&other, second.id, &held_b["lease"], "Viejo")
        )
        .await
        .is_err());
        assert!(
            send(&owner, project, None, status.clone()).await.unwrap()["locks"]
                .as_array()
                .unwrap()
                .is_empty()
        );
        assert_eq!(
            send(&beto, project, Some(b.id), status.clone())
                .await
                .unwrap()["editors"],
            json!([])
        );
        o.revoke(&db, b.ticket.grant_id).unwrap();
        assert!(send(&beto, project, Some(b.id), status.clone())
            .await
            .is_err());
        assert_eq!(q.read(b.id).unwrap()["revoked"], true);
        o.set_enabled(owner.handle(), false).await.unwrap();
        let peer = SecretKey::from_bytes(&lock(&p.saved).unwrap().key)
            .public()
            .to_string();
        let paused = Request {
            version: 1,
            grant_id: a.ticket.grant_id,
            token: a.ticket.token.clone(),
            known: None,
        };
        assert!(matches!(
            o.respond(owner.handle(), peer.clone(), paused),
            Response::Failed { .. }
        ));
        let wire = transport::Wire {
            grant_id: a.ticket.grant_id,
            token: a.ticket.token.clone(),
            known: None,
            request: serde_json::from_value(status.clone()).unwrap(),
        };
        assert_eq!(
            o.remote(&db, &peer, wire, &mut None).unwrap_err(),
            transport::OFFLINE
        );
        assert!(send(&ana, project, Some(a.id), status.clone())
            .await
            .is_err());
        assert_eq!(p.read(a.id).unwrap()["data"], copy["data"]);
        assert!(ana
            .state::<Db>()
            .lock()
            .unwrap()
            .get_project(project)
            .unwrap()
            .is_none());
        o.set_enabled(owner.handle(), true).await.unwrap();
        assert_eq!(
            send(&ana, project, Some(a.id), status).await.unwrap()["active"],
            true
        );
        o.set_enabled(owner.handle(), false).await.unwrap();
        p.set_enabled(ana.handle(), false).await.unwrap();
        q.set_enabled(beto.handle(), false).await.unwrap();
    });
}

#[test]
fn only_the_local_main_window_can_request_collaboration() {
    let (_dir, desktop, project) = app();
    let main = tauri::WebviewWindowBuilder::new(&desktop, "main", Default::default())
        .build()
        .unwrap();
    let other = tauri::WebviewWindowBuilder::new(&desktop, "other", Default::default())
        .build()
        .unwrap();
    let call = |view: &tauri::WebviewWindow<_>, url: &str, request: Value| {
        tauri::test::get_ipc_response(
            view,
            tauri::webview::InvokeRequest {
                cmd: "p2p_live".into(),
                callback: tauri::ipc::CallbackFn(0),
                error: tauri::ipc::CallbackFn(1),
                url: url.parse().unwrap(),
                body: tauri::ipc::InvokeBody::Json(
                    json!({"projectId":project.id,"id":null,"request":request}),
                ),
                headers: Default::default(),
                invoke_key: tauri::test::INVOKE_KEY.into(),
            },
        )
        .map(|b| b.deserialize::<Value>().unwrap())
    };
    let status = json!({"action":"status"});
    assert_eq!(
        call(&main, "tauri://localhost", status.clone()).unwrap()["active"],
        false
    );
    assert!(call(
        &main,
        "tauri://localhost",
        json!({"action":"apply","resource":"planning"})
    )
    .is_err());
    assert!(call(&main, "https://example.com", status.clone()).is_err());
    assert!(call(&other, "tauri://localhost", status).is_err());
}
