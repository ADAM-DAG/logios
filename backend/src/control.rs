//! Logios actions have a closed vocabulary. Provider output can propose a
//! change, never authorize one. Pending plans live only in their chat run.
use super::*;
use serde::Deserialize;
use services::{config, inspect};

const CAPABILITIES: &[(&str, &str, &str)] = &[
    ("read", "Read mail", "ask"),
    ("draft", "Save reply drafts", "ask"),
    ("sort", "Organize mail", "ask"),
    ("server", "Dashboard host", "ask"),
    ("mac", "Connected Mac", "ask"),
    ("services", "Check services", "ask"),
    ("tasks", "Read connected tasks", "ask"),
    ("setup", "Review setup", "ask"),
    ("code", "Read Code activity", "ask"),
    ("note", "Pin notes to Home", "ask"),
    ("board", "Change Home cards", "ask"),
    ("alerts", "Change service alerts", "ask"),
    ("schedule", "Change briefing times", "ask"),
];
pub fn mode<'a>(d: &'a V, key: &str) -> &'a str {
    let default = CAPABILITIES
        .iter()
        .find(|c| c.0 == key)
        .map(|c| c.2)
        .unwrap_or(if key.starts_with("account-") {
            "ask"
        } else {
            "block"
        });
    match d["access"].get(key) {
        None => default,
        Some(value) => match st(value) {
            mode @ ("ask" | "allow") => mode,
            _ => "block",
        },
    }
}
fn entries(d: &V) -> Vec<V> {
    let mut list = CAPABILITIES
        .iter()
        .map(|(key, label, _)| json!({"key":key,"label":label,"mode":mode(d,key)}))
        .collect::<Vec<_>>();
    for acc in mail::accounts(d) {
        let key = format!("account-{}", mail::account_id(&acc));
        let locked = acc["google"].is_string() && acc["googleAI"] != true;
        list.push(json!({"key":key,"label":acc["user"],"locked":locked,"mode":if locked{"block"}else{mode(d,&key)}}))
    }
    list
}
pub fn access(a: &App, i: &Input) -> Result<Response> {
    if i.method == "PUT" {
        let key = st(&i.data["key"]);
        let choice = st(&i.data["mode"]);
        ensure!(matches!(choice, "allow" | "ask" | "block"));
        a.edit(|d| {
            ensure!(
                i.data["revision"] == d["accessRevision"]
                    && entries(d)
                        .iter()
                        .any(|e| e["key"] == key && e["locked"] != true)
            );
            d["access"][key] = json!(choice);
            d["accessRevision"] = json!(uid());
            if choice != "allow" {
                if let Some(id) = key.strip_prefix("account-") {
                    remove(&mut d["mailRules"], id)
                } else if matches!(key, "read" | "draft" | "sort") {
                    remove(d, "mailRules")
                }
            }
            Ok(())
        })?;
    } else if i.method != "GET" {
        return missing();
    }
    let d = a.data();
    reply(json!({"entries":entries(&d),"revision":d["accessRevision"]}))
}
pub fn scope(d: &V, session: &str) -> String {
    hash(
        json!([
            session,
            d["routes"],
            d["plugins"],
            mail::accounts(d),
            d["accessRevision"]
        ])
        .to_string(),
    )
}
pub struct Turn<'a> {
    pub app: &'a App,
    pub data: &'a V,
    pub route: &'a str,
    pub text: &'a str,
    pub session: &'a str,
    pub previous: V,
    pub job: &'a chat::Run,
    pub confirmed: bool,
    pub client: &'a str,
}
impl Turn<'_> {
    pub fn key(&self) -> String {
        scope(self.data, self.session)
    }
    pub fn current(&self) -> bool {
        scope(&self.app.data(), self.session) == self.key()
    }
    pub fn review(&self, plan: &V, description: &str) -> String {
        self.job.mail(
            json!({"confirm":true}),
            json!({"key":self.key(),"pending":plan,"question":self.text,"prior":self.previous}),
        );
        format!("{description} Allow this once?")
    }
    pub fn blocked(&self, what: &str) -> String {
        self.job.mail(json!({"open":"access"}), V::Null);
        format!("{what} is blocked. You can change this in Chat access.")
    }
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "lowercase", deny_unknown_fields)]
enum Action {
    Machines {
        #[serde(default)]
        machine: Option<String>,
    },
    Services,
    Tasks,
    Setup,
    Access,
    Code,
    Note {
        title: String,
        body: String,
    },
    Board {
        service: String,
        visible: bool,
    },
    Alerts {
        enabled: bool,
    },
    Schedule {
        times: Vec<String>,
        zone: String,
    },
}
fn validate(plan: &V) -> Result<Action> {
    let action: Action = serde_json::from_value(plan.clone())?;
    match &action {
        Action::Machines { machine: Some(m) } => {
            ensure!(matches!(m.as_str(), "server" | "mac" | "both"))
        }
        Action::Note { title, body } => ensure!(
            !title.trim().is_empty()
                && title.chars().count() <= 60
                && !body.trim().is_empty()
                && body.chars().count() <= 320
                && !title.contains(char::is_control)
                && !body.contains(char::is_control)
        ),
        Action::Board { service, .. } => {
            ensure!(services::card(service) && matches_re("^[a-z0-9-]{1,60}$", service))
        }
        Action::Schedule { times, zone } => {
            ensure!(
                times.len() <= 8
                    && times
                        .iter()
                        .all(|t| matches_re("^([01][0-9]|2[0-3]):[0-5][0-9]$", t))
            );
            zone.parse::<chrono_tz::Tz>()?;
        }
        _ => (),
    }
    Ok(action)
}
pub async fn ask(t: &Turn<'_>, approved: &V) -> Result<Option<String>> {
    let d = t.data;
    let previous = &t.previous;
    let text = t.text;
    if !t.confirmed && text == "Allow once" {
        return Ok(Some(
            "Ask again to review a fresh permission request.".into(),
        ));
    }
    let direct = mail::conversation::related(text, previous)
        && !matches_re(
            r"(?i)\b(set up|setup|install|connect|configure|permissions)\b",
            text,
        );
    if previous.is_null()
        && matches_re(
            r"^(Continue search for older results|Read message #|Show thread #|Draft a reply to message #)",
            text,
        )
    {
        return Ok(Some(
            "This search expired or access changed. Run the search again.".into(),
        ));
    }
    let plan = if !approved.is_null() {
        approved.clone()
    } else if text == "Check live stats for my Mac and Linux server." {
        json!({"action":"machines","machine":"both"})
    } else if text == "Check my connected services." {
        json!({"action":"services"})
    } else if text == "Show my open tasks." {
        json!({"action":"tasks"})
    } else if direct {
        json!({"action":"mail"})
    } else if t.route != d["routes"]["chat"] || matches!(t.route, "" | "off") {
        return Ok(None);
    } else {
        let prior = &previous["action"];
        let prompt = format!(
            r#"Choose one Logios action for this request. Return JSON only. No tools. For an unrelated question, general advice or unsupported changes return {{"action":"chat"}}. For a request about the user's own mail return {{"action":"mail"}}. Other exact shapes: {{"action":"code"}} (running and waiting Code threads), {{"action":"note","title":"short title","body":"plain text"}} (pin a static note on Home, maximum 60 title and 320 body characters), {{"action":"machines","machine":"both"}} (server, mac or both, for live CPU, disk, memory, uptime), {{"action":"tasks"}} (read Enkrio and Vikunja), {{"action":"services"}} (check health), {{"action":"access"}} (permissions), {{"action":"setup"}} (review configuration or connect tools), {{"action":"board","service":"enkrio","visible":true}} (show/hide a Home card by service id), {{"action":"alerts","enabled":true}} (service alerts), {{"action":"schedule","times":["09:00"],"zone":"Europe/Amsterdam"}} (replace briefing times, require explicit timezone and 24-hour times). Only propose a change when explicitly requested. Last action for follow-ups: {prior}. Request: {}"#,
            cut(text, 3000)
        );
        t.job.activity("Understanding your request");
        let raw = chat::isolated(t.app, d, &prompt).await?;
        let Ok(parsed) = mail::conversation::parse(&raw) else {
            return Ok(None);
        };
        parsed
    };
    if plan["action"] == "mail" {
        return mail::conversation::ask(t, &plan, direct).await;
    }
    if !plan["action"].is_string() || plan["action"] == "chat" {
        return Ok(None);
    }
    let Ok(action) = validate(&plan) else {
        return Ok(Some("I couldn’t verify that request. No changes were made. Try naming one action and its target.".into()));
    };
    if t.route != d["routes"]["chat"] {
        return Ok(Some("Use your default chat model to manage Logios.".into()));
    }
    let mut keys = vec![];
    let mut denied = vec![];
    let (description, open) = match &action {
        Action::Code => {
            keys.push("code");
            ("Read the current Code activity report.".into(), "code")
        }
        Action::Note { title, body } => {
            keys.push("note");
            (format!("Pin “{title}” on Home?\n{body}"), "home")
        }
        Action::Access => {
            t.job.mail(json!({"open":"access"}), V::Null);
            return Ok(Some(
                "Review which accounts, machines and actions chat can use.".into(),
            ));
        }
        Action::Machines { machine } => {
            let target = machine.as_deref().unwrap_or("both");
            let local_mac = cfg!(target_os = "macos") && mac_stats(t.app, t.client).is_null();
            for k in ["server", "mac"] {
                if local_mac && k == "mac" {
                    continue;
                }
                if target == "both" || target == k || (local_mac && target == "mac") {
                    if mode(d, k) == "block" {
                        denied.push(k)
                    } else {
                        keys.push(k)
                    }
                }
            }
            if keys.is_empty() {
                return Ok(Some(t.blocked("Machine access")));
            }
            (
                format!(
                    "Read CPU, memory, disk, load and uptime for {}.",
                    keys.iter()
                        .map(|k| if *k == "server" {
                            "the dashboard host"
                        } else {
                            "the connected Mac"
                        })
                        .collect::<Vec<_>>()
                        .join(" and ")
                ),
                "machines",
            )
        }
        Action::Tasks => {
            keys.push("tasks");
            (
                "Read open tasks from your connected task lists.".into(),
                "home",
            )
        }
        Action::Services => {
            keys.push("services");
            ("Check the health of connected services.".into(), "services")
        }
        Action::Setup => {
            keys.push("setup");
            ("Review model defaults and connected tools.".into(), "setup")
        }
        Action::Alerts { enabled } => {
            keys.push("alerts");
            (
                format!(
                    "Turn service alerts {}.",
                    if *enabled { "on" } else { "off" }
                ),
                "alerts",
            )
        }
        Action::Board { service, visible } => {
            if config(d, service).is_null() {
                return Ok(Some("Connect that service in Settings first.".into()));
            }
            keys.push("board");
            (
                format!(
                    "{} {service} on Home.",
                    if *visible { "Show" } else { "Hide" }
                ),
                "home",
            )
        }
        Action::Schedule { times, zone } => {
            keys.push("schedule");
            (
                if times.is_empty() {
                    "Stop scheduled briefings.".into()
                } else {
                    format!("Replace briefing times with {} ({zone}).", times.join(", "))
                },
                "schedule",
            )
        }
    };
    if keys.iter().any(|k| mode(d, k) == "block") {
        return Ok(Some(t.blocked("This action")));
    }
    if !t.confirmed && keys.iter().any(|k| mode(d, k) == "ask") {
        return Ok(Some(t.review(&plan, &description)));
    }
    ensure!(t.current());
    t.job.activity("Checking Logios");
    let mut facts = vec![];
    match action {
        Action::Code => {
            let report = tokio::task::spawn_blocking(telemetry::load)
                .await?
                .unwrap_or_default();
            if report["codeAvailable"] != true {
                facts.push(
                    "No Code report available. Check report sharing on the dashboard host.".into(),
                )
            } else {
                if report["at"].as_i64().is_none_or(|at| at < now() - 300000) {
                    facts.push("This report may be out of date.".into())
                }
                let threads = arr(&report["threads"])
                    .iter()
                    .filter(|v| matches!(st(&v["status"]), "running" | "waiting"))
                    .collect::<Vec<_>>();
                facts.push(format!(
                    "{} active threads · {} started today",
                    threads.len(),
                    report["startedToday"]
                ));
                for row in threads.iter().take(12) {
                    facts.push(format!(
                        "{} · {}",
                        st(&row["status"]),
                        cut(st(&row["title"]), 120)
                    ))
                }
            }
        }
        Action::Machines { .. } => {
            for key in keys {
                let stats = if key == "server" {
                    overview::stats(t.app)?
                } else {
                    mac_stats(t.app, t.client)
                };
                let name = if key == "mac" {
                    "Connected Mac"
                } else if cfg!(target_os = "macos") {
                    "This Mac"
                } else {
                    "Linux server"
                };
                let age = stats["reportedAt"].as_i64().map(|at| now() - at);
                if age.is_none_or(|ms| ms > 45000) {
                    facts.push(format!(
                        "{name} · {}. Use Share Mac stats in the Mac app.",
                        if age.is_some() {
                            "last reading is stale"
                        } else {
                            "no reading"
                        }
                    ));
                    continue;
                }
                let gb = |key: &str| stats[key].as_f64().unwrap_or_default() / 1073741824.;
                facts.push(format!("{name} · CPU {:.0}% · memory {:.1}/{:.1} GiB · disk {:.1}/{:.1} GiB · load {:.2} · up {} h",
                    stats["cpuFraction"].as_f64().unwrap_or_default()*100.,gb("memUsed"),gb("memTotal"),gb("diskUsed"),gb("diskTotal"),stats["load"][0].as_f64().unwrap_or_default(),stats["uptimeSec"].as_u64().unwrap_or_default()/3600));
            }
            for k in denied {
                facts.push(format!("{k} · access blocked"))
            }
        }
        Action::Tasks => {
            for id in ["enkrio", "vikunja"] {
                let c = config(d, id);
                if c.is_null() {
                    continue;
                }
                let info = inspect(t.app, d, id, &c, true).await;
                facts.push(format!(
                    "{id} · {}",
                    if info["status"] == "up" {
                        st(&info["detail"])
                    } else {
                        "unavailable"
                    }
                ));
                for row in arr(&info["panel"]["rows"]) {
                    let due = row["due"]
                        .as_i64()
                        .and_then(chrono::DateTime::from_timestamp_millis)
                        .map(|t| format!(" · {}", t.format("%Y-%m-%d")))
                        .unwrap_or_default();
                    facts.push(format!("• {}{due}", st(&row["title"])));
                }
            }
            if facts.is_empty() {
                facts.push("Connect Enkrio or Vikunja in Settings to see open tasks.".into())
            } else {
                facts.push("Showing the Home preview. Task connections are read-only.".into())
            }
        }
        Action::Services => {
            let ids = services::CATALOG.as_object().unwrap().keys().chain(
                d["plugins"]
                    .as_object()
                    .into_iter()
                    .flat_map(|o| o.keys())
                    .filter(|id| services::custom(id)),
            );
            let checks = join_all(
                ids.filter(|id| !matches!(id.as_str(), "mail" | "enkrio" | "vikunja"))
                    .map(|id| async move {
                        let row = inspect(t.app, d, id, &config(d, id), true).await;
                        (id, row)
                    }),
            )
            .await;
            for (id, row) in checks {
                if row["status"] != "unknown" {
                    facts.push(format!("{id} · {}", st(&row["status"])))
                }
            }
            facts.push("Mail and tasks have separate access controls.".into());
        }
        Action::Setup => {
            for key in ["chat", "mail", "vision", "widgets"] {
                facts.push(format!("{key} · {}", field(&d["routes"], key, "off")))
            }
            facts.push("Review the setup plan before installing or connecting anything.".into())
        }
        _ => {
            t.app.edit(|s| {
                ensure!(scope(s, t.session) == t.key());
                match action {
                    Action::Note { title, body } => {
                        let html = format!(
                            "<h1>{}</h1><p>{}</p>",
                            html_escape::encode_text(&title),
                            html_escape::encode_text(&body)
                        );
                        widgets::put(s, &uid(), &title, &html, "medium")?;
                    }
                    Action::Board { service, visible } => {
                        let mut hidden = arr(&s["hiddenCards"]).to_vec();
                        hidden.retain(|v| *v != service);
                        if !visible {
                            hidden.push(json!(service))
                        }
                        s["hiddenCards"] = json!(hidden)
                    }
                    Action::Alerts { enabled } => {
                        s["serviceAlerts"] = json!(enabled);
                        s["alertRevision"] = json!(uid())
                    }
                    Action::Schedule { mut times, zone } => {
                        times.sort();
                        times.dedup();
                        s["schedule"] =
                            json!({"times":times,"zone":zone,"last":s["schedule"]["last"]})
                    }
                    _ => unreachable!(),
                }
                Ok(())
            })?;
            if plan["action"] == "note" {
                push::widgets(t.app.clone());
                facts.push("Note pinned to Home.".into())
            } else {
                facts.push(format!("Saved · {description}"));
            }
        }
    }
    ensure!(t.current());
    t.job.mail(
        json!({"open":open,"goal":if open=="setup"{cut(text,600)}else{String::new()}}),
        json!({"key":t.key(),"action":plan}),
    );
    Ok(Some(facts.join("\n")))
}

