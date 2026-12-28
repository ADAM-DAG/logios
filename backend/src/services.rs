use super::*;
pub static CATALOG: LazyLock<V> = LazyLock::new(|| {
    let mut m = json!({});
    for (id, name, detail, path) in [
        (
            "hermes",
            "Hermes",
            "Use your agent and its provider",
            "/v1/models",
        ),
        ("ollama", "Ollama", "Local language models", "/api/tags"),
        (
            "compatible",
            "OpenAI-compatible",
            "LM Studio, llama.cpp or a hosted API",
            "/models",
        ),
        ("n8n", "n8n", "Workflow automation", "/healthz"),
        ("speech", "Dictation", "Speech to text", "/health"),
        (
            "mail",
            "Mail",
            "Connect Gmail, Hostinger Mail or other IMAP inboxes",
            "",
        ),
    ] {
        m[id] = json!({"name":name,"detail":detail,"path":path});
    }
    merge(
        &mut m,
        serde_json::from_str(include_str!("../../server/catalog.json")).unwrap(),
    );
    m
});
pub fn custom(id: &str) -> bool {
    matches_re(r"^custom-[a-z0-9][a-z0-9-]{0,47}$", id)
}
pub fn kind(id: &str) -> &str {
    if custom(id) { "custom" } else { id }
}
pub fn card(id: &str) -> bool {
    CATALOG[kind(id)]["fields"].is_array()
}
pub fn profile(id: &str) -> bool {
    env::var("LOGIOS_SERVICES")
        .unwrap_or_default()
        .split(',')
        .any(|v| v == id)
}
pub fn managed(id: &str) -> V {
    match id {
        "hermes" if profile("hermes") => {
            json!({"url":"http://hermes-provider:8642","secret":env::var("HERMES_KEY").ok()})
        }
        "hermes" if profile("ai") => {
            json!({"url":"http://hermes:8642","secret":env::var("HERMES_KEY").ok()})
        }
        "ollama" if profile("ai") => json!({"url":"http://ollama:11434"}),
        "speech" if profile("voice") => {
            json!({"url":"http://speech:8000","secret":env::var("SPEECH_KEY").ok()})
        }
        "n8n" if profile("automation") => json!({"url":"http://n8n:5678"}),
        _ => V::Null,
    }
}
pub fn installed(id: &str) -> Option<(String, String)> {
    if !profile(id) {
        return None;
    }
    let internal = match id {
        "gitea" => 3000,
        "vikunja" => 3456,
        "homeassistant" => 8123,
        "kuma" => 3001,
        _ => return None,
    };
    let port: u16 = env::var(format!("LOGIOS_{}_PORT", id.to_ascii_uppercase()))
        .ok()?
        .parse()
        .ok()?;
    (port >= 1024).then(|| {
        (
            format!("http://{id}-{port}.localhost:{port}"),
            format!("http://{id}:{internal}"),
        )
    })
}
pub fn config(d: &V, id: &str) -> V {
    if d["plugins"][id].is_object() {
        d["plugins"][id].clone()
    } else {
        managed(id)
    }
}
pub fn validate_url(raw: &str, id: &str) -> Result<Url> {
    let u = Url::parse(raw).map_err(|_| Problem(400, "Enter a full HTTPS URL.".into()))?;
    let local = matches!(u.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
        || (matches!(id, "ollama" | "hermes" | "compatible")
            && u.host_str() == Some("host.docker.internal"))
        || installed(id).is_some_and(|(base, _)| {
            u.origin().ascii_serialization() == base
                && (u.path() == "/"
                    || id == "kuma" && matches_re(r"^/status/[a-zA-Z0-9_-]+/?$", u.path()))
        });
    if !u.username().is_empty()
        || u.password().is_some()
        || u.query().is_some()
        || u.fragment().is_some()
        || u.as_str().len() > 2048
        || !(u.scheme() == "https" || local && u.scheme() == "http")
    {
        return fail(
            400,
            "Use HTTPS without embedded credentials, query parameters or fragments.",
        );
    }
    Ok(u)
}
pub fn request(
    a: &App,
    id: &str,
    s: &V,
    path: &str,
    post: bool,
) -> Result<reqwest::RequestBuilder> {
    let base = if s["localApp"] == true {
        let (url, internal) = installed(id).context("Service stopped")?;
        ensure!(s["url"] == url);
        internal
    } else {
        field(s, "endpoint", st(&s["url"])).to_owned()
    };
    let url = base + path;
    // The Rust test runner has no access to real service endpoints.
    #[cfg(test)]
    let url = crate::tests::provider_url(&url)?;
    let mut r = if post {
        a.http.post(url)
    } else {
        a.http.get(url)
    }
    .header("User-Agent", "Logios")
    .header("Accept", "application/json");
    let secret = st(&s["secret"]);
    if !secret.is_empty() {
        r = match id {
            "n8n" => r.header("X-N8N-API-KEY", secret),
            "proxmox" => r.header(
                "Authorization",
                format!("PVEAPIToken={}={secret}", st(&s["tokenId"])),
            ),
            _ if s["auth"] == "api-key" => r.header("X-API-Key", secret),
            _ if id == "gitea" || s["auth"] == "token" => {
                r.header("Authorization", format!("token {secret}"))
            }
            _ => r.bearer_auth(secret),
        }
    }
    Ok(r)
}
pub async fn read_json(mut res: reqwest::Response) -> Result<V> {
    if !res.status().is_success() {
        return fail(
            422,
            match res.status().as_u16() {
                429 => "Request limit reached. Try again later.",
                401 | 403 => "Check the access token and its read permissions.",
                _ => "Check the server address and API path.",
            },
        );
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await? {
        if bytes.len() + chunk.len() > 2097152 {
            return fail(422, "The service returned too much data.");
        }
        bytes.extend_from_slice(&chunk)
    }
    Ok(serde_json::from_slice(&bytes)?)
}
pub async fn get(a: &App, id: &str, s: &V, path: &str) -> Result<V> {
    read_json(request(a, id, s, path, false)?.send().await?).await
}
async fn probe(a: &App, id: &str, s: &V) -> Result<V> {
    if card(id) {
        return cards::panel(a, id, s).await;
    }
    let res = request(a, id, s, st(&CATALOG[id]["path"]), false)?
        .send()
        .await?;
    if !res.status().is_success() {
        return fail(
            422,
            match (id, res.status().as_u16()) {
                ("hermes", 401 | 403) => {
                    "Hermes rejected the API server key. Check API_SERVER_KEY in the gateway profile."
                }
                (_, 401 | 403) => "Access denied. Check the API key and its permissions.",
                ("hermes", 404) => "Enable the Hermes API server and use its address without /v1.",
                (_, 429) => "Request limit reached. Try again later.",
                _ => "Check the server address and API path.",
            },
        );
    }
    if matches!(id, "hermes" | "compatible" | "ollama") {
        let data = read_json(res).await?;
        let (key, name) = if id == "ollama" {
            ("models", "name")
        } else {
            ("data", "id")
        };
        let secret = st(&s["secret"]);
        let mut models = vec![];
        for m in data[key].as_array().context("missing models")? {
            let n = st(&m[name]);
            if !n.is_empty()
                && n.len() <= 256
                && !n.chars().any(|c| c.is_control() || c.is_whitespace())
                && (secret.is_empty() || !n.contains(secret))
                && !models.contains(&n)
            {
                models.push(n)
            }
        }
        if models.is_empty() && id != "ollama" {
            return fail(
                422,
                "No models found. Configure a model on the server and try again.",
            );
        }
        let detail = match (id, models.len()) {
            ("hermes", 1) => "Gateway reachable".into(),
            ("hermes", n) => format!("Gateway reachable + {} routes", n - 1),
            (_, 0) => "No models installed".into(),
            (_, n) if n > 3 => format!("{n} models available"),
            _ => models.join(", "),
        };
        return Ok(json!({"models":models,"detail":detail}));
    }
    if id == "n8n" {
        if st(&s["secret"]).is_empty() {
            return Ok(json!({"needsKey":true,"detail":"Editor reachable · API key missing"}));
        }
        let data = get(a, id, s, "/api/v1/workflows?limit=100").await?;
        return Ok(
            json!({"detail":format!("{} active workflows",data["data"].as_array().context("missing workflows")?.iter().filter(|w|w["active"]==true).count())}),
        );
    }
    Ok(json!({}))
}
pub async fn inspect(a: &App, d: &V, id: &str, s: &V, fresh: bool) -> V {
    let entry = &CATALOG[kind(id)];
    let mut info = json!({
        "id": id,
        "name": if custom(id){&s["name"]}else{&entry["name"]},
        "detail": entry["detail"],
        "managed": managed(id).is_object()&&d["plugins"][id].is_null(),
        "status": "unknown",
    });
    if id == "speech" {
        info["docker"] = json!(env::var_os("LOGIOS_SERVICES").is_some());
        info["bundled"] = json!(profile("voice"));
    }
    if let Some((url, _)) = installed(id) {
        info["installed"] = json!({"url":url});
        if s["localApp"] == true && s["url"] == url {
            info["launchUrl"] = json!(url)
        }
    } else if s["localApp"] == true {
        merge(
            &mut info,
            json!({"paused":true,"detail":"Stopped in setup. Select the app again to resume checks."}),
        );
        return info;
    }
    if id == "restic" && profile("restic") {
        info["installed"] = a
            .disk
            .read("stack-backup")
            .ok()
            .filter(V::is_object)
            .or_else(|| a.disk.read("dashboard-backup").ok().filter(V::is_object))
            .unwrap_or(json!({}));
    }
    if id == "mail" {
        return mail_info(mail::collect(a, d).await.0);
    }
    if !s.is_object() {
        return info;
    }
    let start = now();
    let key = hash(format!("{id}:{s}"));
    if card(id)
        && !fresh
        && let Some((until, v)) = a.cache.lock().await.get(&key)
        && *until > start
    {
        return v.clone();
    }
    let check = tokio::time::timeout(
        Duration::from_millis(if id == "enkrio" { 12000 } else { 4500 }),
        probe(a, id, s),
    )
    .await;
    match check {
        Ok(Ok(v)) => {
            if id == "hermes" && v["models"][0] == "hermes-agent" {
                info["picker"] = hermes::picker(a, s, arr(&v["models"]), fresh).await;
            }
            merge(&mut info, v);
            info["status"] = json!("up");
            info["latencyMs"] = json!(now() - start)
        }
        err => {
            info["status"] = json!("down");
            if card(id) || matches!(id, "hermes" | "ollama" | "compatible" | "speech" | "n8n") {
                let fallback = match id {
                    "hermes" => {
                        "Check that the Hermes gateway and API server are running on the selected address."
                    }
                    "ollama" => "Open Ollama, check its server address and try again.",
                    "compatible" => "Start the API server and check its base URL, including /v1.",
                    _ => "Check the server address and connection.",
                };
                info["detail"] = json!(
                    err.ok()
                        .and_then(Result::err)
                        .and_then(|e| e.downcast::<Problem>().ok())
                        .map_or_else(|| fallback.to_string(), |e| e.1)
                );
            }
        }
    }
    if card(id) {
        info["checkedAt"] = json!(now());
        let mut c = a.cache.lock().await;
        c.retain(|_, (expiry, _)| *expiry > now());
        if c.len() < 128 {
            c.insert(
                key,
                (
                    now()
                        + if matches!(id, "github" | "enkrio") {
                            120000
                        } else {
                            20000
                        },
                    info.clone(),
                ),
            );
        }
    }
    info
}
fn mail_info(boxes: Vec<V>) -> V {
    let entry = &CATALOG["mail"];
    let mut info = json!({"id":"mail","name":entry["name"],"detail":entry["detail"],"managed":false,"status":"unknown"});
    let n = boxes.iter().filter(|b| b["online"] == true).count();
    if !boxes.is_empty() {
        info["status"] = json!(if n == 0 { "down" } else { "up" });
        info["detail"] = json!(format!("{n} of {} inboxes online", boxes.len()));
        info["partial"] = json!(n > 0 && n < boxes.len());
    }
    info["mailboxes"] = json!(boxes);
    info
}

pub async fn all(a: &App, d: &V, fresh: bool) -> Vec<V> {
    with_inbox(a, d, fresh).await.0
}

// Every snapshot needs both the connection state and the list. Collect them
// together so they describe the same page, even across a cache expiry.
pub async fn with_inbox(a: &App, d: &V, fresh: bool) -> (Vec<V>, Vec<V>) {
    let ids = CATALOG.as_object().unwrap().keys().chain(
        d["plugins"]
            .as_object()
            .unwrap()
            .keys()
            .filter(|k| custom(k)),
    );
    let checks = join_all(
        ids.filter(|id| id.as_str() != "mail")
            .map(|id| async move { inspect(a, d, id, &config(d, id), fresh).await }),
    );
    let (mut services, (boxes, rows)) = tokio::join!(checks, mail::collect(a, d));
    let index = CATALOG
        .as_object()
        .unwrap()
        .keys()
        .position(|k| k == "mail")
        .unwrap();
    services.insert(index, mail_info(boxes));
    (services, rows)
}
pub fn public(s: &V) -> V {
    let mut v = s.clone();
    for k in ["models", "picker", "panel", "incomplete"] {
        remove(&mut v, k)
    }
    v
}
fn validate(id: &str, v: &V) -> Result<V> {
    if card(id) {
        return cards::validate(id, v);
    }
    let secret = st(&v["secret"]);
    if secret.len() > 8192
        || secret.chars().any(char::is_control)
        || (!secret.is_empty() && st(&v["url"]).contains(secret))
    {
        return fail(422, "Enter a valid API key separately from the URL.");
    }
    if id == "n8n" && v["url"].is_null() && managed(id).is_object() {
        if secret.trim().is_empty() {
            return fail(422, "Enter the API key from your n8n editor.");
        }
        let mut s = managed(id);
        s["secret"] = json!(secret);
        return Ok(s);
    }
    let mut u = validate_url(st(&v["url"]), id)?;
    if id == "hermes" {
        // Hermes documents an OpenAI base ending in /v1. Logios adds /v1
        // itself, so accept either form without changing the origin.
        if let Some(base) = u.path().trim_end_matches('/').strip_suffix("/v1") {
            let path = base.to_owned();
            u.set_path(&path);
        }
    }
    ensure!(
        id == "compatible"
            || u.path() == "/"
            || id == "hermes" && matches_re(r"^/p/[a-zA-Z0-9_-]+/?$", u.path())
    );
    let mut url = u.as_str().trim_end_matches('/').to_owned();
    if id == "compatible" && u.path() == "/" {
        url.push_str("/v1")
    }
    Ok(json!({"url":url,"secret":secret}))
}

async fn transcribe(a: &App, s: &V, ct: &str, body: Bytes) -> Result<String> {
    ensure!(ct.starts_with("multipart/form-data;"));
    let res = request(a, "speech", s, "/v1/audio/transcriptions", true)?
        .timeout(Duration::from_secs(240))
        .header("Content-Type", ct)
        .body(body)
        .send()
        .await?;
    let data = read_json(res).await?;
    let text = st(&data["text"]);
    if !text.chars().any(char::is_alphanumeric) {
        return fail(
            422,
            "No speech detected. Check your microphone and try again.",
        );
    }
    Ok(text.to_owned())
}

// The native client sends provider and content type followed by raw multipart
// bytes over stdin. Credentials stay in the dashboard profile.
pub async fn dictation(a: &App, command: &str) -> Result<()> {
    let settings = config(&a.data(), "speech");
    let url = st(&settings["url"]);
    ensure!(!url.is_empty());
    if command == "speech-provider" {
        println!("{}", json!({"url":url}));
        return Ok(());
    }
    let mut raw = vec![];
    std::io::stdin().take(10_000_001).read_to_end(&mut raw)?;
    ensure!(raw.len() <= 10_000_000);
    let mut fields = raw.splitn(3, |b| *b == b'\n');
    ensure!(fields.next() == Some(url.as_bytes()));
    let ct = std::str::from_utf8(fields.next().context("missing content type")?)?;
    ensure!(matches_re(
        r"^multipart/form-data; boundary=[A-Za-z0-9-]{1,70}$",
        ct
    ));
    let payload = fields.next().context("missing audio")?;
    let text = transcribe(a, &settings, ct, Bytes::copy_from_slice(payload)).await?;
    println!("{}", json!({"text":text}));
    Ok(())
}

async fn put(a: &App, i: &Input, name: &str) -> Result<Response> {
    let input = &i.data;
    let id = if name == "custom" {
        format!("custom-{}", uid())
    } else {
        name.to_owned()
    };
    let id = id.as_str();
    if CATALOG[kind(id)].is_null() {
        return missing();
    }
    let replace = i.q("replace");
    let test = i.q("test") == "1";
    ensure!(!(test || !replace.is_empty()) || card(id));
    let d = a.data();
    let old = config(&d, id);
    if !replace.is_empty()
        && (!card(replace) || !config(&d, replace).is_object() || old.is_object())
    {
        return fail(
            409,
            "Choose an unused service and an existing connection to replace.",
        );
    }
    if id == "mail" {
        return mail::connect(a, input).await.map_err(|error| {
            if error.is::<Problem>() {
                return error;
            }
            Problem(
                422,
                "Mail connection failed. Check IMAP, SMTP and your app password.".into(),
            )
            .into()
        });
    }
    let mut s = validate(id, input)?;
    if id == "restic" {
        if old["latest"].as_i64() > s["latest"].as_i64() {
            s["latest"] = old["latest"].clone()
        }
        ensure!(replace.is_empty() || s["latest"].is_i64())
    }
    let check = inspect(a, &d, id, &s, true).await;
    if check["incomplete"] == true {
        return fail(
            422,
            "One or more entities could not be read. Check each ID and try again.",
        );
    }
    if check["status"] != "up" {
        return fail(422, st(&check["detail"]));
    }
    if !test {
        a.edit(|curr| {
            if config(curr, id) != old || config(curr, replace) != config(&d, replace) {
                return fail(409, "Connection changed. Refresh and retry.");
            }
            if custom(id)
                && old.is_null()
                && !custom(replace)
                && curr["plugins"]
                    .as_object()
                    .unwrap()
                    .keys()
                    .filter(|k| custom(k))
                    .count()
                    >= 24
            {
                return fail(409, "Up to 24 custom services are supported.");
            }
            if !replace.is_empty() {
                remove(&mut curr["plugins"], replace);
                if let Some(hidden) = curr["hiddenCards"].as_array_mut() {
                    for x in hidden {
                        if *x == replace {
                            *x = json!(id)
                        }
                    }
                }
            }
            if old["secret"] != s["secret"] || old["url"] != s["url"] {
                chat::reset_routes(curr, id)
            }
            curr["plugins"][id] = s;
            Ok(())
        })?;
    }
    reply(json!({"ok":true,"id":if test{name}else{id},"partial":check["partial"]==true}))
}
pub async fn api(a: &App, i: &Input, p: &[&str]) -> Result<Response> {
    let v = &i.data;
    let d = a.data();
    match (i.method.as_str(), p) {
        ("GET", ["services", "speech"]) => {
            // Checking dictation must not probe unrelated inboxes or providers.
            let service = inspect(a, &d, "speech", &config(&d, "speech"), true).await;
            reply(public(&service))
        }
        ("GET", ["services"]) => {
            if d["ready"] == true && i.q("startup") == "1" {
                return reply(json!({"ready":true}));
            }
            let list = all(a, &d, i.q("fresh") == "1").await;
            let mut cards = Vec::new();
            let mut services = Vec::new();
            for item in &list {
                let id = st(&item["id"]);
                let mut row = public(item);
                if card(id) {
                    let s = config(&d, id);
                    row["form"] = CATALOG[kind(id)].clone();
                    row["target"] = cards::target(id, &s);
                    if s.is_object() {
                        cards.push(json!({
                            "id": id,
                            "name": row["name"],
                            "visible": !arr(&d["hiddenCards"]).contains(&row["id"]),
                        }));
                    }
                }
                services.push(row);
            }
            let mut pref = overview::preferences(a, &d);
            pref["cards"] = json!(cards);
            let board = a.clone();
            pref["history"] = tokio::task::spawn_blocking(move || history::summary(&board))
                .await?
                .unwrap_or_default();
            reply(
                json!({"ready":d["ready"]==true,"preferences":pref,"services":services,"ai":chatgpt::options(a,&d,&list)}),
            )
        }
        ("POST", ["services", "discover"]) => cards::discover(a, v).await,
        ("PUT", ["services", id]) => put(a, i, id).await,
        ("DELETE", ["services", id]) => {
            if CATALOG[kind(id)].is_null() {
                return missing();
            }
            if *id == "mail" {
                return fail(400, "Choose a specific mailbox");
            }
            a.edit(|d| {
                chat::reset_routes(d, id);
                remove(&mut d["plugins"], id);
                if let Some(hidden) = d["hiddenCards"].as_array_mut() {
                    hidden.retain(|k| k != *id)
                }
                Ok(())
            })?;
            ok()
        }
        ("PUT", ["home", "connections", id]) => {
            if !card(id) || config(&d, id).is_null() {
                return missing();
            }
            let visible = v["visible"].as_bool().context("visibility")?;
            a.edit(|d| {
                let mut hidden = arr(&d["hiddenCards"]).to_vec();
                hidden.retain(|k| k != *id);
                if !visible {
                    hidden.push(json!(id))
                }
                d["hiddenCards"] = json!(hidden);
                Ok(())
            })?;
            ok()
        }
        ("PUT", ["reports", "restic"]) => {
            let t = v["latest"].as_i64().unwrap_or_default();
            ensure!(t > 0 && t <= now() + 300000);
            a.edit(|d| {
                let s = &mut d["plugins"]["restic"];
                if !s.is_object() || t < s["latest"].as_i64().unwrap_or_default() {
                    return fail(409, "Add Restic and report a newer snapshot.");
                }
                s["latest"] = json!(t);
                Ok(())
            })?;
            ok()
        }
        ("POST", ["transcribe"] | ["transcribe", "whisper"]) => {
            // Mac shortcuts opted into this host's Whisper. A replacement
            // provider must never receive those recordings.
            if p.len() == 2 && !d["plugins"]["speech"].is_null() {
                return fail(409, "The dashboard speech provider changed.");
            }
            let s = config(&d, "speech");
            if s.is_null() {
                return fail(409, "Connect dictation first");
            }
            let ct = header(&i.h, "content-type");
            let text = transcribe(a, &s, ct, i.body.clone()).await?;
            reply(json!({"text":text}))
        }
        _ => missing(),
    }
}
