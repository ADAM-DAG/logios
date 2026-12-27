use super::*;
use services::{card, custom, managed};

pub(super) fn input() -> Result<Vec<u8>> {
    let mut data = vec![];
    std::io::stdin()
        .take(1024 * 1024 + 1)
        .read_to_end(&mut data)?;
    ensure!(data.len() <= 1024 * 1024);
    Ok(data)
}
pub fn provision(disk: &Store) -> Result<()> {
    use p256::{SecretKey, pkcs8::DecodePrivateKey};
    let name = env::args().nth(2).context("configuration")?;
    let data = input()?;
    if name == "apns.p8" {
        SecretKey::from_pkcs8_pem(std::str::from_utf8(&data)?)
            .map_err(|_| anyhow::anyhow!("Invalid APNs key"))?;
        return disk.write(&name, &data);
    }
    let mut s: V = serde_json::from_slice(&data)?;
    let fields: &[&str] = match name.as_str() {
        "smtp.json" => &["host", "from", "user", "password"],
        "apns.json" => &["team", "keyId", "bundle"],
        _ => bail!("Unknown configuration"),
    };
    ensure!(
        fields
            .iter()
            .all(|k| !st(&s[*k]).is_empty() && !st(&s[*k]).contains(['\r', '\n']))
    );
    if name == "smtp.json" {
        let _lock = disk.lock("smtp.lock")?;
        mail_credentials::protect_smtp(disk, &mut s)?;
        return disk.save(&name, &s);
    }
    disk.save(&name, &s)
}
pub async fn health(http: &reqwest::Client, port: u16) -> Result<()> {
    let r = http
        .get(format!("http://127.0.0.1:{port}/api/health"))
        .send()
        .await?;
    ensure!(services::read_json(r).await?["ok"] == true);
    Ok(())
}
pub async fn backup(a: &App, port: u16) -> Result<()> {
    let args = env::args().skip(2).collect::<Vec<_>>();
    ensure!(args.len() >= 2);
    let latest = args[0].parse::<i64>()?;
    let volumes = args[1].parse::<u32>()?;
    ensure!(latest > 0 && latest <= now() + 300000 && volumes > 0);
    a.disk
        .save("stack-backup", &json!({"latest":latest,"volumes":volumes}))?;
    health(&a.http, port).await?;
    for id in &args[2..] {
        let s = managed(id);
        if s.is_object() {
            ensure!(services::inspect(a, &a.data(), id, &s, true).await["status"] == "up")
        }
    }
    Ok(())
}
pub async fn check(a: &App) -> Result<()> {
    let d = a.data();
    let list = services::all(a, &d, true).await;
    let only = env::args().any(|s| s == "--managed-only");
    if only {
        let ai = chatgpt::options(a, &d, &list);
        println!("Chat {}", st(&ai["chatStatus"]));
        if ai["needsStarter"] == true {
            println!("Hermes starter absent")
        }
        if list
            .iter()
            .any(|x| x["id"] == "ollama" && x["status"] == "up" && arr(&x["models"]).is_empty())
        {
            println!("Ollama empty")
        }
        if list.iter().any(|x| x["needsKey"] == true) {
            println!("n8n key absent")
        }
    }
    let mut down = false;
    for item in list {
        if item["shortcut"] == true {
            continue;
        }
        let id = st(&item["id"]);
        let status = st(&item["status"]);
        let name = if custom(id) { id } else { st(&item["name"]) };
        println!(
            "{name} {}",
            if status == "unknown" {
                "not configured"
            } else if item["partial"] == true {
                "partial"
            } else {
                status
            }
        );
        down |= status == "down" && (!only || managed(id).is_object())
    }
    ensure!(!down, "Service down");
    Ok(())
}
pub async fn client(disk: &Store, http: &reqwest::Client, port: u16) -> Result<()> {
    let args = env::args().skip(2).collect::<Vec<_>>();
    let action = args.first().context("action")?.as_str();
    let id = args.get(1).map_or("", String::as_str);
    ensure!(action == "list" || card(id));
    let (method, path) = match action {
        "discover" => ("POST", "services/discover".into()),
        "list" => ("GET", "services".into()),
        "report" => ("PUT", "reports/restic".into()),
        "hide" | "show" => ("PUT", format!("home/connections/{id}")),
        "test" | "save" => ("PUT", format!("services/{id}")),
        "remove" => ("DELETE", format!("services/{id}")),
        _ => bail!("Invalid action"),
    };
    let base = format!("http://127.0.0.1:{port}/api/");
    // Authenticate the local board before forwarding any stdin or session data.
    let key = disk.owner()?;
    let challenge = random();
    let proof = sign(&key, &format!("service-check:{challenge}"));
    let r = http
        .get(format!("{base}health?challenge={challenge}"))
        .send()
        .await?;
    ensure!(
        equals(st(&services::read_json(r).await?["proof"]), &proof),
        "Wrong board"
    );
    let expires = now() + 30000;
    let signature = sign(&key, &format!("web:{expires}"));
    let mut req = http
        .request(method.parse()?, format!("{base}{path}"))
        .header(hdr::COOKIE, format!("logios={expires}.{signature}"))
        .timeout(Duration::from_secs(30));
    if action == "test" {
        req = req.query(&[("test", "1")])
    }
    if let Some(replace) = args.get(2).filter(|s| !s.is_empty()) {
        req = req.query(&[("replace", replace)])
    }
    if matches!(action, "hide" | "show") {
        req = req.json(&json!({"visible":action=="show"}))
    }
    if matches!(action, "discover" | "test" | "save" | "report") {
        req = req.json(&serde_json::from_slice::<V>(&input()?)?)
    }
    let r = req.send().await?;
    if !r.status().is_success() {
        println!(
            "{}",
            json!({"ok":false,"error":"Check the service ID and configuration."})
        );
        bail!("Service request failed")
    }
    let data = services::read_json(r).await?;
    let result = match action {
        "discover" => json!({"ok":true,"paths":data["paths"]}),
        "list" => {
            let mut installed = vec![];
            let mut services = vec![];
            for s in arr(&data["services"]) {
                let id = st(&s["id"]);
                if s["installed"].is_object() {
                    let mut app = json!({"id":id});
                    merge(&mut app, s["installed"].clone());
                    installed.push(app)
                }
                if !card(id) || (s["status"] == "unknown" && s["paused"] != true) {
                    continue;
                }
                let visible = arr(&data["preferences"]["cards"])
                    .iter()
                    .find(|c| c["id"] == id)
                    .map(|c| &c["visible"]);
                let status = if s["paused"] == true {
                    "paused"
                } else if s["shortcut"] == true {
                    "shortcut"
                } else if s["partial"] == true {
                    "partial"
                } else {
                    st(&s["status"])
                };
                services.push(json!({"id":id,"name":s["name"],"status":status,"visible":visible}))
            }
            json!({"ok":true,"services":services,"installed":installed})
        }
        _ => json!({"ok":true,"id":field(&data,"id",id),"action":action,"partial":data["partial"]}),
    };
    println!("{result}");
    Ok(())
}
