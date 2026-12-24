use super::*;
use services::{CATALOG, get, kind, read_json, request, validate_url};
fn text(v: &V) -> String {
    v.as_str().map_or_else(|| v.to_string(), String::from)
}
fn valid(n: &V) -> Result<i64> {
    let n = n.as_i64().context("id")?;
    ensure!(n > 0);
    Ok(n)
}
pub fn validate(id: &str, x: &V) -> Result<V> {
    let k = kind(id);
    let fields = arr(&CATALOG[k]["fields"]);
    let m = x.as_object().context("object")?;
    for (name, v) in m {
        if !(v.is_string() || v.is_number())
            || !(fields.iter().any(|f| f["key"] == *name)
                || matches!((k, name.as_str()), ("github", "url") | ("restic", "latest")))
        {
            return fail(400, "Unexpected field. Check the service settings.");
        }
    }
    let key = st(&x["secret"]);
    ensure!(key.len() <= 4096 && !key.chars().any(|c| c.is_whitespace() || c.is_control()));
    if !key.is_empty() && m.iter().any(|(n, v)| n != "secret" && st(v).contains(key)) {
        return fail(400, "Put the access token only in the credential field.");
    }
    if k == "enkrio" {
        ensure!(matches_re(r"^ekc_[A-Za-z0-9_-]{43}$", key));
        return Ok(
            json!({"url":"https://yhprjmcmrsvlptxevhxr.supabase.co/functions/v1/enkrio-mcp/mcp-key","secret":key}),
        );
    }
    if k == "restic" {
        let hours = if x["hours"].is_null() || x["hours"] == "" {
            36
        } else {
            text(&x["hours"]).parse::<i64>()?
        };
        ensure!((1..=8760).contains(&hours));
        let mut r = json!({"hours":hours});
        if !x["latest"].is_null() {
            let n = text(&x["latest"]).parse::<i64>()?;
            ensure!(n > 0 && n <= now() + 300000);
            r["latest"] = json!(n)
        }
        return Ok(r);
    }
    let repo = st(&x["repo"]).trim();
    if matches!(k, "github" | "gitea") {
        if !matches_re(r"^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$", repo)
            || repo.split('/').any(|s| matches!(s, "." | ".."))
        {
            return fail(400, "Use the repository name in owner/repository format.");
        }
        if k == "github" {
            return Ok(json!({"url":"https://api.github.com","repo":repo,"secret":key}));
        }
    }
    let u = validate_url(st(&x["url"]), id)?;
    let url = u.as_str().trim_end_matches('/');
    let mut s = json!({"url":url,"secret":key});
    match k {
        "custom" => {
            let name = st(&x["name"]).trim();
            let mode = field(x, "mode", "link");
            if name.is_empty() || name.chars().count() > 60 || name.chars().any(char::is_control) {
                return fail(400, "Enter a short, single-line name.");
            }
            let mut r = json!({"url":u.as_str(),"name":name,"mode":mode});
            if mode == "link" {
                ensure!(
                    ["secret", "endpoint", "fields", "auth"]
                        .iter()
                        .all(|n| st(&x[*n]).is_empty())
                );
                return Ok(r);
            }
            ensure!(matches!(mode, "json" | "health"));
            let endpoint = if st(&x["endpoint"]).is_empty() {
                u.clone()
            } else {
                validate_url(st(&x["endpoint"]), "custom")?
            };
            if u.origin() != endpoint.origin() {
                return fail(
                    400,
                    "The check URL must have the same origin as the service.",
                );
            }
            let auth = field(x, "auth", "none");
            ensure!(
                matches!(auth, "none" | "bearer" | "api-key" | "token")
                    && (auth == "none") == key.is_empty()
            );
            merge(
                &mut r,
                json!({"auth":auth,"secret":key,"endpoint":endpoint.as_str()}),
            );
            if mode == "json" {
                let lines = st(&x["fields"]).trim().lines().collect::<Vec<_>>();
                if !(1..=6).contains(&lines.len())
                    || lines.iter().any(|line| {
                        line.len() > 220
                            || !matches_re(
                                r"^[^=\x00-\x1f]{1,48}=\s*[\w-]+(?:\.[\w-]+){0,7}\s*$",
                                line,
                            )
                            || line.trim().starts_with('=')
                    })
                {
                    return fail(400, "Enter up to six lines like Running = stats.running.");
                }
                r["fields"] = json!(lines.join("\n"))
            }
            return Ok(r);
        }
        "kuma" => {
            let (base, slug) = url.rsplit_once("/status/").context("status")?;
            ensure!(matches_re(r"^[a-zA-Z0-9_-]+$", slug));
            s = json!({"url":base,"slug":slug})
        }
        "gitea" => s["repo"] = json!(repo),
        _ => {
            ensure!(u.path() == "/" && !key.is_empty());
            if k == "proxmox" {
                let token = st(&x["tokenId"]).trim();
                ensure!(matches_re(
                    r"^[a-zA-Z0-9_.-]+@[a-zA-Z0-9_.-]+![a-zA-Z0-9_.-]+$",
                    token
                ));
                s["tokenId"] = json!(token)
            }
            if k == "homeassistant" {
                let mut ids = Vec::new();
                for id in st(&x["entities"])
                    .split(|c: char| c.is_whitespace() || c == ',')
                    .filter(|s| !s.is_empty())
                {
                    ensure!(matches_re(r"^[a-z0-9_]{1,64}\.[a-z0-9_]{1,160}$", id));
                    if !ids.contains(&id) {
                        ids.push(id)
                    }
                }
                ensure!((1..=6).contains(&ids.len()));
                s["entities"] = json!(ids)
            }
        }
    }
    if services::installed(id).is_some_and(|(url, _)| s["url"] == url) {
        s["localApp"] = json!(true)
    }
    Ok(s)
}
pub fn target(id: &str, s: &V) -> V {
    let mut t = json!({});
    if s.is_null() {
        return t;
    }
    for f in arr(&CATALOG[kind(id)]["fields"]) {
        let k = st(&f["key"]);
        if f["type"] != "password" && !s[k].is_null() {
            t[k] = if s[k].is_array() {
                json!(arr(&s[k]).iter().map(st).collect::<Vec<_>>().join(", "))
            } else {
                s[k].clone()
            }
        }
    }
    if id == "kuma" {
        t["url"] = json!(format!("{}/status/{}", st(&s["url"]), st(&s["slug"])))
    }
    t
}

