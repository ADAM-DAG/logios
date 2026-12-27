// /v1/models advertises the gateway and its aliases. The provider inventory
// is separate. Only the authenticated, active provider is eligible for picks.
use super::*;

fn inventory(data: &V, aliases: &[V], secret: &str) -> Option<V> {
    let provider = st(&data["provider"]);
    let valid = |s: &str| {
        matches_re(r"^[A-Za-z0-9._:/+-]{1,160}$", s) && (secret.is_empty() || !s.contains(secret))
    };
    if !valid(provider) || !matches_re(r"^[A-Za-z0-9_-]+$", provider) {
        return None;
    }
    let source = arr(&data["providers"])
        .iter()
        .find(|p| p["is_current"] == true && p["authenticated"] == true && p["slug"] == provider)?;
    let mut names = HashSet::new();
    let choices: Vec<_> = arr(&source["models"])
        .iter()
        .filter_map(|m| {
            let name = st(m);
            if !valid(name)
                || aliases.contains(m)
                || arr(&source["unavailable_models"]).contains(m)
                || !names.insert(name)
            {
                return None;
            }
            let id = format!("hermes:pick/{provider}/{name}");
            if aliases.iter().any(|a| id == format!("hermes:{}", st(a))) {
                return None;
            }
            let label = format!("Hermes · {name}");
            Some(json!({"id":id,"name":name,"label":label,"hermesProvider":provider}))
        })
        .take(1024)
        .collect();
    let current = st(&data["model"]);
    let current = valid(current).then_some(current);
    Some(json!({"choices":choices,"current":current}))
}

pub async fn picker(a: &App, settings: &V, aliases: &[V], fresh: bool) -> V {
    let key = hash(format!("hermes-picker:{settings}:{}", json!(aliases)));
    if !fresh
        && let Some((until, value)) = a.cache.lock().await.get(&key)
        && *until > now()
    {
        return value.clone();
    }
    let task = services::get(
        a,
        "hermes",
        settings,
        "/api/model/options?include_unconfigured=false",
    );
    let result = match tokio::time::timeout(Duration::from_secs(2), task).await {
        Ok(Ok(data)) => inventory(&data, aliases, st(&settings["secret"])),
        _ => None,
    };
    // A legacy gateway still supports the default and named routes.
    let ttl = if result.is_some() { 60_000 } else { 10_000 };
    let value = result.unwrap_or_default();
    let mut cache = a.cache.lock().await;
    cache.retain(|_, (expiry, _)| *expiry > now());
    if cache.len() < 128 {
        cache.insert(key, (now() + ttl, value.clone()));
    }
    value
}
