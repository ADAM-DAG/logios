use super::*;
use p256::{
    PublicKey, SecretKey,
    ecdsa::{Signature, SigningKey, signature::Signer},
    elliptic_curve::{Generate, sec1::ToSec1Point},
    pkcs8::DecodePrivateKey,
};
const COOKIE: &str = "logios_browser";
const FILE: &str = "web-push.json";
pub fn apple_ready(a: &App) -> bool {
    a.disk.home.join("apns.p8").is_file() && a.disk.read("apns.json").is_ok_and(|v| v.is_object())
}
pub fn enabled(a: &App, d: &V) -> bool {
    (!arr(&d["devices"]).is_empty() && apple_ready(a))
        || a.disk
            .read_private(FILE)
            .is_ok_and(|v| !arr(&v["browsers"]).is_empty())
}
fn store(a: &App) -> Result<V> {
    let data = a.disk.read_private(FILE)?;
    if data.is_object() {
        return Ok(data);
    }
    let secret = SecretKey::generate();
    let keys = json!({
        "publicKey": B64.encode(secret.public_key().to_sec1_point(false).as_bytes()),
        "privateKey": B64.encode(secret.to_bytes()),
    });
    let v = json!({"keys":keys,"browsers":[]});
    a.disk.save_private(FILE, &v)?;
    Ok(v)
}
fn delete(a: &App, id: &str) -> Result<()> {
    let mut d = a.disk.read_private(FILE)?;
    if !id.is_empty() && !d.is_null() {
        let old = arr(&d["browsers"]);
        let new = old.iter().filter(|x| x["id"] != id).collect::<Vec<_>>();
        if new.len() != old.len() {
            d["browsers"] = json!(new);
            a.disk.save_private(FILE, &d)?
        }
    }
    Ok(())
}
pub fn forget(a: &App, h: &HeaderMap) -> Result<Response> {
    delete(a, cookie(h, COOKIE))?;
    let mut r = ok()?;
    set_cookie(&mut r, a, COOKIE, "", 0)?;
    Ok(r)
}
fn subscription(s: &V) -> Result<(Url, PublicKey, [u8; 16])> {
    let url = Url::parse(st(&s["endpoint"]))?;
    ensure!(
        url.scheme() == "https"
            && url.port().is_none()
            && url.username().is_empty()
            && url.password().is_none()
            && url.fragment().is_none()
            && url.path() != "/"
            && url.as_str().len() < 4096
    );
    let host = url.host_str().context("missing host")?;
    ensure!(
        matches!(
            host,
            "fcm.googleapis.com" | "updates.push.services.mozilla.com"
        ) || host.ends_with(".push.apple.com")
            || host.ends_with(".notify.windows.com")
    );
    let point = B64.decode(st(&s["keys"]["p256dh"]))?;
    ensure!(point.len() == 65 && point[0] == 4);
    let auth = B64.decode(st(&s["keys"]["auth"]))?;
    Ok((
        url,
        PublicKey::from_sec1_bytes(&point)?,
        auth.try_into().map_err(|_| anyhow::anyhow!("auth"))?,
    ))
}
fn jwt(key: &SigningKey, header: V, claims: V) -> String {
    let unsigned = format!(
        "{}.{}",
        B64.encode(header.to_string()),
        B64.encode(claims.to_string())
    );
    let sig: Signature = key.sign(unsigned.as_bytes());
    format!("{}.{}", unsigned, B64.encode(sig.to_bytes()))
}
async fn deliver(a: &App, b: &V, keys: &V, body: &str, route: &str) -> Result<bool> {
    let (url, point, auth) = subscription(&b["subscription"])?;
    let key = SigningKey::from_slice(&B64.decode(st(&keys["privateKey"]))?)?;
    let token = jwt(
        &key,
        json!({"typ":"JWT","alg":"ES256"}),
        json!({
            "aud": url.origin().ascii_serialization(),
            "exp": now()/1000+3600,
            "sub": env::var("LOGIOS_PUSH_CONTACT").unwrap_or("https://github.com/ADAM-DAG/logios".into()),
        }),
    );
    let req = web_push_native::WebPushBuilder::new(url.as_str().parse()?, point, auth)
        .with_valid_duration(Duration::from_secs(900))
        .build(json!({"body":body,"route":route}).to_string())?;
    let (parts, bytes) = req.into_parts();
    let res = a
        .http
        .post(url)
        .timeout(Duration::from_secs(10))
        .headers(parts.headers)
        .header(
            "Authorization",
            format!("vapid t={token}, k={}", st(&keys["publicKey"])),
        )
        .body(bytes)
        .send()
        .await?;
    if matches!(res.status().as_u16(), 404 | 410) {
        delete(a, st(&b["id"]))?
    }
    Ok(res.status().is_success())
}
pub fn valid_device(d: &V) -> Result<()> {
    ensure!(
        matches!(st(&d["env"]), "sandbox" | "production")
            && matches_re("^[A-Fa-f0-9]{32,256}$", st(&d["token"]))
    );
    Ok(())
}
async fn apple(a: &App, device: &V, kind: &str, payload: V) -> Result<bool> {
    valid_device(device)?;
    // Recheck at delivery, including an in-flight chat that outlives pairing.
    // Old unscoped registrations must be refreshed by a signed-in app.
    let pairing = st(&device["pairing"]);
    if !equals(pairing, &sign(&a.disk.owner()?, "push:owner")) && !phone::active(&a.disk, pairing)?
    {
        return Ok(false);
    }
    let config = a.disk.read("apns.json")?;
    let bundle = st(&config["bundle"]);
    let key = SigningKey::from_pkcs8_pem(&std::fs::read_to_string(a.disk.home.join("apns.p8"))?)?;
    let token = jwt(
        &key,
        json!({"alg":"ES256","kid":config["keyId"]}),
        json!({"iss":config["team"],"iat":now()/1000}),
    );
    let domain = if device["env"] == "sandbox" {
        "api.sandbox.push.apple.com"
    } else {
        "api.push.apple.com"
    };
    let topic = if kind == "alert" {
        bundle.to_owned()
    } else {
        format!("{bundle}.push-type.{kind}")
    };
    let res = a
        .http
        .post(format!(
            "https://{domain}/3/device/{}",
            st(&device["token"])
        ))
        .timeout(Duration::from_secs(10))
        .bearer_auth(token)
        .header("apns-topic", topic)
        .header("apns-push-type", kind)
        .header("apns-priority", if kind == "alert" { "10" } else { "5" })
        .json(&payload)
        .send()
        .await?;
    Ok(res.status() == 200)
}
async fn alerts(a: &App, body: &str, route: &str) -> usize {
    let d = a.data();
    let payload =
        json!({"aps":{"alert":{"title":"Logios","body":body},"sound":"default"},"route":route});
    join_all(
        arr(&d["devices"])
            .iter()
            .map(|dev| apple(a, dev, "alert", payload.clone())),
    )
    .await
    .into_iter()
    .filter(|r| matches!(r, Ok(true)))
    .count()
}
pub async fn broadcast(a: &App, body: &str, route: &str) {
    let data = a.disk.read_private(FILE).unwrap_or_default();
    let web = join_all(
        arr(&data["browsers"])
            .iter()
            .map(|b| deliver(a, b, &data["keys"], body, route)),
    );
    tokio::join!(alerts(a, body, route), web);
}
pub fn widgets(a: App) {
    tokio::spawn(async move {
        let d = a.data();
        let _ = join_all(
            arr(&d["widgetDevices"])
                .iter()
                .map(|dev| apple(&a, dev, "widgets", json!({"aps":{"content-changed":true}}))),
        )
        .await;
    });
}
// Push providers need progress and completion, never the prompt, reply, tool
// output, mail content, or a device name. Keep that boundary in the type.
fn activity_payload(done: bool, failed: bool, stopped: bool, t: i64) -> V {
    let mut aps = json!({
        "timestamp": t,
        "event": if done{"end"}else{"update"},
        "content-state": {"activity":(!done).then_some("Writing"),"preview":"","done":done,"failed":failed,"stopped":stopped},
    });
    if done {
        aps["dismissal-date"] = json!(t + 90)
    }
    json!({"aps":aps})
}
pub fn activity(a: App, dev: V, done: bool, failed: bool, stopped: bool) {
    tokio::spawn(async move {
        let _ = apple(
            &a,
            &dev,
            "liveactivity",
            activity_payload(done, failed, stopped, now() / 1000),
        )
        .await;
    });
}

