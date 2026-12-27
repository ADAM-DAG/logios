// Optional ChatGPT plan access for a single-owner dashboard. No discovery, account
// registration or outbound requests during normal dashboard startup.
use super::*;
use ring::{digest, signature};
use services::read_json;

const AUTH: &str = "https://auth.openai.com";
pub const API: &str = "https://api.openai.com/v1";
const FILE: &str = "chatgpt.json";
const DYNAMIC: &str = "dynamic_agent_client";
const GRANT: &str = "chatgpt.tokens.use.direct";

// A single-owner Docker dashboard can accept a loopback callback over SSH.
// Only registration identifiers survive a restart. Never load the local
// desktop credential file or serialize the remote OAuth response to disk.
const REGISTRATION: &str = "chatgpt-registration.json";

pub struct ServerSession {
    pub port: u16,
    account: Mutex<V>,
}

fn registration(account: &V) -> V {
    json!({"host":account["host"], "client":account["client"], "subject":account["subject"]})
}

impl ServerSession {
    pub fn open(disk: &Store) -> Result<Option<Self>> {
        let Ok(value) = env::var("LOGIOS_PLAN_PORT") else {
            return Ok(None);
        };
        let port = value.parse::<u16>()?;
        ensure!(port > 0);
        let account = Mutex::new(registration(&disk.read(REGISTRATION)?));
        Ok(Some(Self { port, account }))
    }
}

pub fn allowed(a: &App, host: &str) -> bool {
    a.local_plan
        || a.server_plan
            .as_ref()
            .is_some_and(|s| host == format!("127.0.0.1:{}", s.port))
}

fn read_account(a: &App) -> Result<V> {
    match &a.server_plan {
        Some(session) => Ok(session.account.lock().unwrap().clone()),
        None => a.disk.read_private(FILE),
    }
}

fn save_account(a: &App, saved: &V) -> Result<()> {
    let Some(session) = &a.server_plan else {
        return a.disk.save_private(FILE, saved);
    };
    let mut account = session.account.lock().unwrap();
    let ids = registration(saved);
    if ids != registration(&account) {
        a.disk.save(REGISTRATION, &ids)?;
    }
    *account = saved.clone();
    Ok(())
}

#[derive(Default)]
pub struct Login {
    pub port: Option<u16>,
    pending: Option<Attempt>,
    status: &'static str,
}

impl Login {
    pub fn new(port: Option<u16>) -> Self {
        Self {
            port,
            ..Default::default()
        }
    }
}

struct Attempt {
    redirect: String,
    state: String,
    nonce: String,
    verifier: String,
    client: String,
    expires: i64,
}

// Only a test binary can substitute synthetic endpoints. Production clients
// never send bearer tokens to user-configurable servers or follow redirects.
fn endpoint(base: &str, path: &str) -> Result<String> {
    #[cfg(test)]
    if env::var_os("LOGIOS_TEST_FIXTURES").is_some() {
        return tests::provider_url(&format!("plan{path}"));
    }
    Ok(format!("{base}{path}"))
}

fn scopes(tokens: &V) -> bool {
    let granted = st(&tokens["scope"]);
    [GRANT, "resource.invoke"]
        .iter()
        .all(|s| granted.split_ascii_whitespace().any(|g| g == *s))
}

fn identity(token: &str, keys: &V, client: &str, nonce: &str) -> Result<V> {
    let (signed, sig) = token.rsplit_once('.').context("signature")?;
    let (header, payload) = signed.split_once('.').context("payload")?;
    let h: V = serde_json::from_slice(&B64.decode(header)?)?;
    ensure!(h["alg"] == "RS256" && !st(&h["kid"]).is_empty());
    let key = arr(&keys["keys"])
        .iter()
        .find(|k| {
            k["kid"] == h["kid"]
                && k["kty"] == "RSA"
                && field(k, "use", "sig") == "sig"
                && field(k, "alg", "RS256") == "RS256"
        })
        .context("signing key")?;
    signature::RsaPublicKeyComponents {
        n: B64.decode(st(&key["n"]))?,
        e: B64.decode(st(&key["e"]))?,
    }
    .verify(
        &signature::RSA_PKCS1_2048_8192_SHA256,
        signed.as_bytes(),
        &B64.decode(sig)?,
    )
    .map_err(|_| anyhow::anyhow!("signature"))?;
    let claims: V = serde_json::from_slice(&B64.decode(payload)?)?;
    ensure!(claims["iss"] == AUTH && !st(&claims["sub"]).is_empty());
    let aud = &claims["aud"];
    ensure!(
        aud == client
            || (arr(aud).iter().any(|v| v == client)
                && (arr(aud).len() == 1 || claims["azp"] == client))
    );
    ensure!(claims["azp"].is_null() || claims["azp"] == client);
    ensure!(claims["exp"].as_i64().unwrap_or_default() > now() / 1000);
    ensure!(equals(nonce, st(&claims["nonce"])));
    Ok(claims)
}

