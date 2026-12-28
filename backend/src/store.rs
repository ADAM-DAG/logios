use super::*;
use ring::{
    digest, hmac,
    rand::{SecureRandom, SystemRandom},
};
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
use std::path::PathBuf;
use subtle::ConstantTimeEq;

pub fn random() -> String {
    let mut data = [0u8; 32];
    SystemRandom::new().fill(&mut data).expect("OS randomness");
    hex::encode(data)
}
pub fn hash(data: impl AsRef<[u8]>) -> String {
    hex::encode(digest::digest(&digest::SHA256, data.as_ref()))
}
pub fn sign(key: &str, msg: &str) -> String {
    hex::encode(hmac::sign(
        &hmac::Key::new(hmac::HMAC_SHA256, key.as_bytes()),
        msg.as_bytes(),
    ))
}
pub fn equals(a: &str, b: &str) -> bool {
    !a.is_empty() && bool::from(a.as_bytes().ct_eq(b.as_bytes()))
}
pub fn hex_id(s: &str, len: usize) -> bool {
    s.len() == len
        && s.bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}
pub struct Store {
    pub home: PathBuf,
}
impl Store {
    pub fn open() -> Result<Self> {
        let path = if let Some(h) = env::var_os("LOGIOS_HOME") {
            PathBuf::from(h)
        } else {
            PathBuf::from(env::var("HOME")?).join(".local/share/logios-rust")
        };
        ensure!(path.is_absolute(), "Use an absolute profile directory");
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(&path)?;
        let home = path.canonicalize()?;
        let cwd = env::current_dir()?;
        let project = cwd.join("package.json").is_file() || cwd.join("Cargo.toml").is_file();
        ensure!(
            !(project && home.starts_with(cwd))
                && !home.starts_with(env::current_exe()?.parent().unwrap()),
            "Keep data outside the application folder"
        );
        ensure!(
            fs::metadata(&home)?.permissions().mode() & 0o077 == 0,
            "Use a private profile directory with permissions 700"
        );
        Ok(Self { home })
    }
    pub fn lock(&self, name: &str) -> Result<File> {
        let f = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .mode(0o600)
            .open(self.home.join(name))?;
        fs2::FileExt::try_lock_exclusive(&f)?;
        Ok(f)
    }
    pub fn read(&self, name: &str) -> Result<V> {
        match fs::read(self.home.join(name)) {
            Ok(b) => Ok(serde_json::from_slice(&b)?),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(V::Null),
            Err(e) => Err(e.into()),
        }
    }
    pub fn save(&self, name: &str, data: &V) -> Result<()> {
        self.write(name, &serde_json::to_vec(data)?)
    }
    pub fn write(&self, name: &str, data: &[u8]) -> Result<()> {
        let tmp = self.home.join(format!("{name}.{}", random()));
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&tmp)?;
        file.write_all(data)?;
        file.sync_all()?;
        fs::rename(tmp, self.home.join(name))?;
        Ok(())
    }
    pub fn owner(&self) -> Result<String> {
        let k = self.read("owner")?;
        let k = st(&k);
        ensure!(hex_id(k, 64));
        Ok(k.to_owned())
    }
    pub fn init(&self) -> Result<()> {
        if !self.home.join("owner").exists() {
            self.save("owner", &json!(random()))?;
        }
        self.owner()?;
        Ok(())
    }
    pub fn ticket(&self) -> Result<String> {
        let _l = self.lock("auth.lock")?;
        let owner = self.owner()?;
        let token = random();
        let proof = sign(&owner, &format!("ticket:{token}"));
        self.save("setup-ticket", &json!({"proof":proof,"until":now()+60_000}))?;
        Ok(token)
    }
    pub fn login(&self, input: &V) -> Result<String> {
        let _l = self.lock("auth.lock")?;
        let key = self.owner()?;
        let t = self.read("setup-ticket")?;
        let ticket = st(&input["ticket"]);
        if t["until"].as_i64().unwrap_or_default() > now()
            && hex_id(ticket, 64)
            && equals(&sign(&key, &format!("ticket:{ticket}")), st(&t["proof"]))
        {
            self.save("setup-ticket", &V::Null)?
        } else if input.get("macMailKey").is_some() || !equals(st(&input["key"]), &key) {
            return fail(401, "Incorrect access key");
        }
        let expiry = now() + 604_800_000;
        // Bind Mac approval keys to unique sessions even for simultaneous logins.
        let tag = format!("{expiry}.{}", random());
        Ok(format!("{tag}.{}", sign(&key, &format!("web:{tag}"))))
    }
    fn web_expiry(key: &str, token: &str) -> Option<i64> {
        let (tag, signature) = token.rsplit_once('.')?;
        let expiry = tag.split('.').next()?.parse::<i64>().ok()?;
        (expiry > now() && equals(signature, &sign(key, &format!("web:{tag}")))).then_some(expiry)
    }
    pub fn authorized(&self, h: &HeaderMap) -> Result<bool> {
        let key = self.owner()?;
        let token = cookie(h, "logios");
        if equals(header(h, "authorization"), &format!("Bearer {key}")) {
            // Never let a bearer request select an arbitrary browser/phone job.
            return Ok(token.is_empty());
        }
        Ok(Self::web_expiry(&key, token).is_some()
            && self
                .read("revoked-sessions.json")?
                .get(hash(token))
                .is_none())
    }
    pub fn logout(&self, token: &str) -> Result<()> {
        if token.is_empty() {
            return Ok(());
        }
        let _guard = self.lock("auth.lock")?;
        let Some(expiry) = Self::web_expiry(&self.owner()?, token) else {
            return Ok(());
        };
        // Keep only the digest of this login until it would have expired.
        let mut revoked = self.read("revoked-sessions.json")?;
        revoked[hash(token)] = json!(expiry);
        let t = now();
        revoked
            .as_object_mut()
            .context("Invalid sessions")?
            .retain(|_, expiry| expiry.as_i64().unwrap_or_default() > t);
        self.save("revoked-sessions.json", &revoked)
    }
    pub fn cli(&self, cmd: &str) -> Result<()> {
        match cmd {
            "phone-pair" | "phone-revoke" => return phone::manage(self, cmd),
            "key" => println!("{}", self.owner()?),
            "ticket" => println!("{}", self.ticket()?),
            "rotate" => {
                let _l = self.lock("auth.lock")?;
                self.save("setup-ticket", &V::Null)?;
                self.save("web-push.json", &V::Null)?;
                self.save("owner", &json!(random()))?;
                println!("{}", self.owner()?)
            }
            "trust" => {
                let id = env::args().nth(2).context("Device ID required")?;
                ensure!(
                    hex_id(&id, 16) && self.read("settings.json")?["phones"][&id].is_string(),
                    "Unknown device"
                );
                self.save("trusted", &json!(id))?
            }
            "revoke" => self.save("trusted", &V::Null)?,
            _ => bail!("Expected serve, start, key, ticket, rotate, trust or revoke"),
        };
        Ok(())
    }
}
