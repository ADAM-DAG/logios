use super::*;
use chrono::{DateTime, Local, TimeZone};
use std::fs;
use std::path::Path;
const DAY: i64 = 86400000;
pub fn midnight(t: i64) -> i64 {
    Local
        .timestamp_millis_opt(t)
        .single()
        .and_then(|d| d.date_naive().and_hms_opt(0, 0, 0))
        .and_then(|d| Local.from_local_datetime(&d).earliest())
        .map_or(t, |d| d.timestamp_millis())
}
fn stamp(value: &str) -> i64 {
    DateTime::parse_from_rfc3339(value)
        .or_else(|_| DateTime::parse_from_rfc3339(&format!("{value}T00:00:00Z")))
        .map_or(0, |t| t.timestamp_millis())
}
pub fn usage_days(r: &V) -> V {
    let today = r["midnight"].as_i64().unwrap_or_else(|| midnight(now()));
    let items = (0..14)
        .map(|i| {
            let date = today.saturating_sub((13 - i) * DAY);
            let find = |k: &str| {
                r[k].as_object()?.iter().find_map(|(k, v)| {
                    k.parse::<i64>()
                        .ok()
                        .filter(|n| n.abs_diff(date) < 43200000)
                        .map(|n| (n, v))
                })
            };
            let starts = find("startedByDay");
            let tokens = find("totals");
            json!({
                "date": starts.or(tokens).map_or(date,|v|v.0),
                "threadsStarted": starts.map_or(json!(0),|v|v.1.clone()),
                "tokens": tokens.map_or(json!({}),|v|v.1.clone()),
            })
        })
        .collect::<Vec<_>>();
    V::Array(items)
}
fn read(path: &Path) -> Result<V> {
    Ok(serde_json::from_slice(&fs::read(path)?)?)
}
fn limits(root: &Path) -> Vec<V> {
    let plan = regex::Regex::new(
        r"(?i)\b(plus|pro|max(?: 5x| 20x)?|ultra|team|business|enterprise|free)\b",
    )
    .unwrap();
    [
        ("codex", "chatgpt", "ChatGPT", "#27a880"),
        ("claudeAgent", "claude", "Claude", "#e76624"),
        ("antigravity", "gemini", "Gemini", "#338ced"),
        ("cursor", "cursor", "Cursor", "#a4a4a4"),
    ]
    .into_iter()
    .filter_map(|(file, provider, name, color)| {
        let d = read(&root.join(format!("caches/{file}.json"))).ok()?;
        if d["enabled"] != true || d["auth"]["status"] != "authenticated" {
            return None;
        }
        let l = &d["usageLimits"];
        let windows = arr(&l["windows"])
            .iter()
            .filter_map(|w| {
                let used = w["usedPercent"].as_f64()?;
                Some(json!({
                    "id": w["id"],
                    "label": field(w,"label",field(w,"kind",st(&w["id"]))),
                    "hours": w["windowDurationMins"].as_f64().unwrap_or_default()/60.0,
                    "used": (used/100.0).clamp(0.0,1.0),
                    "resetsAt": stamp(st(&w["resetsAt"])),
                }))
            })
            .collect::<Vec<_>>();
        let checked = stamp(field(l, "checkedAt", st(&d["checkedAt"])));
        Some(json!({
            "id": format!("report-{provider}"),
            "provider": provider,
            "name": name,
            "color": color,
            "plan": plan.find(st(&d["auth"]["label"])).map_or("Connected",|s|s.as_str()),
            "checkedAt": checked,
            "windows": windows,
            "detected": true,
            "connected": !windows.is_empty()&&checked>now()-DAY,
            "resets": l["resetCredits"]["availableCount"].as_u64().unwrap_or_default(),
        }))
    })
    .collect()
}
fn usage(dir: &Path, roots: &[(String, String)]) -> Result<V> {
    let (_, path) = fs::read_dir(dir)?
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name();
            let n = name
                .to_str()?
                .strip_prefix("usage-scan-cache-v")?
                .strip_suffix(".json")?
                .parse::<u32>()
                .ok()?;
            Some((n, entry.path()))
        })
        .max_by_key(|r| r.0)
        .context("cache")?;
    let data = read(&path)?;
    let mut seen = HashMap::new();
    let after = now() - 15 * DAY;
    let mut index = 0u64;
    for (path, file) in data["files"].as_object().context("files")? {
        let provider = match st(&file["p"]) {
            "codex" => "chatgpt",
            p => p,
        };
        if !matches_re(r"^[A-Za-z][A-Za-z0-9-]{0,40}$", provider) {
            continue;
        }
        let folder = path
            .split_once(".claude/projects/")
            .and_then(|v| v.1.split('/').next())
            .unwrap_or_default();
        let project = roots
            .iter()
            .find(|(root, _)| folder.starts_with(root))
            .map_or("Other", |v| &v.1);
        for r in arr(&file["r"]) {
            let at = r[0].as_i64().unwrap_or_default();
            if at <= after {
                continue;
            }
            let n = [3, 5, 6].iter().fold(0u64, |sum, i| {
                sum.saturating_add(r[*i].as_u64().unwrap_or_default())
            });
            index += 1;
            let key = if r[8].is_null() {
                format!("row/{index}")
            } else {
                format!("{provider}:{}", r[8])
            };
            let value = seen.entry(key).or_insert((n, at, provider, project));
            if n < value.0 {
                *value = (n, at, provider, project)
            }
        }
    }
    let mut totals = json!({});
    let mut projects = HashMap::new();
    for (n, t, p, project) in seen.into_values() {
        let day = midnight(t).to_string();
        let target = &mut totals[day][p];
        *target = json!(target.as_u64().unwrap_or_default().saturating_add(n));
        let count = projects.entry(project).or_insert(0u64);
        *count = count.saturating_add(n);
    }
    let mut projects = projects
        .into_iter()
        .map(|(p, n)| json!({"project":p,"tokens":n}))
        .collect::<Vec<_>>();
    projects.sort_by_key(|v| std::cmp::Reverse(v["tokens"].as_u64()));
    Ok(json!({"totals":totals,"projects":projects}))
}
fn model_name(model: &str) -> String {
    let parts = model.split('-').collect::<Vec<_>>();
    let cap = |s: &str| {
        let mut chars = s.chars();
        chars
            .next()
            .map(|c| c.to_uppercase().collect::<String>() + chars.as_str())
            .unwrap_or_default()
    };
    match parts.as_slice() {
        ["claude", family, major, rest @ ..] => format!(
            "{} {major}{}",
            cap(family),
            rest.first()
                .filter(|s| s.len() <= 2 && s.parse::<u8>().is_ok())
                .map_or(String::new(), |s| format!(".{s}"))
        ),
        [p @ ("gpt" | "gemini"), version, rest @ ..] => format!(
            "{}{version}{}",
            if *p == "gpt" { "GPT-" } else { "Gemini " },
            rest.first()
                .map_or(String::new(), |s| format!(" {}", cap(s)))
        ),
        _ => model.into(),
    }
}
fn threads(dir: &Path, roots: &mut Vec<(String, String)>) -> Result<V> {
    let db = rusqlite::Connection::open_with_flags(
        dir.join("statev2.sqlite"),
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;
    let env = fs::read_to_string(dir.join("environment-id")).unwrap_or_default();
    let env = env.trim();
    let pending = crate::history::rows(
        &db,
        "SELECT thread_id FROM orchestration_v2_projection_runtime_requests WHERE status='pending'",
        [],
    )
    .unwrap_or_default()
    .into_iter()
    .map(|r| st(&r["thread_id"]).to_string())
    .collect::<HashSet<_>>();
    let projects = crate::history::rows(
        &db,
        "SELECT title,workspace_root AS root FROM projection_projects WHERE deleted_at IS NULL",
        [],
    )?;
    for p in &projects {
        let root = st(&p["root"]);
        if !root.is_empty() {
            roots.push((
                root.chars()
                    .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
                    .collect(),
                if root.ends_with(".t3/scratch") {
                    "Scratch".into()
                } else {
                    st(&p["title"]).into()
                },
            ))
        }
    }
    roots.sort_by_key(|v| std::cmp::Reverse(v.0.len()));
    let rows = crate::history::rows(&db, include_str!("threads.sql"), [])?;
    let mut started = json!({});
    let mut settled = 0;
    let mut items = vec![];
    let mut parents = HashSet::new();
    for r in rows {
        let id = st(&r["id"]);
        let meta = serde_json::from_str::<V>(st(&r["payload"])).unwrap_or_default();
        let parent = meta["lineage"]["parentThreadId"]
            .as_str()
            .filter(|s| *s != "None" && !s.is_empty());
        let created = stamp(st(&r["createdAt"]));
        if parent.is_none() {
            let day = midnight(created).to_string();
            started[&day] = json!(started[&day].as_u64().unwrap_or_default() + 1)
        }
        let done = match meta["settledOverride"].as_str() {
            None | Some("None") => !meta["settledAt"].is_null() && meta["settledAt"] != "None",
            Some(s) => s == "settled",
        };
        if done {
            if parent.is_none() {
                settled += 1
            }
            continue;
        }
        let running = matches!(
            st(&r["runStatus"]),
            "running" | "starting" | "queued" | "preparing"
        );
        let waiting = pending.contains(id);
        if parent.is_some() && !running && !waiting {
            continue;
        }
        let model = st(&meta["modelSelection"]["model"]);
        let instance = st(&meta["providerInstanceId"]);
        let provider = if matches_re("(?i)claude", instance) || model.starts_with("claude") {
            "claude"
        } else if matches_re("(?i)antigravity|gemini", instance) || model.starts_with("gemini") {
            "gemini"
        } else if matches_re("(?i)codex|openai", instance) || model.starts_with("gpt") {
            "chatgpt"
        } else if instance.is_empty() {
            "other"
        } else {
            instance
        };
        let mut item = json!({
            "id": format!("server:{id}"),
            "title": field(&r,"title","Untitled"),
            "project": if st(&r["root"]).ends_with(".t3/scratch"){"Scratch"}else{field(&r,"project","No project")},
            "provider": provider,
            "model": model_name(model),
            "status": if waiting{"waiting"}else if running{"running"}else{"finished"},
            "settled": false,
            "startedAt": created,
            "updatedAt": stamp(st(&r["updatedAt"])),
            "tokens": 0,
            "machine": "server",
        });
        if waiting {
            item["note"] = json!("Needs your answer")
        } else if r["runStatus"] == "failed" {
            item["note"] = json!("Last run failed")
        }
        if !env.is_empty() {
            item["url"] = json!(format!("https://app.t3.codes/threads/{env}/{id}"))
        }
        if let Some(pid) = parent {
            let pid = format!("server:{pid}");
            item["parentId"] = json!(pid);
            if running && !waiting {
                parents.insert(pid);
            }
        }
        items.push(item)
    }
    for t in &mut items {
        if t["status"] == "finished" && parents.contains(st(&t["id"])) {
            t["status"] = json!("running");
            remove(t, "note")
        }
    }
    Ok(json!({
        "threads": items,
        "settledTotal": settled,
        "startedToday": started[midnight(now()).to_string()].as_u64().unwrap_or_default(),
        "startedByDay": started,
        "codeAvailable": true,
    }))
}
fn local(root: &Path) -> V {
    let dir = root.join("userdata");
    let mut roots = vec![];
    let mut r = threads(&dir, &mut roots).unwrap_or_else(|_| {
        json!({
            "threads": [],
            "startedToday": 0,
            "settledTotal": 0,
            "startedByDay": {},
            "codeAvailable": false,
        })
    });
    merge(
        &mut r,
        json!({"limits":limits(root),"at":now(),"midnight":midnight(now())}),
    );
    if let Ok(v) = usage(&dir, &roots) {
        merge(&mut r, v)
    }
    r
}
pub fn load() -> Result<V> {
    if let Some(path) = env::var("LOGIOS_T3_REPORT").ok().filter(|p| !p.is_empty()) {
        return read(Path::new(&path));
    }
    Ok(local(Path::new(&env::var("LOGIOS_T3_DIR")?)))
}
pub async fn report() -> Result<()> {
    let path = env::var_os("LOGIOS_REPORT_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| {
            std::path::PathBuf::from(env::var_os("HOME").unwrap_or_default())
                .join(".config/logios/reports")
        });
    ensure!(path.is_absolute() && !path.starts_with(env::current_dir()?));
    use std::os::unix::fs::DirBuilderExt;
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(&path)?;
    let out = Store { home: path };
    let root = env::var_os("LOGIOS_T3_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| {
            std::path::PathBuf::from(env::var_os("HOME").unwrap_or_default()).join(".t3")
        });
    loop {
        let mut data = local(&root);
        if env::args().any(|s| s == "--tailscale") {
            match peers().await {
                Ok(list) => data["peers"] = list,
                Err(_) => data["tailnetError"] = json!(true),
            }
        }
        out.save("threads.json", &data)?;
        if !env::args().any(|s| s == "--watch") {
            return Ok(());
        }
        tokio::time::sleep(Duration::from_secs(60)).await;
    }
}

// Only run on explicit request from the report CLI. Never export raw peer records.
async fn peers() -> Result<V> {
    let mut command = tokio::process::Command::new("tailscale");
    command.args(["status", "--json"]).kill_on_drop(true);
    let output = tokio::time::timeout(Duration::from_secs(5), command.output()).await??;
    ensure!(output.status.success() && output.stdout.len() <= 8 * 1024 * 1024);
    let data: V = serde_json::from_slice(&output.stdout)?;
    let peers=vals(&data["Peer"]).map(|p|{
        let os=field(p,"OS","Unknown");
        let mut item=json!({
            "id":p["ID"],"name":field(p,"HostName","Device"),
            "ip":st(&p["TailscaleIPs"][0]),"os":os,"primary":false,
            "kind":if matches_re("(?i)android|ios",os){"phone"}else{"other"},
            "online":p["Online"]==true,
            "connection":if !st(&p["CurAddr"]).is_empty(){"direct"}else if !st(&p["Relay"]).is_empty(){"relay"}else{"idle"}
        });
        let at=stamp(st(&p["LastSeen"]));
        if at!=0{item["lastSeen"]=json!(at)}
        item
    }).collect();
    Ok(V::Array(peers))
}