async fn exchange(a: &App, params: &[(&str, &str)]) -> Result<V> {
    let response = a
        .http
        .post(endpoint(AUTH, "/api/accounts/oauth/token")?)
        .timeout(Duration::from_secs(15))
        .form(params)
        .send()
        .await?;
    let mut t = read_json(response).await?;
    ensure!(
        !st(&t["access_token"]).is_empty() && st(&t["token_type"]).eq_ignore_ascii_case("bearer")
    );
    let seconds = t["expires_in"].as_i64().context("token TTL")?;
    ensure!((1..=31_536_000).contains(&seconds));
    t["until"] = json!(now() + seconds * 1000);
    Ok(t)
}

async fn catalog(a: &App, t: &V, generation: &str) -> Result<Vec<V>> {
    ensure!(scopes(t));
    let res = a
        .http
        .get(endpoint(API, "/models")?)
        .bearer_auth(st(&t["access_token"]))
        .send()
        .await?;
    let list = read_json(res).await?;
    let mut models = vec![];
    for m in arr(&list["models"])
        .iter()
        .filter(|m| m["visibility"] == "list")
    {
        let slug = st(&m["slug"]);
        if slug.is_empty() || slug.len() > 160 {
            continue;
        }
        let label = field(m, "display_name", slug);
        models.push(json!({"id":format!("chatgpt:{generation}:{slug}"),"name":slug,"label":format!("ChatGPT · {label}")}));
    }
    ensure!(!models.is_empty());
    Ok(models)
}

impl Attempt {
    fn start(port: u16, account: &mut V, new: bool) -> Result<(Self, Url)> {
        if account["host"].is_null() {
            account["host"] = json!(format!("urn:uuid:{}", uid()));
        }
        let client = if new {
            DYNAMIC
        } else {
            field(account, "client", DYNAMIC)
        };
        let login = Self {
            redirect: format!("http://127.0.0.1:{port}/auth/callback"),
            state: random(),
            nonce: random(),
            verifier: random(),
            client: client.into(),
            expires: now() + 600_000,
        };
        let challenge = B64.encode(digest::digest(&digest::SHA256, login.verifier.as_bytes()));
        let mut url = Url::parse(&format!("{AUTH}/api/accounts/authorize"))?;
        url.query_pairs_mut().extend_pairs([
            ("client_id", client),
            ("ext_agent_host_id", st(&account["host"])),
            ("response_type", "code"),
            ("redirect_uri", &login.redirect),
            (
                "scope",
                "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
            ),
            ("resource", API),
            ("state", &login.state),
            ("nonce", &login.nonce),
            ("code_challenge_method", "S256"),
            ("code_challenge", &challenge),
        ]);
        if client == DYNAMIC {
            url.query_pairs_mut()
                .append_pair("agent_name_hint", "Logios");
        }
        Ok((login, url))
    }

    async fn finish(self, a: &App, q: &HashMap<String, String>) -> Result<()> {
        ensure!(!q.contains_key("error"));
        let code = q.get("code").filter(|c| !c.is_empty()).context("code")?;
        let client = q.get("client_id").unwrap_or(&self.client);
        ensure!(
            client != DYNAMIC
                && !client.is_empty()
                && (self.client == DYNAMIC || client == &self.client)
        );
        let t = exchange(
            a,
            &[
                ("grant_type", "authorization_code"),
                ("code", code),
                ("client_id", client),
                ("redirect_uri", &self.redirect),
                ("code_verifier", &self.verifier),
                ("resource", API),
            ],
        )
        .await?;
        ensure!(scopes(&t) && !st(&t["refresh_token"]).is_empty());
        let keys = read_json(
            a.http
                .get(endpoint(AUTH, "/.well-known/jwks.json")?)
                .send()
                .await?,
        )
        .await?;
        let claims = identity(st(&t["id_token"]), &keys, client, &self.nonce)?;
        let _lock = a.disk.lock("chatgpt.lock")?;
        let mut saved = read_account(a)?;
        ensure!(saved["tokens"].is_null());
        if self.client != DYNAMIC {
            ensure!(saved["client"] == *client && saved["subject"] == claims["sub"]);
        }
        // A stale chat picker or proofreading command cannot target a new account.
        saved["models"] = json!(catalog(a, &t, &uid()).await?);
        saved["tokens"] = t;
        saved["client"] = json!(client);
        saved["subject"] = claims["sub"].clone();
        saved["email"] = claims["email"].clone();
        save_account(a, &saved)
    }
}

pub async fn callback(a: &App, host: &str, query: &str) -> Result<Response> {
    let mut login = a.login.lock().await;
    let q: HashMap<_, _> = url::form_urlencoded::parse(query.as_bytes())
        .into_owned()
        .collect();
    let Some(attempt) = login.pending.as_ref() else {
        return missing();
    };
    if attempt.expires <= now()
        || attempt.redirect != format!("http://{host}/auth/callback")
        || !equals(&attempt.state, q.get("state").map_or("", String::as_str))
    {
        return fail(400, "Invalid or expired sign-in.");
    }
    let attempt = login.pending.take().unwrap();
    let message = if attempt.finish(a, &q).await.is_ok() {
        login.status = "connected";
        "ChatGPT connected. Return to Logios to choose where to use it."
    } else {
        login.status = "failed";
        "ChatGPT was not connected. Return to Logios to retry or choose another provider."
    };
    Ok((
        [
            (hdr::REFERRER_POLICY, "no-referrer"),
            (hdr::CACHE_CONTROL, "no-store"),
        ],
        message,
    )
        .into_response())
}

