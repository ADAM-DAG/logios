//! Keep connector and notification credentials out of standalone settings copies.
//! The whole profile (including the separate key) is still sensitive.
use super::*;

pub const KEY: &str = "profile-key.json";
const BOX: &str = "profileSecretsV1";
const SETTINGS: &str = "settings.json";
const DEVICES: [&str; 2] = ["devices", "widgetDevices"];

pub fn has_encrypted_records(disk: &Store) -> Result<bool> {
    for name in [SETTINGS, "web-push.json", "chatgpt.json"] {
        if disk.read(name)?.get(BOX).is_some() {
            return Ok(true);
        }
    }
    Ok(false)
}

// A saved credential cannot silently follow edits to a URL or authentication type.
fn destination(s: &V) -> V {
    json!([
        s["url"],
        s["endpoint"],
        s["auth"],
        s["localApp"],
        s["repo"],
        s["tokenId"]
    ])
}

impl Store {
    fn lock_value(&self, name: &str, value: &V) -> Result<V> {
        let context = format!("{BOX}:{name}");
        Ok(json!({(BOX): mail_credentials::seal(self, KEY, &context, value)?}))
    }

    pub fn save_private(&self, name: &str, value: &V) -> Result<()> {
        if value.is_null() {
            return self.save(name, value);
        }
        self.save(name, &self.lock_value(name, value)?)
    }

    pub fn read_private(&self, name: &str) -> Result<V> {
        let document = self.read(name)?;
        match document.get(BOX) {
            None => Ok(document), // pre-upgrade profile
            Some(value) => mail_credentials::open(self, KEY, &format!("{BOX}:{name}"), st(value)),
        }
    }

    pub fn migrate_private(&self, name: &str) -> Result<()> {
        let value = self.read(name)?;
        if !value.is_null() && value.get(BOX).is_none() {
            self.save_private(name, &value)?;
        }
        Ok(())
    }

    pub fn save_settings(&self, data: &V) -> Result<()> {
        let mut public = data.clone();
        ensure!(public.get(BOX).is_none());
        let mut private = json!({});
        for (id, config) in public["plugins"].as_object_mut().context("plugins")? {
            if id != "mail" && !st(&config["secret"]).is_empty() {
                private["plugins"][id] =
                    json!({"destination":destination(config), "secret":config["secret"]});
                remove(config, "secret");
            }
        }
        for field in DEVICES {
            if !arr(&public[field]).is_empty() {
                private[field] = public[field].take();
                public[field] = json!([]);
            }
        }
        if private != json!({}) {
            public[BOX] = self.lock_value(SETTINGS, &private)?[BOX].take();
        }
        self.save(SETTINGS, &public)
    }

    // Return true if a legacy profile needs an atomic rewrite after validation.
    pub fn unlock_settings(&self, data: &mut V) -> Result<bool> {
        let migrate = vals(&data["plugins"]).any(|s| !st(&s["secret"]).is_empty())
            || DEVICES.iter().any(|&key| !arr(&data[key]).is_empty());
        let Some(encoded) = data.get(BOX) else {
            return Ok(migrate);
        };
        let private = mail_credentials::open(self, KEY, &format!("{BOX}:{SETTINGS}"), st(encoded))?;
        if let Some(plugins) = private["plugins"].as_object() {
            for (id, saved) in plugins {
                let config = &mut data["plugins"][id];
                ensure!(
                    config.is_object()
                        && config.get("secret").is_none()
                        && destination(config) == saved["destination"],
                    "Connector changed"
                );
                config["secret"] = saved["secret"].clone();
            }
        }
        for field in DEVICES {
            if private.get(field).is_some() {
                ensure!(arr(&data[field]).is_empty() && private[field].is_array());
                data[field] = private[field].clone();
            }
        }
        remove(data, BOX);
        Ok(migrate)
    }
}