pub async fn discover(a: &App, x: &V) -> Result<Response> {
    ensure!(x.is_object());
    let mut x = x.clone();
    x["mode"] = json!("json");
    x["fields"] = json!("Sample = value");
    let s = validate("custom", &x)?;
    let data = get(a, "custom", &s, "").await.map_err(|_| {
        Problem(
            422,
            "Could not read JSON. Check your URL and credentials.".into(),
        )
    })?;
    fn walk(
        v: &V,
        secret: &str,
        key: String,
        depth: usize,
        budget: &mut usize,
        out: &mut Vec<String>,
    ) {
        if depth > 8 || key.len() > 160 || *budget == 0 || out.len() >= 40 {
            return;
        }
        *budget -= 1;
        if v.is_object() || v.is_array() {
            let members = v
                .as_object()
                .into_iter()
                .flatten()
                .map(|(k, v)| (k.clone(), v))
                .chain(arr(v).iter().enumerate().map(|(i, v)| (i.to_string(), v)));
            for (k, value) in members.take(500) {
                if *budget == 0 || out.len() >= 40 {
                    break;
                }
                if matches_re(r"^[A-Za-z0-9_-]{1,48}$", &k)
                    && !matches_re(
                        r"(?i)pass|secret|token|key|auth|cookie|credential|session|signature",
                        &k,
                    )
                    && (secret.is_empty() || !k.contains(secret))
                {
                    walk(
                        value,
                        secret,
                        if key.is_empty() {
                            k
                        } else {
                            format!("{key}.{k}")
                        },
                        depth + 1,
                        budget,
                        out,
                    )
                }
            }
        } else if !v.is_null()
            && depth > 0
            && !text(v).trim().is_empty()
            && (secret.is_empty() || !text(v).contains(secret))
        {
            out.push(key)
        }
    }
    let mut paths = Vec::new();
    walk(
        &data,
        st(&s["secret"]),
        String::new(),
        0,
        &mut 500,
        &mut paths,
    );
    if paths.is_empty() {
        return fail(
            422,
            "No simple fields found. Enter a path manually or choose a different endpoint.",
        );
    }
    reply(json!({"ok":true,"paths":paths}))
}
fn date(v: &V) -> Option<i64> {
    chrono::DateTime::parse_from_rfc3339(st(v))
        .ok()
        .map(|d| d.timestamp_millis())
}
fn count(n: usize, label: &str) -> String {
    format!(
        "{}{} {label}{}",
        n.min(5),
        if n > 5 { "+" } else { "" },
        if n == 1 { "" } else { "s" }
    )
}
async fn rpc(a: &App, s: &V, method: &str, version: &str, params: V, id: i32) -> Result<V> {
    let mut body = json!({"jsonrpc":"2.0","method":method,"params":params});
    if id > 0 {
        body["id"] = json!(id)
    }
    let mut r = request(a, "enkrio", s, "", true)?
        .header("Accept", "application/json, text/event-stream")
        .json(&body);
    if method != "initialize" {
        r = r.header("MCP-Protocol-Version", version)
    }
    let res = r.send().await?;
    ensure!(res.status().is_success());
    if id == 0 {
        return Ok(V::Null);
    }
    let v = read_json(res).await?;
    ensure!(
        v["id"] == id
            && v["jsonrpc"] == "2.0"
            && v["error"].is_null()
            && v["result"]["isError"] != true
    );
    Ok(v["result"].clone())
}
pub async fn panel(a: &App, id: &str, s: &V) -> Result<V> {
    let secret = st(&s["secret"]);
    let clean = |x: &V| -> Result<String> {
        let v = x.as_str().context("text")?.trim();
        ensure!(!v.is_empty() && (secret.is_empty() || !v.contains(secret)));
        Ok(cut(&v.replace(char::is_control, " "), 200))
    };
    let mut rows = Vec::new();
    let url = st(&s["url"]);
    let repo = st(&s["repo"]);
    let mut href = url.to_string();
    let mut partial = false;
    let mut incomplete = false;
    let mut shortcut = false;
    let detail = match kind(id) {
        "github" | "gitea" => {
            let (path, pr) = if id == "github" {
                (
                    format!(
                        "/repos/{repo}/pulls?state=open&sort=updated&direction=desc&per_page=6"
                    ),
                    format!("https://github.com/{repo}/pull"),
                )
            } else {
                (
                    format!("/api/v1/repos/{repo}/pulls?state=open&sort=recentupdate&limit=6"),
                    format!("{url}/{repo}/pulls"),
                )
            };
            href = if id == "github" {
                format!("{pr}s")
            } else {
                pr.clone()
            };
            let list = get(a, id, s, &path).await?;
            ensure!(list.is_array());
            for item in arr(&list).iter().take(5) {
                let n = valid(&item["number"])?;
                rows.push(json!({
                    "title": clean(&item["title"])?,
                    "note": format!("{repo} #{n}"),
                    "href": format!("{pr}/{n}"),
                    "value": if item["draft"]==true{"Draft"}else{"Open"},
                }))
            }
            count(arr(&list).len(), "open pull request")
        }
        "custom" => match st(&s["mode"]) {
            "link" => {
                shortcut = true;
                rows.push(json!({"title":"Open service","href":url,"value":"↗"}));
                "Shortcut".to_owned()
            }
            "health" => {
                ensure!(
                    request(a, id, s, "", false)?
                        .send()
                        .await?
                        .status()
                        .is_success()
                );
                rows.push(json!({"title":"HTTP check","value":"Online"}));
                "Healthy".to_owned()
            }
            _ => {
                let data = get(a, id, s, "").await?;
                for l in st(&s["fields"]).lines() {
                    let (title, path) = l.split_once('=').context("field")?;
                    let mut v = &data;
                    for key in path.trim().split('.') {
                        v = if v.is_array() {
                            v.get(key.parse::<usize>()?)
                        } else {
                            v.get(key)
                        }
                        .ok_or_else(|| {
                            Problem(422, "A JSON field was missing. Check the paths.".into())
                        })?
                    }
                    ensure!(v.is_string() || v.is_boolean() || v.is_number());
                    rows.push(json!({"title":title.trim(),"value":clean(&json!(text(v)))?}))
                }
                format!(
                    "{} live value{}",
                    rows.len(),
                    if rows.len() == 1 { "" } else { "s" }
                )
            }
        },
        "restic" => {
            let t = s["latest"].as_i64();
            let h = s["hours"].as_i64().context("hours")?;
            partial = t.is_none_or(|t| now() - t > h * 3600000);
            let value = if t.is_none() {
                "Waiting for report"
            } else if partial {
                "Overdue"
            } else {
                "On time"
            };
            rows.push(json!({"title":"Latest snapshot","at":t,"value":value,"warning":partial}));
            format!("{value} · {h}h limit")
        }
        "homeassistant" => {
            let entities = arr(&s["entities"]);
            let checks = join_all(
                entities
                    .iter()
                    .map(|e| async { get(a, id, s, &format!("/api/states/{}", st(e))).await }),
            )
            .await;
            for (e, v) in entities.iter().zip(checks) {
                if let Ok(mut item) = v
                    && item["entity_id"] == *e
                {
                    let mut value = clean(&item["state"])?;
                    let warn = matches!(value.as_str(), "unknown" | "unavailable");
                    let attr = &mut item["attributes"];
                    if !st(&attr["unit_of_measurement"]).trim().is_empty() {
                        value.push(' ');
                        value.push_str(&clean(&attr["unit_of_measurement"])?)
                    }
                    rows.push(json!({
                        "title": clean(attr.get("friendly_name").unwrap_or(e))?,
                        "value": value,
                        "warning": warn,
                    }))
                } else {
                    incomplete = true;
                    rows.push(json!({"title":e,"value":"Unavailable","warning":true}))
                }
            }
            ensure!(rows.iter().any(|r| r["value"] != "Unavailable"));
            let n = rows.iter().filter(|r| r["warning"] != true).count();
            partial = n < rows.len();
            format!("{n} of {} reporting", rows.len())
        }
        "vikunja" => {
            let v=get(a,id,s,"/api/v1/tasks?filter=done+%3D+false+%26%26+due_date+%3E+1970-01-01&sort_by=due_date&order_by=asc&per_page=6").await?;
            ensure!(v.is_array());
            let mut items = arr(&v)
                .iter()
                .filter(|x| x["done"] != true && date(&x["due_date"]).is_some_and(|d| d > 0))
                .collect::<Vec<_>>();
            items.sort_by_key(|x| date(&x["due_date"]));
            for item in items.iter().take(5) {
                rows.push(json!({
                    "title": clean(&item["title"])?,
                    "due": date(&item["due_date"]),
                    "href": format!("{url}/tasks/{}",valid(&item["id"])?),
                }))
            }
            count(items.len(), "scheduled task")
        }
        "proxmox" => {
            let data = get(a, id, s, "/api2/json/cluster/resources").await?;
            for (t, title, up) in [
                ("node", "Nodes", "online"),
                ("qemu", "Virtual machines", "running"),
                ("lxc", "Containers", "running"),
            ] {
                let group = arr(&data["data"])
                    .iter()
                    .filter(|x| x["type"] == t)
                    .collect::<Vec<_>>();
                if group.is_empty() {
                    continue;
                }
                let n = group.iter().filter(|x| x["status"] == up).count();
                let warn = t == "node" && n != group.len();
                partial |= warn;
                rows.push(json!({"title":title,"value":format!("{n} / {} {up}",group.len()),"warning":warn}));
            }
            ensure!(!rows.is_empty());
            format!("{} · {}", st(&rows[0]["title"]), st(&rows[0]["value"]))
        }
        "kuma" => {
            let slug = st(&s["slug"]);
            href = format!("{url}/status/{slug}");
            let data = get(a, id, s, &format!("/api/status-page/{slug}")).await?;
            let h = get(a, id, s, &format!("/api/status-page/heartbeat/{slug}")).await?;
            ensure!(data["publicGroupList"].is_array());
            for item in arr(&data["publicGroupList"])
                .iter()
                .flat_map(|x| arr(&x["monitorList"]))
            {
                let n = text(&item["id"]);
                let status = arr(&h["heartbeatList"][&n])
                    .last()
                    .and_then(|v| v["status"].as_u64())
                    .unwrap_or(4);
                let val = ["Down", "Up", "Pending", "Maintenance"]
                    .get(status as usize)
                    .unwrap_or(&"Unknown");
                let warning = !matches!(status, 1 | 3);
                partial |= warning;
                let mut row = json!({"title":clean(&item["name"])?,"value":val,"warning":warning});
                if let Some(rate) = h["uptimeList"][format!("{n}_24")].as_f64() {
                    row["note"] = json!(format!("{:.2}% · 24h", rate * 100.0))
                }
                rows.push(row);
            }
            let label = format!(
                "{} of {} monitors up",
                rows.iter().filter(|r| r["value"] == "Up").count(),
                rows.len()
            );
            rows.sort_by_key(|r| r["warning"] != true);
            rows.truncate(6);
            label
        }
        "enkrio" => {
            let v = "2025-06-18";
            let init = rpc(
                a,
                s,
                "initialize",
                v,
                json!({
                    "protocolVersion": v,
                    "capabilities": {},
                    "clientInfo": {"name":"Logios","version":"0.1.0"},
                }),
                1,
            )
            .await?;
            let ver = st(&init["protocolVersion"]);
            ensure!(matches!(ver, "2025-03-26" | "2025-06-18" | "2025-11-25"));
            rpc(a, s, "notifications/initialized", ver, json!({}), 0).await?;
            let reply = rpc(
                a,
                s,
                "tools/call",
                ver,
                json!({"name":"list_tasks","arguments":{"completed":false,"limit":100}}),
                2,
            )
            .await?;
            let data = if reply["structuredContent"].is_object() {
                reply["structuredContent"].clone()
            } else {
                serde_json::from_str(st(&arr(&reply["content"])
                    .iter()
                    .find(|c| c["type"] == "text")
                    .context("tasks")?["text"]))?
            };
            let mut list = data["items"]
                .as_array()
                .context("tasks")?
                .iter()
                .filter(|x| x["completed"] == false && x["archived"] != true)
                .collect::<Vec<_>>();
            list.sort_by_key(|t| {
                (
                    date(&t["legacy_due_at"]).unwrap_or(i64::MAX),
                    std::cmp::Reverse(date(&t["last_modified"])),
                )
            });
            for t in list.iter().take(5) {
                let mut row = json!({"title":clean(&t["name"])?});
                if let Some(due) = date(&t["legacy_due_at"]) {
                    row["due"] = json!(due)
                }
                let steps = arr(&t["steps"]);
                if !steps.is_empty() {
                    row["note"] = json!(format!(
                        "{} of {} steps",
                        steps.iter().filter(|step| step["done"] == true).count(),
                        steps.len()
                    ))
                }
                rows.push(row);
            }
            format!(
                "{}{} open task{}",
                list.len(),
                if data["next_cursor"].is_null() {
                    ""
                } else {
                    "+"
                },
                if list.len() == 1 { "" } else { "s" }
            )
        }
        _ => bail!("unknown service"),
    };
    let mut panel = json!({"rows":rows});
    if !href.is_empty() && id != "enkrio" {
        panel["href"] = json!(href)
    }
    Ok(
        json!({"panel":panel,"detail":detail,"partial":partial,"shortcut":shortcut,"incomplete":incomplete}),
    )
}