pub fn registration(a: &App, i: &Input) -> Result<V> {
    let mut dev = json!({"token":i.data["token"], "env":i.data["env"]});
    if i.mobile {
        dev["pairing"] = json!(cookie(&i.h, "logios"));
    } else {
        dev["pairing"] = json!(sign(&a.disk.owner()?, "push:owner"));
    }
    Ok(dev)
}
pub async fn api(a: &App, i: &Input, p: &[&str]) -> Result<Response> {
    let v = &i.data;
    let old = cookie(&i.h, COOKIE);
    match (i.method.as_str(), p) {
        ("GET", ["push", "web"]) => {
            let d = store(a)?;
            let list = arr(&d["browsers"]);
            reply(json!({
                "publicKey": d["keys"]["publicKey"],
                "enabled": list.iter().any(|b|b["id"]==old),
                "count": list.len(),
            }))
        }
        ("PUT", ["push", "web"]) => {
            let s = &v["subscription"];
            let (url, _, _) = subscription(s)?;
            let mut d = store(a)?;
            if d["keys"]["publicKey"] != v["publicKey"] {
                return fail(409, "Server key changed. Refresh Logios.");
            }
            let list = d["browsers"].as_array_mut().context("browsers")?;
            list.retain(|b| b["id"] != old && b["subscription"]["endpoint"] != url.as_str());
            if list.len() >= 20 {
                return fail(409, "Turn off alerts on an unused browser first.");
            }
            let id = uid();
            list.push(json!({
                "id": id,
                "subscription": {"endpoint":url.as_str(),"keys":{"auth":s["keys"]["auth"],"p256dh":s["keys"]["p256dh"]}},
            }));
            a.disk.save_private(FILE, &d)?;
            let mut r = ok()?;
            set_cookie(&mut r, a, COOKIE, &id, 31536000)?;
            Ok(r)
        }
        ("DELETE", ["push", "web"]) => forget(a, &i.h),
        ("POST", ["push", "web", "test"]) => {
            let d = store(a)?;
            let Some(b) = arr(&d["browsers"]).iter().find(|b| b["id"] == old) else {
                return fail(409, "Enable notifications in this browser first.");
            };
            reply(
                json!({"accepted":deliver(a,b,&d["keys"],"Notifications are connected.","home").await.unwrap_or(false)}),
            )
        }
        ("POST", ["push", "register"] | ["push", "widgets", "register"]) => {
            valid_device(v)?;
            if !apple_ready(a) {
                return fail(409, "Push is disabled");
            }
            let k = if p.len() == 3 {
                "widgetDevices"
            } else {
                "devices"
            };
            a.edit(|d| {
                let mut list = arr(&d[k]).to_vec();
                list.retain(|dev| dev["token"] != v["token"]);
                list.push(registration(a, i)?);
                d[k] = json!(&list[list.len().saturating_sub(10)..]);
                Ok(())
            })?;
            ok()
        }
        ("POST", ["push", "test"]) => {
            reply(json!({"sent":alerts(a,"Notifications are connected.","home").await}))
        }
        _ => missing(),
    }
}