// Short-lived and private to the Mac window's authenticated session. A
// dashboard snapshot or chat request from another device cannot see it.
pub fn mac_stats(a: &App, client: &str) -> V {
    let mut readings = a.mac_readings.lock().unwrap();
    readings.retain(|_, s| s["reportedAt"].as_i64().is_some_and(|t| t > now() - 300000));
    readings.get(client).cloned().unwrap_or_default()
}
pub fn mac_report(a: &App, i: &Input) -> Result<Response> {
    let client = cookie(&i.h, "logios");
    ensure!(
        a.mail_keys
            .lock()
            .unwrap()
            .get(client)
            .is_some_and(|(expiry, _)| *expiry > now())
    );
    let mut readings = a.mac_readings.lock().unwrap();
    if i.method == "DELETE" {
        readings.remove(client);
        return ok();
    }
    let v = &i.data;
    let mut s = json!({"reportedAt":now()});
    for k in [
        "memUsed",
        "memTotal",
        "diskUsed",
        "diskTotal",
        "cores",
        "uptimeSec",
    ] {
        ensure!(v[k].is_u64());
        s[k] = v[k].clone()
    }
    ensure!(
        v["cpuFraction"]
            .as_f64()
            .is_some_and(|x| (0.0..=1.0).contains(&x))
            && arr(&v["load"]).len() == 3
            && arr(&v["load"]).iter().all(V::is_number)
    );
    s["cpuFraction"] = v["cpuFraction"].clone();
    s["load"] = v["load"].clone();
    readings.retain(|_, s| s["reportedAt"].as_i64().is_some_and(|t| t > now() - 300000));
    ensure!(readings.len() < 64 || readings.contains_key(client));
    readings.insert(client.into(), s);
    ok()
}
pub fn append_mac(a: &App, i: &Input, snap: &mut V) {
    let stats = mac_stats(a, cookie(&i.h, "logios"));
    if let Some(at) = stats["reportedAt"].as_i64() {
        let live = now() - at < 45000;
        snap["machines"].as_array_mut().unwrap().push(json!({
            "id":"connected-mac","name":"This Mac","kind":"laptop","os":"macOS","primary":true,
            "ip":"","online":live,"lastSeen":at,"stats":stats
        }));
    }
}

#[cfg(test)]
mod access_tests {
    use super::*;

    #[test]
    fn mac_reports_cannot_control_input_or_read_the_clipboard() {
        assert!(validate(&json!({"action":"machines","machine":"mac"})).is_ok());
        for command in [
            "clipboard",
            "paste",
            "keyboard",
            "screenshot",
            "terminal",
            "send",
        ] {
            assert!(validate(&json!({"action":command})).is_err());
            assert!(
                validate(&json!({"action":"machines","machine":"mac","command":command})).is_err()
            );
            assert_eq!(mode(&V::Null, command), "block");
        }
    }

    #[test]
    fn missing_permissions_ask_and_malformed_choices_block() {
        for key in ["read", "draft", "sort", "account-example", "mac"] {
            assert_eq!(mode(&V::Null, key), "ask");
            assert_eq!(mode(&json!({"access":{(key):true}}), key), "block");
            assert_eq!(mode(&json!({"access":{(key):"allow"}}), key), "allow");
        }
    }
}
