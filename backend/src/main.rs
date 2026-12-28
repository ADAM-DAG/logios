#![forbid(unsafe_code)]
use anyhow::{Context, Result, bail, ensure};
use axum::{
    Json, Router,
    body::{Body, Bytes, to_bytes},
    extract::{Request, State},
    http::{HeaderMap, StatusCode, header as hdr},
    response::{IntoResponse, Response},
};
use base64::{
    Engine,
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD as B64},
};
use chrono::Utc;
use futures_util::{StreamExt, future::join_all};
use serde_json::{Value as V, json};
use std::{
    collections::{HashMap, HashSet},
    env,
    io::{IsTerminal, Read},
    sync::{Arc, LazyLock, Mutex},
    time::Duration,
};
use store::*;
use url::Url;
use uuid::Uuid;
mod cards;
mod chat;
mod chatgpt;
mod cli;
mod control;
mod hermes;
mod history;
mod import;
mod mail;
mod mail_credentials;
mod overview;
mod phone;
mod profile;
mod push;
mod server_setup;
mod services;
mod store;
mod telemetry;
mod widgets;
include!(concat!(env!("OUT_DIR"), "/assets.rs"));

type App = Arc<Board>;
struct Board {
    disk: Store,
    gmail: tokio::sync::Mutex<mail::gmail::Session>,
    gmail_tokens: tokio::sync::Mutex<HashMap<String, (i64, String)>>,
    login: tokio::sync::Mutex<chatgpt::Login>,
    local_plan: bool,
    server_plan: Option<chatgpt::ServerSession>,
    settings: Mutex<V>,
    http: reqwest::Client,
    origin: Option<String>,
    runs: Mutex<HashMap<String, Arc<chat::Run>>>,
    session: Mutex<String>,
    mac_readings: Mutex<HashMap<String, V>>,
    mail_keys: Mutex<HashMap<String, (i64, Vec<u8>)>>,
    mail_work: tokio::sync::Mutex<()>,
    // A slow inbox must never hold the cache lock or delay a different account.
    inbox_requests: Mutex<HashMap<String, std::sync::Weak<tokio::sync::Mutex<()>>>>,
    cache: tokio::sync::Mutex<HashMap<String, (i64, V)>>,
    samples: Mutex<Vec<V>>,
    stats: Mutex<sysinfo::System>,
    pull: tokio::sync::Mutex<()>,
    images: tokio::sync::Semaphore,
}
impl Board {
    fn data(&self) -> V {
        self.settings.lock().unwrap().clone()
    }
    fn edit<T>(&self, f: impl FnOnce(&mut V) -> Result<T>) -> Result<T> {
        let mut guard = self.settings.lock().unwrap();
        let mut next = guard.clone();
        let result = f(&mut next)?;
        self.disk.save_settings(&next)?;
        *guard = next;
        Ok(result)
    }
    fn secure(&self) -> bool {
        self.origin
            .as_deref()
            .is_some_and(|s| s.starts_with("https://"))
    }
}
fn now() -> i64 {
    Utc::now().timestamp_millis()
}
fn uid() -> String {
    Uuid::new_v4().to_string()
}
fn st(v: &V) -> &str {
    v.as_str().unwrap_or_default()
}
fn arr(v: &V) -> &[V] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn vals(v: &V) -> impl Iterator<Item = &V> {
    v.as_object().into_iter().flat_map(|x| x.values())
}
fn cut(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}
fn remove(v: &mut V, k: &str) {
    if let Some(obj) = v.as_object_mut() {
        obj.remove(k);
    }
}
fn merge(v: &mut V, x: V) {
    if let V::Object(m) = x {
        for (k, val) in m {
            v[&k] = val
        }
    }
}
fn field<'a>(v: &'a V, k: &str, default: &'a str) -> &'a str {
    v[k].as_str().unwrap_or(default)
}
fn matches_re(pattern: &'static str, value: &str) -> bool {
    static PATTERNS: LazyLock<Mutex<HashMap<&'static str, regex::Regex>>> =
        LazyLock::new(Default::default);
    PATTERNS
        .lock()
        .unwrap()
        .entry(pattern)
        .or_insert_with(|| regex::Regex::new(pattern).unwrap())
        .is_match(value)
}
fn header<'a>(h: &'a HeaderMap, name: &str) -> &'a str {
    h.get(name)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
}
fn cookie<'a>(h: &'a HeaderMap, name: &str) -> &'a str {
    header(h, "cookie")
        .split(';')
        .filter_map(|s| s.trim().split_once('='))
        .find(|p| p.0 == name)
        .map_or("", |p| p.1)
}
fn set_cookie(res: &mut Response, a: &App, name: &str, value: &str, age: u32) -> Result<()> {
    let secure = if a.secure() { "; Secure" } else { "" };
    res.headers_mut().append(
        hdr::SET_COOKIE,
        format!("{name}={value}; Path=/; HttpOnly; SameSite=Strict; Max-Age={age}{secure}")
            .parse()?,
    );
    Ok(())
}
#[derive(Debug)]
struct Problem(u16, String);
impl std::fmt::Display for Problem {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.1)
    }
}
impl std::error::Error for Problem {}
fn fail<T>(code: u16, msg: &str) -> Result<T> {
    Err(Problem(code, msg.into()).into())
}
fn reply(v: V) -> Result<Response> {
    Ok(Json(v).into_response())
}
fn ok() -> Result<Response> {
    reply(json!({"ok":true}))
}
fn missing<T>() -> Result<T> {
    fail(404, "Not found")
}
struct Input {
    mobile: bool,
    method: String,
    path: String,
    query: HashMap<String, String>,
    h: HeaderMap,
    data: V,
    body: Bytes,
}
impl Input {
    // The restricted listener always uses the phone response, even without
    // the query parameter used by native clients on the dashboard port.
    fn phone_view(&self) -> bool {
        self.mobile || self.q("view") == "phone"
    }
    fn q(&self, key: &str) -> &str {
        self.query.get(key).map_or("", String::as_str)
    }
}
async fn route(State(a): State<App>, req: Request) -> Response {
    respond(&a, req, false).await
}
async fn phone_route(State(a): State<App>, req: Request) -> Response {
    respond(&a, req, true).await
}
async fn respond(a: &App, req: Request, mobile: bool) -> Response {
    let mut res = handle(a, req, mobile).await.unwrap_or_else(|e| {
        let (code, msg) = e
            .downcast_ref::<Problem>()
            .map_or((400, "Request failed. Check service settings."), |p| {
                (p.0, p.1.as_str())
            });
        (
            StatusCode::from_u16(code).unwrap(),
            Json(json!({"error":msg})),
        )
            .into_response()
    });
    let h = res.headers_mut();
    h.insert(
        "permissions-policy",
        "camera=(), geolocation=(), display-capture=(), usb=()"
            .parse()
            .unwrap(),
    );
    h.entry(hdr::CACHE_CONTROL)
        .or_insert("no-store".parse().unwrap());
    h.insert(hdr::X_CONTENT_TYPE_OPTIONS, "nosniff".parse().unwrap());
    h.insert(hdr::REFERRER_POLICY, "no-referrer".parse().unwrap());
    h.entry(hdr::CONTENT_SECURITY_POLICY).or_insert("default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'".parse().unwrap());
    res
}
fn static_file(path: &str, h: &HeaderMap, head: bool) -> Result<Response> {
    let Some((mime, gz)) = asset(if path == "/" { "/index.html" } else { path }) else {
        return missing();
    };
    let gzip = header(h, "accept-encoding")
        .split(',')
        .any(|v| v.trim() == "gzip");
    let data = if gzip {
        Bytes::from_static(gz)
    } else {
        let mut b = Vec::new();
        flate2::read::GzDecoder::new(gz).read_to_end(&mut b)?;
        Bytes::from(b)
    };
    let len = data.len();
    let mut res = Response::new(if head {
        Body::empty()
    } else {
        Body::from(data)
    });
    let h = res.headers_mut();
    h.insert(hdr::CONTENT_LENGTH, len.into());
    h.insert(hdr::CONTENT_TYPE, mime.parse()?);
    h.insert(hdr::VARY, "Accept-Encoding".parse()?);
    if gzip {
        h.insert(hdr::CONTENT_ENCODING, "gzip".parse()?);
    }
    if matches_re(r"^/assets/[\w.-]+-[\w-]{8}\.(js|css)$", path) {
        h.insert(
            hdr::CACHE_CONTROL,
            "private, max-age=31536000, immutable".parse()?,
        );
    }
    Ok(res)
}
async fn handle(a: &App, mut req: Request, mobile: bool) -> Result<Response> {
    let headers = req.headers();
    if headers.get_all(hdr::HOST).iter().count() != 1
        || [hdr::ORIGIN, hdr::AUTHORIZATION, hdr::COOKIE]
            .iter()
            .any(|k| headers.get_all(k).iter().count() > 1)
    {
        return fail(403, "Ambiguous request headers");
    }
    if mobile && let Some(response) = phone::check(&a.disk, &mut req).await? {
        return Ok(response);
    }
    let (parts, body) = req.into_parts();
    let h = parts.headers;
    let host = header(&h, "host");
    let origin = header(&h, "origin");
    let local = matches_re(r"^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$", host);
    let external = a.origin.as_deref();
    if !mobile
        && !local
        && external
            .and_then(|s| s.split_once("://"))
            .is_none_or(|(_, v)| v != host)
    {
        return fail(403, "Unknown host");
    }
    if h.contains_key(hdr::ORIGIN)
        && !(local && origin == format!("http://{host}"))
        && external != Some(origin)
    {
        return fail(403, "Unknown origin");
    }
    let path = parts.uri.path();
    let method = parts.method.as_str();
    if chatgpt::allowed(a, host) && method == "GET" && path == "/gmail/callback" {
        return mail::gmail::callback(a, host, parts.uri.query().unwrap_or_default()).await;
    }
    if chatgpt::allowed(a, host) && method == "GET" && path == "/auth/callback" {
        return chatgpt::callback(a, host, parts.uri.query().unwrap_or_default()).await;
    }
    let speech = path == "/v1/audio/transcriptions";
    if !path.starts_with("/api/") && !speech {
        return if matches!(method, "GET" | "HEAD") {
            static_file(path, &h, method == "HEAD")
        } else {
            missing()
        };
    }
    if header(&h, "sec-fetch-site") == "cross-site" {
        return fail(403, "Forbidden");
    }
    let query: HashMap<String, String> =
        url::form_urlencoded::parse(parts.uri.query().unwrap_or_default().as_bytes())
            .into_owned()
            .collect();
    if path == "/api/health" && method == "GET" {
        let mut v = json!({"ok":true});
        if let Some(c) = query.get("challenge").filter(|c| hex_id(c, 64)) {
            v["proof"] = json!(sign(&a.disk.owner()?, &format!("service-check:{c}")))
        }
        return reply(v);
    }
    let login = path == "/api/login" && method == "POST";
    if speech {
        let key = env::var("SPEECH_KEY").unwrap_or_default();
        if method != "POST"
            || key.is_empty()
            || !services::managed("speech").is_object()
            || !equals(header(&h, "authorization"), &format!("Bearer {key}"))
        {
            return fail(401, "Unauthorized");
        }
    } else if !mobile && !login && !a.disk.authorized(&h)? {
        return fail(401, "Sign in");
    }
    let audio = speech || matches!(path, "/api/transcribe" | "/api/transcribe/whisper");
    let limit = if login {
        4096
    } else if path == "/api/mail/compose" {
        26 * 1024 * 1024
    } else if audio || path == "/api/chat" {
        18 * 1024 * 1024
    } else {
        1024 * 1024
    };
    let body = tokio::time::timeout(Duration::from_secs(30), to_bytes(body, limit))
        .await?
        .map_err(|_| Problem(413, "Request too large".into()))?;
    let data = if body.is_empty() || audio {
        V::Null
    } else {
        serde_json::from_slice(&body)?
    };
    if login {
        let token = a.disk.login(&data)?;
        if let Some(key) = data["macMailKey"].as_str() {
            mail::register_mac(a, &token, key)?;
        }
        let mut r = ok()?;
        set_cookie(&mut r, a, "logios", &token, 604800)?;
        return Ok(r);
    }
    let path = if speech {
        // A speech pairing authorizes only this stack's Whisper service.
        // Never forward its recordings to a replacement dashboard connector.
        "transcribe/whisper"
    } else {
        path.strip_prefix("/api/").unwrap()
    };
    ensure!(!path.to_ascii_lowercase().contains("%2f"));
    let decoded = percent_encoding::percent_decode_str(path).decode_utf8()?;
    let input = Input {
        mobile,
        method: method.into(),
        path: decoded.into_owned(),
        query,
        h,
        data,
        body,
    };
    dispatch(a, &input).await
}
async fn dispatch(a: &App, i: &Input) -> Result<Response> {
    let v = &i.data;
    let parts = i.path.split('/').collect::<Vec<_>>();
    let p = parts.as_slice();
    match (i.method.as_str(), p) {
        ("POST", ["logout"]) => {
            a.disk.logout(cookie(&i.h, "logios"))?;
            a.mac_readings
                .lock()
                .unwrap()
                .remove(cookie(&i.h, "logios"));
            a.mail_keys.lock().unwrap().remove(cookie(&i.h, "logios"));
            let mut r = push::forget(a, &i.h)?;
            set_cookie(&mut r, a, "logios", "", 0)?;
            Ok(r)
        }
        ("POST", ["ready"]) => {
            a.edit(|d| {
                d["ready"] = json!(true);
                Ok(())
            })?;
            ok()
        }
        ("GET", ["snapshot"]) => {
            let compact = i.phone_view();
            let mut snap = overview::snapshot(a, !compact && i.q("fresh") == "1", compact).await?;
            if !compact {
                let login = cookie(&i.h, "logios");
                if !login.is_empty() {
                    snap["browserScope"] = json!(hash(format!("browser-cache:{login}")));
                }
                control::append_mac(a, i, &mut snap);
            }
            reply(snap)
        }
        ("GET", ["host-stats"]) => reply(overview::stats(a)?),
        ("POST" | "DELETE", ["mac-stats"]) => control::mac_report(a, i),
        (_, ["chat", "access"]) => control::access(a, i),
        ("PUT", ["subscriptions"]) => {
            let list = v.as_array().context("list")?;
            ensure!(
                list.iter()
                    .all(|s| !st(&s["id"]).is_empty() && s["windows"].is_array())
            );
            a.edit(|d| {
                d["subscriptions"] = V::Array(
                    list.iter()
                        .filter(|x| x["detected"] != true)
                        .cloned()
                        .collect(),
                );
                Ok(())
            })?;
            ok()
        }
        (_, ["schedule" | "service-alerts" | "digest"]) => overview::api(a, i).await,
        (
            _,
            ["services", ..]
            | ["reports", "restic"]
            | ["home", "connections", _]
            | ["transcribe"]
            | ["transcribe", "whisper"],
        ) => services::api(a, i, p).await,
        (_, ["widgets", ..] | ["home", "widgets"]) => widgets::api(a, i, p).await,
        (_, ["chatgpt", action]) if chatgpt::allowed(a, header(&i.h, "host")) => {
            chatgpt::manage(a, i, action).await
        }
        (_, ["chat" | "models", ..]) => chat::api(a, i, p).await,
        (_, ["push", ..]) => push::api(a, i, p).await,
        (_, ["history", ..]) => history::api(a, i, p).await,
        (_, ["drafts" | "mail" | "mailboxes", ..]) => mail::api(a, i, p).await,
        _ => missing(),
    }
}
fn open_link(disk: &Store, port: u16) -> Result<()> {
    if cfg!(target_os = "linux")
        && !std::io::stdout().is_terminal()
        && env::var_os("LOGIOS_NO_BROWSER").is_none()
    {
        println!("Run the launcher in a private terminal for a sign-in link.");
        return Ok(());
    }
    let link = format!("http://127.0.0.1:{port}/#ticket={}", disk.ticket()?);
    if env::var_os("LOGIOS_NO_BROWSER").is_some() {
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    if std::process::Command::new("/usr/bin/open")
        .arg(&link)
        .status()
        .is_ok_and(|s| s.success())
    {
        return Ok(());
    }
    if std::io::stdout().is_terminal() {
        println!("Open this private link within one minute. Do not share it.\n{link}");
    }
    Ok(())
}
fn main() -> Result<()> {
    execute(env::args().nth(1).unwrap_or_else(|| "start".into()))
}

#[cfg(test)]
mod tests;

#[tokio::main(flavor = "current_thread")]
async fn execute(cmd: String) -> Result<()> {
    if cmd == "report" {
        return telemetry::report().await;
    }
    let disk = Store::open()?;
    match cmd.as_str() {
        "server-setup" => return server_setup::run(&disk).await,
        "provision" => return cli::provision(&disk),
        "import-mail" => return import::run(&disk),
        "dictate" | "speech-provider" | "companion" | "writing-models" | "proofread" | "serve"
        | "start" | "health" | "check" | "backup" | "service-client" => {}
        _ => return disk.cli(&cmd),
    }
    let companion = cmd == "companion";
    let desktop = cmd == "start";
    let port: u16 = if companion {
        "0".into()
    } else if desktop {
        env::var("LOGIOS_PORT").unwrap_or("8790".into())
    } else {
        env::var("PORT").unwrap_or("8787".into())
    }
    .parse()?;
    ensure!(port > 0 || companion);
    let host = if desktop || companion {
        "127.0.0.1".into()
    } else {
        env::var("HOST").unwrap_or("127.0.0.1".into())
    };
    let http = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(6))
        .timeout(Duration::from_millis(4500))
        .pool_max_idle_per_host(2)
        .build()?;
    if cmd == "health" {
        return cli::health(&http, port).await;
    }
    if cmd == "service-client" {
        return cli::client(&disk, &http, port).await;
    }
    let bound = if matches!(cmd.as_str(), "serve" | "start" | "companion") {
        let listener = match tokio::net::TcpListener::bind((host.as_str(), port)).await {
            Ok(l) => l,
            Err(e) if desktop && e.kind() == std::io::ErrorKind::AddrInUse => {
                let c = random();
                let expected = sign(&disk.owner()?, &format!("service-check:{c}"));
                let r = http
                    .get(format!("http://127.0.0.1:{port}/api/health?challenge={c}"))
                    .send()
                    .await?;
                let proof = services::read_json(r).await?;
                ensure!(
                    equals(st(&proof["proof"]), &expected),
                    "Port is busy. Choose a different LOGIOS_PORT."
                );
                return open_link(&disk, port);
            }
            Err(e) => return Err(e.into()),
        };
        let profile = disk
            .lock("board.lock")
            .context("This profile is already running")?;
        disk.init()?;
        Some((listener, profile))
    } else {
        None
    };
    let mut data = disk.read("settings.json")?;
    if data.is_null() {
        data = json!({"plugins":{},"subscriptions":[],"drafts":{},"status":{},"devices":[]})
    }
    ensure!(
        data.is_object() && data["plugins"].is_object(),
        "Invalid profile"
    );
    let migrate = disk
        .unlock_settings(&mut data)
        .context("Cannot unlock credentials. Check the private profile and profile-key.json")?;
    if bound.is_some() {
        mail_credentials::migrate(&disk, &mut data).context(
            "Cannot unlock mail credentials. Check the private profile and mail-key.json",
        )?;
        if migrate {
            disk.save_settings(&data)?;
        }
        disk.migrate_private("web-push.json")?;
        if desktop || companion {
            disk.migrate_private("chatgpt.json")?;
        }
    }
    let origin = env::var("LOGIOS_ORIGIN").ok().filter(|s| !s.is_empty());
    if let Some(ref address) = origin {
        let u = Url::parse(address)?;
        ensure!(
            u.scheme() == "https" && u.origin().ascii_serialization() == *address,
            "Expected a private HTTPS origin"
        )
    }
    let server_plan = if origin.is_none() && cmd == "serve" {
        chatgpt::ServerSession::open(&disk)?
    } else {
        None
    };
    if server_plan.is_some() {
        // A new server process has no grant. Never inherit account-specific routes.
        chat::reset_routes(&mut data, "chatgpt");
    }
    let a = Arc::new(Board {
        local_plan: host == "127.0.0.1" && origin.is_none() && server_plan.is_none(),
        gmail: Default::default(),
        gmail_tokens: Default::default(),
        login: tokio::sync::Mutex::new(chatgpt::Login::new(
            server_plan
                .as_ref()
                .map(|session| session.port)
                .or_else(|| {
                    bound
                        .as_ref()
                        .and_then(|(l, _)| l.local_addr().ok())
                        .map(|addr| addr.port())
                }),
        )),
        server_plan,
        disk,
        http,
        origin,
        settings: Mutex::new(data),
        session: Mutex::new(uid()),
        runs: Default::default(),
        mac_readings: Default::default(),
        mail_keys: Default::default(),
        mail_work: Default::default(),
        inbox_requests: Default::default(),
        cache: Default::default(),
        samples: Default::default(),
        stats: Mutex::new({
            let mut sys = sysinfo::System::new()?;
            sys.refresh_cpu_usage();
            sys
        }),
        pull: Default::default(),
        images: tokio::sync::Semaphore::new(2),
    });
    if matches!(cmd.as_str(), "dictate" | "speech-provider") {
        return services::dictation(&a, &cmd).await;
    }
    if matches!(cmd.as_str(), "writing-models" | "proofread") {
        return chat::writing(&a, &cmd).await;
    }
    if cmd == "check" {
        return cli::check(&a).await;
    }
    if cmd == "backup" {
        return cli::backup(&a, port).await;
    }
    let (listener, _profile) = bound.context("missing listener")?;
    if companion {
        // Only the owning app receives this link. Its stdin pipe closes even
        // after a crash, so the private dashboard cannot outlive the app.
        use std::io::Write;
        ensure!(!std::io::stdout().is_terminal() && !std::io::stdin().is_terminal());
        let addr = listener.local_addr()?;
        println!("http://{addr}/#ticket={}", a.disk.ticket()?);
        std::io::stdout().flush()?;
        std::thread::spawn(|| {
            let _ = std::io::stdin().read_exact(&mut [0; 1]);
            std::process::exit(0);
        });
    }
    if desktop {
        println!("Logios is running. Press Control-C to stop.");
        open_link(&a.disk, port)?;
    }
    if cmd == "serve" && env::var_os("LOGIOS_PHONE_HOST").is_some() {
        phone::host()?;
        let mobile = tokio::net::TcpListener::bind((host.as_str(), 8788)).await?;
        let router = Router::new().fallback(phone_route).with_state(a.clone());
        tokio::try_join!(async { axum::serve(mobile, router).await }, async {
            serve(listener, a).await
        })?;
    } else {
        serve(listener, a).await?;
    }
    Ok(())
}

async fn serve(listener: tokio::net::TcpListener, a: App) -> std::io::Result<()> {
    tokio::spawn(overview::monitor(a.clone()));
    tokio::spawn(mail::monitor(a.clone()));
    axum::serve(listener, Router::new().fallback(route).with_state(a)).await?;
    Ok(())
}
