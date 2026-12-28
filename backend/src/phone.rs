// A separate listener for the native app. The dashboard never accepts these
// credentials and the phone listener never accepts dashboard credentials.
use super::*;

const FILE: &str = "phone.json";

pub fn host() -> Result<String> {
    let host = env::var("LOGIOS_PHONE_HOST")?;
    ensure!(matches_re(r"^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net:8444$", &host));
    Ok(host)
}

pub fn manage(disk: &Store, cmd: &str) -> Result<()> {
    let _guard = disk.lock("auth.lock")?;
    if cmd == "phone-revoke" {
        return disk.save(FILE, &V::Null);
    }
    let origin = format!("https://{}", host()?);
    let code = random();
    let expires = now() + 120_000;
    let mut state = disk.read(FILE)?;
    state["pending"] = json!(sign(&disk.owner()?, &format!("pair:{code}")));
    state["expires"] = json!(expires);
    disk.save(FILE, &state)?;
    println!(
        "{}",
        json!({"origin":origin, "code":code, "expires":expires})
    );
    Ok(())
}

async fn claim(disk: &Store, body: Body) -> Result<Response> {
    let bytes = tokio::time::timeout(Duration::from_secs(5), to_bytes(body, 1024)).await??;
    let data: V = serde_json::from_slice(&bytes)?;
    let code = st(&data["code"]);
    let _guard = disk.lock("auth.lock")?;
    let state = disk.read(FILE)?;
    let owner = disk.owner()?;
    if !hex_id(code, 64)
        || state["expires"].as_i64().unwrap_or_default() <= now()
        || !equals(
            st(&state["pending"]),
            &sign(&owner, &format!("pair:{code}")),
        )
    {
        return fail(401, "Request a new code on your Mac");
    }
    // Consume the invitation and replace the previous phone in one write.
    let token = random();
    disk.save(
        FILE,
        &json!({
            "active":sign(&owner, &format!("phone:{token}")),
            "push":sign(&owner, &format!("push:phone-{}", hash(&token)))
        }),
    )?;
    reply(json!({"token":token}))
}

// Keep the app's periodic refresh limited to the fields it actually displays.
// Message bodies are fetched on demand. New web fields stay private by default.
pub fn fields(value: &V, names: &[&str]) -> V {
    let mut out = json!({});
    for &k in names {
        if let Some(item) = value.get(k) {
            out[k] = item.clone();
        }
    }
    out
}

// Reporter files can have a different version from the dashboard. Select
// display fields explicitly, including within each nested collection.
fn summary(row: &V, names: &[&str]) -> V {
    let mut out = json!({});
    for &key in names {
        if let Some(value) = row.get(key).filter(|v| !v.is_array() && !v.is_object()) {
            out[key] = value.clone();
        }
    }
    out
}

fn rows(list: &V, names: &[&str]) -> V {
    V::Array(
        arr(list)
            .iter()
            .filter(|v| v.is_object())
            .map(|r| summary(r, names))
            .collect(),
    )
}

pub fn model_list(options: &V) -> V {
    // Credentials, plan details and unrelated routing decisions stay on the dashboard.
    let mut out = fields(options, &["provider", "current", "efforts"]);
    out["models"] = rows(&options["models"], &["id", "label"]);
    out["routes"] = summary(&options["routes"], &["vision"]);
    out
}

pub fn limit_report(code: &mut V) {
    code["threads"] = rows(
        &code["threads"],
        &[
            "id",
            "title",
            "project",
            "provider",
            "model",
            "status",
            "settled",
            "startedAt",
            "updatedAt",
            "note",
            "pr",
            "parentId",
            "tokens",
            "machine",
            "url",
        ],
    );
    code["projects"] = rows(&code["projects"], &["project", "tokens", "cost"]);
    for key in ["startedToday", "settledTotal"] {
        code[key] = json!(code[key].as_u64().unwrap_or_default());
    }
    for day in code["usage"].as_array_mut().into_iter().flatten() {
        day["threadsStarted"] = json!(day["threadsStarted"].as_u64().unwrap_or_default());
        if let Some(tokens) = day["tokens"].as_object_mut() {
            tokens.retain(|id, n| n.is_number() && matches_re(r"^[A-Za-z][A-Za-z0-9-]{0,40}$", id));
        } else {
            day["tokens"] = json!({});
        }
    }
    // The first row is built locally from the selected service health fields.
    for peer in code["machines"]
        .as_array_mut()
        .into_iter()
        .flatten()
        .skip(1)
    {
        *peer = summary(
            peer,
            &[
                "id",
                "name",
                "ip",
                "os",
                "primary",
                "kind",
                "online",
                "lastSeen",
                "connection",
            ],
        );
    }
    for sub in code["subscriptions"].as_array_mut().into_iter().flatten() {
        let mut out = summary(
            sub,
            &[
                "id",
                "provider",
                "name",
                "plan",
                "color",
                "price",
                "renewsAt",
                "paused",
                "connected",
                "detected",
                "checkedAt",
                "resets",
                "apiCost",
            ],
        );
        out["windows"] = rows(
            &sub["windows"],
            &["id", "label", "hours", "used", "resetsAt"],
        );
        *sub = out;
    }
    for group in code["handled"].as_array_mut().into_iter().flatten() {
        remove(group, "entries");
    }
    code["feed"] = rows(&code["feed"], &["id", "at", "title", "text"]);
    if code["digest"].is_object() {
        let mut digest = summary(&code["digest"], &["at", "headline", "rest"]);
        digest["items"] = rows(
            &code["digest"]["items"],
            &[
                "id", "title", "why", "kind", "due", "from", "project", "url",
            ],
        );
        code["digest"] = digest;
    } else {
        code["digest"] = V::Null;
    }
}