async fn revoke(a: &App, saved: &V) -> bool {
    let Some(token) = saved["tokens"]["refresh_token"].as_str() else {
        return true;
    };
    let Ok(url) = endpoint(AUTH, "/api/accounts/oauth/revoke") else {
        return false;
    };
    for delay in [0, 500, 1500] {
        tokio::time::sleep(Duration::from_millis(delay)).await;
        let result = a
            .http
            .post(&url)
            .form(&[
                ("token", token),
                ("token_type_hint", "refresh_token"),
                ("client_id", st(&saved["client"])),
            ])
            .send()
            .await;
        if let Ok(r) = result
            && !r.status().is_server_error()
        {
            return r.status() == StatusCode::OK;
        }
    }
    false
}

pub async fn manage(a: &App, i: &Input, action: &str) -> Result<Response> {
    let mut login = a.login.lock().await;
    let Some(port) = login.port else {
        return missing();
    };
    match (i.method.as_str(), action) {
        ("GET", "status") => {
            if login.pending.as_ref().is_some_and(|p| p.expires <= now()) {
                login.pending = None;
                login.status = "expired";
            }
            reply(json!({"status":login.status}))
        }
        ("POST", "start") => {
            let _lock = a.disk.lock("chatgpt.lock")?;
            let mut saved = read_account(a)?;
            ensure!(saved["tokens"].is_null());
            let (attempt, url) = Attempt::start(port, &mut saved, i.data["new"] == true)?;
            save_account(a, &saved)?;
            login.pending = Some(attempt);
            login.status = "waiting";
            reply(json!({"url":url.as_str()}))
        }
        ("POST", "cancel") => {
            login.pending = None;
            login.status = "";
            ok()
        }
        ("POST", "disconnect") => {
            let _lock = a.disk.lock("chatgpt.lock")?;
            let mut saved = read_account(a)?;
            login.pending = None;
            login.status = "";
            let revoked = revoke(a, &saved).await;
            for k in ["tokens", "models", "email"] {
                remove(&mut saved, k);
            }
            save_account(a, &saved)?;
            a.edit(|s| {
                chat::reset_routes(s, "chatgpt");
                Ok(())
            })?;
            reply(json!({"revoked":revoked}))
        }
        _ => missing(),
    }
}

// Read only cached choices. The dashboard must never receive the credential record.
pub fn options(a: &App, d: &V, list: &[V]) -> V {
    let mut result = chat::options(d, list);
    if !a.local_plan && a.server_plan.is_none() {
        return result;
    }
    let saved = read_account(a).unwrap_or_default();
    let connected = saved["tokens"].is_object();
    result["plan"] = json!({"sessionOnly":a.server_plan.is_some(),"connected":connected,"email":saved["email"],"returning":saved["client"].is_string()});
    if connected {
        result["models"]
            .as_array_mut()
            .unwrap()
            .extend_from_slice(arr(&saved["models"]));
        if let Some(model) = arr(&saved["models"])
            .iter()
            .find(|m| m["id"] == result["routes"]["chat"])
        {
            let tested =
                d["chatTest"]["id"] == model["id"] && d["chatTest"]["name"] == model["name"];
            result["chatStatus"] = json!(if tested { "tested" } else { "untested" });
            if tested {
                result["testedAt"] = d["chatTest"]["at"].clone();
            }
        }
    }
    result
}

pub async fn request(a: &App, route: &str) -> Result<reqwest::RequestBuilder> {
    ensure!(a.local_plan || a.server_plan.is_some());
    // The Mac writing helper is a separate process. Serialize rotating refresh
    // tokens across it and the dashboard, and recheck the account after locking.
    let _lock = a.disk.lock("chatgpt.lock")?;
    let mut saved = read_account(a)?;
    ensure!(arr(&saved["models"]).iter().any(|m| m["id"] == route));
    let t = &saved["tokens"];
    ensure!(scopes(t));
    if t["until"].as_i64().unwrap_or_default() < now() + 60_000 {
        let mut fresh = exchange(
            a,
            &[
                ("grant_type", "refresh_token"),
                ("refresh_token", st(&t["refresh_token"])),
                ("client_id", st(&saved["client"])),
                ("resource", API),
            ],
        )
        .await?;
        for key in ["scope", "refresh_token", "id_token"] {
            if fresh[key].is_null() {
                fresh[key] = t[key].clone();
            }
        }
        saved["tokens"] = fresh;
        save_account(a, &saved)?;
    }
    ensure!(scopes(&saved["tokens"]));
    Ok(a.http
        .post(endpoint(API, "/responses")?)
        .bearer_auth(st(&saved["tokens"]["access_token"])))
}
