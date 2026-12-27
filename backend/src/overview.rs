use super::*;
use services::{config, managed};
use sysinfo::System;
fn reports() -> bool {
    ["LOGIOS_T3_DIR", "LOGIOS_T3_REPORT"]
        .iter()
        .any(|k| env::var(k).is_ok_and(|s| !s.is_empty()))
}
fn schedule(d: &V) -> V {
    if d["schedule"].is_object() {
        d["schedule"].clone()
    } else {
        json!({"times":[],"zone":"UTC"})
    }
}
fn port() -> u16 {
    env::var("N8N_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(5679)
}
pub fn preferences(a: &App, d: &V) -> V {
    json!({
        "schedule": schedule(d),
        "push": push::apple_ready(a),
        "serviceAlerts": d["serviceAlerts"]==true,
        "devices": arr(&d["devices"]).len(),
        "widgets": arr(&d["widgetDevices"]).len(),
        "reports": reports(),
        "trusted": a.disk.read("trusted").ok(),
        "origin": a.origin,
        "n8nPort": port(),
        "dashboardOnly": env::var_os("LOGIOS_SERVICES").is_none(),
    })
}
pub fn stats(a: &App) -> Result<V> {
    let mut sys = a.stats.lock().unwrap();
    sys.refresh_memory();
    sys.refresh_cpu_usage();
    #[cfg(target_os = "macos")]
    let volume = std::path::Path::new("/System/Volumes/Data");
    #[cfg(not(target_os = "macos"))]
    let volume = &a.disk.home;
    let disk = fs2::total_space(volume)?;
    let load = System::load_average()
        .ok()
        .map(|l| [l.one, l.five, l.fifteen])
        .unwrap_or_default();
    Ok(json!({
        "uptimeSec": System::uptime().unwrap_or_default(),
        "load": load,
        "cpuFraction": sys.global_cpu_usage()/100.0,
        "cores": std::thread::available_parallelism().map_or(1,usize::from),
        "memUsed": sys.used_memory(),
        "memTotal": sys.total_memory(),
        "diskTotal": disk,
        "diskUsed": disk.saturating_sub(fs2::available_space(volume)?),
        "reportedAt": now(),
    }))
}
fn sample(a: &App, checks: &[V], time: i64) -> V {
    let mut list = a.samples.lock().unwrap();
    let recent = if list
        .last()
        .is_some_and(|v| v["at"].as_i64().unwrap_or_default() > time - 15000)
    {
        list.pop().unwrap()
    } else {
        V::Null
    };
    let last = list
        .last()
        .and_then(|v| v["at"].as_i64())
        .unwrap_or_default();
    let mut up = json!({});
    for s in checks {
        let id = st(&s["id"]);
        if s["checkedAt"].as_i64().is_none_or(|t| t > last) || !recent["up"][id].is_null() {
            up[id] = json!(s["status"] == "up" && s["partial"] != true)
        }
    }
    list.push(json!({"at":time,"up":up}));
    list.retain(|v| v["at"].as_i64().unwrap_or_default() >= time - 1200000);
    if list.len() > 60 {
        list.remove(0);
    }
    json!(*list)
}
fn handled(rows: &[V], status: &V) -> Vec<V> {
    [("waiting","Waiting for a reply"),("done","Done")].into_iter().filter_map(|(id,label)|{
 let msgs=rows.iter().filter(|m|status[st(&m["id"])]==id).collect::<Vec<_>>();
 (!msgs.is_empty()).then(||json!({
     "id": id,
     "label": label,
     "count": msgs.len(),
     "detail": "In your recent mail",
     "senders": msgs.iter().map(|m|&m["from"]).collect::<Vec<_>>(),
     "entries": msgs.iter().map(|m|json!({"id":m["id"],"from":m["from"],"subject":m["subject"],"project":m["project"]})).collect::<Vec<_>>(),
 }))
 }).collect()
}
pub async fn snapshot(a: &App, fresh: bool, compact: bool) -> Result<V> {
    let d = a.data();
    let (list, rows) = services::with_inbox(a, &d, fresh).await;
    let time = now();
    let mut checks = vec![];
    let mut apps = vec![];
    let mut panels = json!({});
    let mut sources = json!({});
    for key in ["mail", "hermes", "t3", "mac", "tailscale"] {
        sources[key] = json!({"ok":true,"at":time})
    }
    for s in &list {
        let id = st(&s["id"]);
        if !compact && s["installed"].is_object() && s["launchUrl"].is_null() {
            let mut app = json!({"id":id,"name":s["name"]});
            merge(&mut app, s["installed"].clone());
            apps.push(app)
        }
        if !compact && s["panel"].is_object() && !arr(&d["hiddenCards"]).contains(&s["id"]) {
            panels[id] = s["panel"].clone();
            merge(
                &mut panels[id],
                json!({"name":s["name"],"shortcut":s["shortcut"],"checkedAt":s["checkedAt"]}),
            )
        }
        if s["shortcut"] == true {
            continue;
        }
        if s["status"] == "down" && sources[id].is_object() {
            merge(
                &mut sources[id],
                json!({"ok":false,"message":"Check the connection in Services"}),
            )
        }
        if id == "mail" {
            if s["status"] == "unknown" {
                merge(
                    &mut sources[id],
                    json!({"ok":false,"message":"Mail is not connected"}),
                )
            }
            if arr(&s["mailboxes"]).iter().any(|m| m["online"] == false) {
                merge(&mut sources[id], json!({"ok":false,"message":s["detail"]}))
            }
        }
        if s["status"] != "unknown" {
            if compact {
                checks.push(phone::fields(
                    s,
                    &["id", "name", "status", "latencyMs", "detail"],
                ));
            } else {
                let mut item = services::public(s);
                remove(&mut item, "mailboxes");
                checks.push(item)
            }
        }
    }
    let mut context = V::Null;
    if !compact {
        let models = chatgpt::options(a, &d, &list);
        if models["plan"]["connected"] == true {
            checks.push(json!({"id":"chatgpt","name":"ChatGPT","status":"up","detail":"Plan connected","checkedAt":time}));
        }
        let board = a.clone();
        let history = tokio::task::spawn_blocking(move || history::summary(&board))
            .await?
            .unwrap_or_default();
        context = json!({
            "apps": apps,
            "panels": panels,
            "services": checks,
            "schedule": schedule(&d),
            "samples": sample(a,&checks,time),
            "reports": reports(),
            "chatStatus": models["chatStatus"],
            "history": history,
            "mailDesk": true,
            "chatRoute":models["routes"]["chat"],
            "inboxCount":mail::accounts(&d).len(),
            "mailModel": arr(&models["models"]).iter().find(|m|m["id"]==models["routes"]["mail"]).map(|m|&m["label"]),
        });
        if managed("n8n").is_object() && config(&d, "n8n")["url"] == managed("n8n")["url"] {
            context["n8nPort"] = json!(port())
        }
    }
    let mut machines = vec![json!({
        "id": "server",
        "name": if cfg!(target_os="macos"){"This Mac"}else{"Linux server"},
        "self": true,
        "primary": true,
        "kind": if cfg!(target_os="macos"){"laptop"}else{"server"},
        "os": if cfg!(target_os="macos"){"macOS"}else{"Linux"},
        "ip": "",
        "online": true,
        "stats": stats(a)?,
        "services": checks,
    })];
    let mut subscriptions = arr(&d["subscriptions"])
        .iter()
        .filter(|s| s["detected"] != true)
        .cloned()
        .collect::<Vec<_>>();
    let mut code = json!({"usage":[],"threads":[],"startedToday":0,"settledTotal":0,"projects":[]});
    if reports() {
        let report = tokio::task::spawn_blocking(crate::telemetry::load)
            .await?
            .unwrap_or_default();
        if report.is_null() || report["codeAvailable"] == false {
            sources["t3"]["ok"] = json!(false)
        }
        if report["tailnetError"] == true {
            sources["tailscale"]["ok"] = json!(false)
        }
        if report["at"].as_i64().is_some_and(|t| t < time - 300000) {
            sources["t3"] =
                json!({"ok":false,"at":report["at"],"message":"Report older than five minutes"})
        }
        machines.extend_from_slice(arr(&report["peers"]));
        for limit in arr(&report["limits"]) {
            if let Some(local) = subscriptions
                .iter_mut()
                .find(|x| x["provider"] == limit["provider"])
            {
                for k in ["checkedAt", "connected", "windows", "resets"] {
                    local[k] = limit[k].clone()
                }
            } else {
                subscriptions.push(limit.clone())
            }
        }
        for k in ["threads", "startedToday", "settledTotal", "projects"] {
            if !report[k].is_null() {
                code[k] = report[k].clone()
            }
        }
        code["usage"] = crate::telemetry::usage_days(&report);
    }
    let mails = rows
        .iter()
        .filter(|m| {
            let s = &d["status"][st(&m["id"])];
            s.is_null() || s == "open"
        })
        .collect::<Vec<_>>();
    let needs = mails.iter().filter(|m| m["bucket"] == "needs").count();
    let today = crate::telemetry::midnight(time);
    merge(
        &mut code,
        json!({
            "generatedAt": time,
            "machines": machines,
            "subscriptions": subscriptions,
            "sources": sources,
            "mails": if compact { V::Array(mails.iter().map(|m|phone::mail_summary(m)).collect()) } else { json!(mails) },
            "drafts": mail::draft_list(&d, compact),
            "mailCounts": {"needs":needs,"fyi":mails.len()-needs},
            "mailTotalToday": rows.iter().filter(|m|m["receivedAt"].as_i64().is_some_and(|t|t>=today)).count(),
            "handled": handled(&rows,&d["status"]),
            "digest": d["digest"],
            "digestRunning": false,
            "feed": arr(&d["feed"]),
        }),
    );
    if compact {
        for group in code["handled"].as_array_mut().unwrap() {
            remove(group, "entries");
        }
    } else {
        code["overview"] = context;
    }
    Ok(code)
}
fn digest(data: &V) -> V {
    let items = arr(&data["mails"])
        .iter()
        .filter(|m| m["bucket"] == "needs")
        .take(8)
        .map(|m| {
            json!({
                "id": m["id"],
                "from": m["from"],
                "title": m["subject"],
                "why": m["summary"],
                "kind": "other",
                "project": m["project"],
            })
        })
        .collect::<Vec<_>>();
    let waiting = arr(&data["threads"])
        .iter()
        .filter(|t| t["status"] == "waiting")
        .count();
    let mut rest = vec![];
    let mut down = vec![];
    if waiting > 0 {
        rest.push(format!(
            "{waiting} coding thread{} waiting",
            if waiting == 1 { "" } else { "s" }
        ))
    }
    for s in arr(&data["overview"]["services"]) {
        if s["status"] == "down" {
            down.push(st(&s["name"]))
        }
        if s["id"] == "mail" && s["partial"] == true {
            rest.push(st(&s["detail"]).to_string())
        }
        if s["status"] == "up" && services::card(st(&s["id"])) && !services::custom(st(&s["id"])) {
            rest.push(format!("{} · {}", st(&s["name"]), st(&s["detail"])))
        }
    }
    if !down.is_empty() {
        rest.push(format!("Offline: {}", down.join(", ")))
    }
    let mail = &data["sources"]["mail"];
    json!({
        "at": now(),
        "headline": if !items.is_empty(){"Unread mail"}else if mail["ok"]==true{"No unread mail"}else{field(mail,"message","Mail unavailable")},
        "items": items,
        "rest": rest.join(" · "),
    })
}
pub async fn api(a: &App, i: &Input) -> Result<Response> {
    let v = &i.data;
    match (i.method.as_str(), i.path.as_str()) {
        ("PUT", "schedule") => {
            st(&v["zone"]).parse::<chrono_tz::Tz>()?;
            let mut times = v["times"].as_array().context("times")?.clone();
            ensure!(
                times.len() <= 8
                    && times
                        .iter()
                        .all(|t| matches_re(r"^([01]\d|2[0-3]):[0-5]\d$", st(t)))
            );
            times.sort_by(|a, b| st(a).cmp(st(b)));
            times.dedup();
            a.edit(|d| {
                d["schedule"] =
                    json!({"zone":v["zone"],"times":times,"last":d["schedule"]["last"]});
                Ok(())
            })?;
            ok()
        }
        ("PUT", "service-alerts") => {
            let enabled = v["enabled"].as_bool().context("enabled")?;
            a.edit(|d| {
                if d["serviceAlerts"] != enabled {
                    d["alertRevision"] = json!(uid())
                }
                d["serviceAlerts"] = json!(enabled);
                Ok(())
            })?;
            reply(json!({"enabled":enabled}))
        }
        ("POST", "digest") => {
            let result = digest(&snapshot(a, false, false).await?);
            a.edit(|d| {
                d["digest"] = result.clone();
                Ok(())
            })?;
            reply(result)
        }
        _ => missing(),
    }
}
fn due(schedule: &V) -> Option<String> {
    let zone = st(&schedule["zone"]).parse::<chrono_tz::Tz>().ok()?;
    let stamp = Utc::now()
        .with_timezone(&zone)
        .format("%Y-%m-%dT%H:%M")
        .to_string();
    (arr(&schedule["times"]).iter().any(|t| t == &stamp[11..]) && schedule["last"] != stamp)
        .then_some(stamp)
}
async fn briefing(a: &App, s: &V, stamp: String) -> Result<()> {
    let result = digest(&snapshot(a, false, false).await?);
    a.edit(|d| {
        ensure!(&d["schedule"] == s);
        let mut lines = vec![st(&result["headline"]).to_owned()];
        lines.extend(
            arr(&result["items"])
                .iter()
                .map(|m| format!("- {}", st(&m["title"]))),
        );
        lines.push(st(&result["rest"]).to_owned());
        let mut feed = arr(&d["feed"]).to_vec();
        feed.push(json!({
            "id": uid(),
            "title": format!("Briefing · {}",&stamp[11..]),
            "source": "cron",
            "at": now(),
            "text": lines.join("\n").trim(),
        }));
        d["feed"] = json!(&feed[feed.len().saturating_sub(30)..]);
        d["digest"] = result;
        d["schedule"]["last"] = json!(stamp);
        Ok(())
    })?;
    push::broadcast(a, "Your briefing is ready.", "home").await;
    Ok(())
}
fn identity(d: &V, id: &str) -> String {
    let v = match id {
        "mail" => V::Array(mail::accounts(d)),
        "restic" => config(d, id)["hours"].clone(),
        _ => config(d, id),
    };
    hash(format!("{}:{v}", d["alertRevision"]))
}
async fn alerts(a: &App, d: &V, failures: &mut HashMap<String, (String, u32)>) {
    let n = config(d, "n8n");
    if n["secret"].is_string()
        && let Ok(r) = services::get(a, "n8n", &n, "/api/v1/executions?status=error&limit=1").await
    {
        let id = field(&r["data"][0], "id", "");
        if d["lastFailedExecution"] != id
            && a.edit(|v| {
                ensure!(config(v, "n8n") == n);
                v["lastFailedExecution"] = json!(id);
                Ok(())
            })
            .is_ok()
            && !d["lastFailedExecution"].is_null()
            && !id.is_empty()
        {
            push::broadcast(a, "An n8n workflow failed.", "home").await
        }
    }
    if d["serviceAlerts"] != true {
        failures.clear();
        return;
    }
    let list = services::all(a, d, true).await;
    let after = a.data();
    if after["serviceAlerts"] != true || !push::enabled(a, &after) {
        failures.clear();
        return;
    }
    failures.retain(|id, _| list.iter().any(|s| &s["id"] == id));
    let mut changes = vec![];
    for s in list {
        let id = st(&s["id"]);
        let source = identity(d, id);
        let old = failures
            .remove(id)
            .filter(|(k, _)| *k == source)
            .map_or(0, |(_, n)| n);
        if s["status"] == "unknown" || identity(&after, id) != source {
            continue;
        }
        let label = if services::custom(id) {
            "A custom service"
        } else {
            st(&s["name"])
        };
        if s["status"] == "down" || (id == "restic" && s["partial"] == true) {
            if old == 1 {
                changes.push(if id == "restic" {
                    "Restic backup overdue.".to_owned()
                } else {
                    format!("{label} is unreachable.")
                })
            }
            failures.insert(id.into(), (source, old.saturating_add(1)));
        } else if old >= 2 {
            changes.push(if id == "restic" {
                "Restic backup is current again.".to_owned()
            } else {
                format!("{label} is back online.")
            })
        }
    }
    if !changes.is_empty() {
        push::broadcast(a, &changes.join(" "), "home").await
    }
}
pub async fn monitor(a: App) {
    let mut prior: HashMap<String, HashSet<String>> = HashMap::new();
    let mut failures = HashMap::new();
    let mut tick = 0;
    loop {
        tokio::time::sleep(Duration::from_secs(15)).await;
        tick = (tick + 1) % 24;
        let d = a.data();
        if let Some(stamp) = due(&d["schedule"]) {
            let _ = briefing(&a, &d["schedule"], stamp).await;
        }
        if !push::enabled(&a, &d) {
            failures.clear();
            prior.clear();
            continue;
        }
        if tick % 6 == 0 {
            let (boxes, rows) = mail::collect(&a, &d).await;
            let mut notify = false;
            for b in boxes.iter().filter(|b| b["online"] == true) {
                let id = st(&b["id"]);
                let mut current = HashSet::new();
                for m in rows.iter().filter(|m| m["account"] == id) {
                    let mid = st(&m["id"]);
                    if m["bucket"] == "needs" && prior.get(id).is_some_and(|set| !set.contains(mid))
                    {
                        notify = true
                    }
                    current.insert(mid.to_owned());
                }
                prior.insert(id.to_string(), current);
            }
            if notify {
                push::broadcast(&a, "You have new mail.", "mail").await
            }
        }
        if tick % 8 == 0 {
            alerts(&a, &d, &mut failures).await
        }
    }
}
