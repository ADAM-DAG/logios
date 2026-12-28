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
    println!("{}", json!({"origin":origin, "code":code, "expires":expires}));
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
        || !equals(st(&state["pending"]), &sign(&owner, &format!("pair:{code}")))
    {
        return fail(401, "Request a new code on your Mac");
    }
    // Consume the invitation and replace the previous phone in one write.
    let token = random();
    disk.save(FILE, &json!({"active":sign(&owner, &format!("phone:{token}"))}))?;
    reply(json!({"token":token}))
}

fn allowed(method: &str, path: &str) -> bool {
    match method {
        "GET" => matches_re(r"^/api/(snapshot|drafts(/[\w-]+)?|mail/[\w-]+|chat/(models|runs/[\w-]+)|widgets(/[\w-]+/(page|image))?)$", path),
        "POST" => matches_re(r"^/api/(mail/(device|status|groups|label|new|[\w-]+/(write|brief|draft)|drafts/[\w-]+(/write)?)|chat(/runs/[\w-]+/(stop|activity))?|push/(widgets/)?register|widgets/ask|digest)$", path),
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
    let token = header(h, "authorization").strip_prefix("Bearer ").unwrap_or_default();
    if !hex_id(token, 64)
        || !equals(st(&disk.read(FILE)?["active"]), &sign(&disk.owner()?, &format!("phone:{token}")))
    {
        return fail(401, "Pair your iPhone again");
    }
    // Scope resumable chat runs to this phone, separate from web sessions.
    let session = format!("logios=phone-{}", hash(token));
    req.headers_mut().insert(hdr::COOKIE, session.parse()?);
    Ok(None)
}