pub fn mail_summary(row: &V) -> V {
    let mut out = summary(
        row,
        &[
            "id",
            "from",
            "address",
            "service",
            "subject",
            "receivedAt",
            "summary",
            "bucket",
            "state",
            "account",
            "mailbox",
            "project",
            "count",
            "bulk",
        ],
    );
    if row["tag"].is_object() {
        out["tag"] = summary(&row["tag"], &["label", "tone"]);
    }
    out
}

pub fn draft(d: &V) -> V {
    let mut value = fields(
        d,
        &[
            "id",
            "conversation",
            "kind",
            "account",
            "to",
            "toName",
            "service",
            "cc",
            "bcc",
            "from",
            "mailbox",
            "project",
            "subject",
            "text",
            "base",
            "at",
            "by",
        ],
    );
    // Keep the Mac-only indicators, never the editor document, HTML or file handles.
    if d["attachments"] == true || !arr(&d["files"]).is_empty() {
        value["attachments"] = json!(true);
    }
    if d["doc"].is_object() || d["formatting"].is_string() || !st(&d["html"]).is_empty() {
        value["formatting"] = json!("rich");
    }
    value
}

pub fn active(disk: &Store, session: &str) -> Result<bool> {
    if !session.starts_with("phone-") {
        return Ok(false);
    }
    let state = disk.read(FILE)?;
    Ok(equals(
        st(&state["push"]),
        &sign(&disk.owner()?, &format!("push:{session}")),
    ))
}

fn allowed(method: &str, path: &str) -> bool {
    match method {
        "GET" => matches_re(
            r"^/api/(snapshot|drafts(/[\w-]+)?|mail/(workspace|[a-f0-9]{32})|chat/(models|runs/[\w-]+)|widgets(/[\w-]+/(page|image))?)$",
            path,
        ),
        "POST" => matches_re(
            r"^/api/(mail/(device|status|groups|label|new|[a-f0-9]{32}/(write|brief|draft)|drafts/[\w-]+(/write)?)|chat(/runs/[\w-]+/(stop|activity))?|push/(widgets/)?register|widgets/ask|digest)$",
            path,
        ),
        "PUT" => matches!(path, "/api/subscriptions" | "/api/home/widgets"),
        "DELETE" => matches_re(r"^/api/widgets/[\w-]+$", path),
        _ => false,
    }
}

pub async fn check(disk: &Store, req: &mut Request) -> Result<Option<Response>> {
    let h = req.headers();
    if header(h, "host") != host()?
        || h.contains_key(hdr::ORIGIN)
        || h.contains_key(hdr::COOKIE)
        || h.contains_key("sec-fetch-site")
    {
        return fail(403, "Native app only");
    }
    let path = req.uri().path();
    let method = req.method().as_str();
    if method == "POST" && path == "/api/phone/claim" {
        return claim(disk, std::mem::take(req.body_mut())).await.map(Some);
    }
    if !allowed(method, path) {
        return missing();
    }
    let token = header(h, "authorization")
        .strip_prefix("Bearer ")
        .unwrap_or_default();
    let state = disk.read(FILE)?;
    let owner = disk.owner()?;
    if !hex_id(token, 64)
        || !equals(
            st(&state["active"]),
            &sign(&owner, &format!("phone:{token}")),
        )
    {
        return fail(401, "Pair your iPhone again");
    }
    // Scope resumable chat runs to this phone, separate from web sessions.
    let session = format!("phone-{}", hash(token));
    if state["push"].is_null() && (path.starts_with("/api/push/") || path.ends_with("/activity")) {
        // Upgrade already paired phones on registration without restoring an
        // invitation or racing a replacement/revocation from the CLI.
        let _guard = disk.lock("auth.lock")?;
        let mut latest = disk.read(FILE)?;
        ensure!(latest["active"] == state["active"] && disk.owner()? == owner);
        latest["push"] = json!(sign(&owner, &format!("push:{session}")));
        disk.save(FILE, &latest)?;
    }
    let session = format!("logios={session}");
    req.headers_mut().remove(hdr::AUTHORIZATION);
    req.headers_mut().insert(hdr::COOKIE, session.parse()?);
    Ok(None)
}
