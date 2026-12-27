//! Authenticated encryption for mailbox passwords and Gmail grants.
use super::*;
use ring::{
    aead,
    rand::{SecureRandom, SystemRandom},
};
use std::os::unix::fs::OpenOptionsExt;
const FILE: &str = "mail-key.json";
const BOX: &str = "mailPasswordV1";

fn key(disk: &Store, file: &str, create: bool) -> Result<aead::LessSafeKey> {
    let mut stored = disk.read(file)?;
    if create && stored.is_null() {
        // A missing key after a restore must not split a profile across keys.
        let settings = disk.read("settings.json")?;
        let accounts = arr(&settings["accounts"])
            .iter()
            .chain(settings["plugins"].get("mail"));
        if file == profile::KEY {
            ensure!(
                !profile::has_encrypted_records(disk)?,
                "Restore the original profile key"
            );
        } else if file == FILE {
            ensure!(disk.read("smtp.json")?.get(BOX).is_none());
            ensure!(
                !accounts
                    .into_iter()
                    .any(|v| v.get(BOX).is_some() || v["smtp"].get(BOX).is_some())
            );
        } else {
            ensure!(!accounts.into_iter().any(|v| v["google"].is_string()));
        }
        stored = json!(random());
        // Never replace a key if two processes provision the first account.
        let mut f = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(disk.home.join(file))?;
        serde_json::to_writer(&mut f, &stored)?;
        f.sync_all()?;
        std::fs::File::open(&disk.home)?.sync_all()?;
    }
    let k = aead::UnboundKey::new(&aead::AES_256_GCM, &hex::decode(st(&stored))?)
        .map_err(|_| anyhow::anyhow!("key"))?;
    Ok(aead::LessSafeKey::new(k))
}
pub fn seal(disk: &Store, file: &str, context: &str, value: &V) -> Result<String> {
    let mut nonce = [0u8; 12];
    SystemRandom::new()
        .fill(&mut nonce)
        .map_err(|_| anyhow::anyhow!("nonce"))?;
    let mut buf = serde_json::to_vec(value)?;
    key(disk, file, true)?
        .seal_in_place_append_tag(
            aead::Nonce::assume_unique_for_key(nonce),
            aead::Aad::from(context.as_bytes()),
            &mut buf,
        )
        .map_err(|_| anyhow::anyhow!("seal"))?;
    Ok(B64.encode([nonce.as_slice(), buf.as_slice()].concat()))
}
pub fn open(disk: &Store, file: &str, context: &str, encoded: &str) -> Result<V> {
    let mut buf = B64.decode(encoded)?;
    ensure!(buf.len() > 28);
    let (nonce, data) = buf.split_at_mut(12);
    let bytes = key(disk, file, false)?
        .open_in_place(
            aead::Nonce::assume_unique_for_key(nonce.try_into()?),
            aead::Aad::from(context.as_bytes()),
            data,
        )
        .map_err(|_| anyhow::anyhow!("credential unavailable"))?;
    Ok(serde_json::from_slice(bytes)?)
}

// Bind each encrypted value to its protocol, login, server and sender. Changing
// the server in settings must never redirect an existing password.
fn context(v: &V, field: &str) -> String {
    json!([BOX, field, v["host"], v["user"], v["from"]]).to_string()
}

pub fn password(disk: &Store, v: &V, field: &str) -> Result<String> {
    ensure!(v[field].is_null());
    let plain = open(disk, FILE, &context(v, field), st(&v[BOX]))?;
    ensure!(!st(&plain).is_empty());
    Ok(st(&plain).to_owned())
}
fn protect(disk: &Store, v: &mut V, field: &str) -> Result<bool> {
    if v.get(BOX).is_some() {
        password(disk, v, field)?;
        return Ok(false);
    }
    if v[field].is_null() {
        return Ok(false);
    }
    ensure!(!st(&v[field]).is_empty());
    let encrypted = seal(disk, FILE, &context(v, field), &v[field])?;
    v[BOX] = json!(encrypted);
    remove(v, field);
    Ok(true)
}
pub fn protect_smtp(disk: &Store, v: &mut V) -> Result<bool> {
    protect(disk, v, "password")
}
pub fn protect_account(disk: &Store, v: &mut V) -> Result<bool> {
    let mut changed = protect(disk, v, "secret")?;
    if let Some(smtp) = v.get_mut("smtp") {
        changed |= protect_smtp(disk, smtp)?;
    }
    Ok(changed)
}
pub fn migrate(disk: &Store, data: &mut V) -> Result<()> {
    // The dashboard holds board.lock. Provisioning can run separately.
    let _guard = disk.lock("smtp.lock")?;
    let mut smtp = disk.read("smtp.json")?;
    let mut changed = false;
    if let Some(list) = data["accounts"].as_array_mut() {
        for account in list {
            changed |= protect_account(disk, account)?;
        }
    }
    if let Some(old) = data["plugins"].get_mut("mail") {
        changed |= protect_account(disk, old)?;
    }
    let smtp_changed = protect_smtp(disk, &mut smtp)?;
    if changed {
        disk.save_settings(data)?;
    }
    if smtp_changed {
        disk.save("smtp.json", &smtp)?;
    }
    Ok(())
}
