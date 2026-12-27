// Local CLI only. The native window confirms the destination before SSH.
// No HTTP routes or arbitrary commands are exposed to the dashboard.
use super::*;
use std::{fs, net::Ipv4Addr, process::Stdio};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::UdpSocket,
    process::Command,
    time::{Instant, timeout},
};

fn valid_host(host: &str) -> bool {
    host.len() <= 255
        && regex::Regex::new(r"^(?:[a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9][a-zA-Z0-9_.-]*$")
            .unwrap()
            .is_match(host)
}

fn ed25519(key: &str) -> Result<Vec<u8>> {
    let bytes = STANDARD.decode(key)?;
    ensure!(bytes.len() == 51 && bytes.starts_with(b"\0\0\0\x0bssh-ed25519\0\0\0 "));
    Ok(bytes)
}

async fn export(disk: &Store, ip: &str) -> Result<V> {
    ensure!(ip.parse::<Ipv4Addr>()?.is_private());
    let id = random();
    let path = disk.home.join(format!("linux-{id}"));
    let status = Command::new("/usr/bin/ssh-keygen")
        .args(["-q", "-t", "ed25519", "-C", "Logios", "-N", "", "-f"])
        .arg(&path)
        .stdin(Stdio::null())
        .kill_on_drop(true)
        .status()
        .await?;
    ensure!(status.success());
    let public = fs::read_to_string(path.with_extension("pub"))?;
    let key_id = hash(ed25519(public.split_whitespace().nth(1).context("key")?)?);
    let public = format!("{}-{}", public.trim(), &key_id[..16]);
    let secret = random();
    let expires = now() / 1000 + 1800;
    disk.save(
        "linux-pending",
        &json!({"id":id,"secret":secret,"expires":expires,"ip":ip}),
    )?;
    let template = include_str!("pair_linux.py");
    let script = template.replace(
        "__PAIRING__",
        &json!([ip, secret, public.trim(), expires]).to_string(),
    );
    Ok(json!({"script":script,"key":&key_id[..16]}))
}

fn authenticate<'a>(
    message: &'a str,
    sender: Ipv4Addr,
    secret: &str,
    code: &str,
) -> Result<(&'a str, &'a str, String)> {
    let (body, mac) = message.rsplit_once(' ').context("packet")?;
    let (host, key) = body.split_once(' ').context("destination")?;
    let (_, ip) = host.split_once('@').context("user")?;
    ensure!(sender.is_private() && ip == sender.to_string() && valid_host(host));
    ensure!(equals(mac, &sign(secret, &format!("{body} {code}"))));
    ed25519(key)?;
    Ok((host, key, sign(secret, &format!("accept {body} {code}"))))
}

async fn pair(disk: &Store, code: &str) -> Result<V> {
    ensure!(code.len() == 6 && code.bytes().all(|c| c.is_ascii_digit()));
    let session = disk.read("linux-pending")?;
    let expires = session["expires"].as_i64().unwrap_or_default();
    if expires <= now() / 1000 {
        return Ok(json!({"error":"Save a new helper. This one has expired or was already used."}));
    }
    let id = st(&session["id"]);
    let secret = st(&session["secret"]);
    ensure!(hex_id(id, 64) && hex_id(secret, 64));
    let local = st(&session["ip"]).parse::<Ipv4Addr>()?;
    let socket = UdpSocket::bind((local, 43726)).await?;
    let end = Instant::now() + Duration::from_secs(8);
    let mut buffer = [0; 512];
    while let Ok(packet) = tokio::time::timeout_at(end, socket.recv_from(&mut buffer)).await {
        let (size, from) = packet?;
        let std::net::IpAddr::V4(sender) = from.ip() else {
            continue;
        };
        let Ok(message) = std::str::from_utf8(&buffer[..size]) else {
            continue;
        };
        let Ok((host, key, ack)) = authenticate(message, sender, secret, code) else {
            continue;
        };
        ensure!(expires > now() / 1000);
        let pin = format!("linux-{}", hash(host));
        let known = format!("{sender} ssh-ed25519 {key}\n");
        if disk.home.join(&pin).exists() && fs::read_to_string(disk.home.join(&pin))? != known {
            return Ok(
                json!({"error":"This address has a different SSH host key. Verify the computer in person before using a new address."}),
            );
        }
        disk.write(&pin, known.as_bytes())?;
        disk.write(&format!("{pin}.id"), id.as_bytes())?;
        disk.save("linux-pending", &V::Null)?;
        for _ in 0..3 {
            socket.send_to(ack.as_bytes(), from).await?;
        }
        drop(socket);
        tokio::time::sleep(Duration::from_millis(750)).await;
        return check(disk, host).await;
    }
    Ok(
        json!({"error":"No match. Check the code, keep the helper running and allow local network access on the same network."}),
    )
}

// Keep these options in sync with installer.remote.ssh_base. Unpaired aliases
// retain the owner's SSH config. Paired hosts trust only the key from the helper.
fn ssh(disk: &Store, host: &str) -> Result<Command> {
    ensure!(valid_host(host));
    let mut cmd = Command::new("/usr/bin/ssh");
    let pin = format!("linux-{}", hash(host));
    let path = disk.home.join(&pin);
    if path.try_exists()? {
        let id = fs::read_to_string(disk.home.join(format!("{pin}.id")))?;
        ensure!(hex_id(&id, 64));
        let known = path.to_str().context("profile")?;
        ensure!(!known.contains(['"', '\\', '\n', '\r', '$']));
        cmd.args([
            "-F",
            "/dev/null",
            "-o",
            "IdentitiesOnly=yes",
            "-o",
            "IdentityAgent=none",
            "-o",
            "GlobalKnownHostsFile=/dev/null",
            "-o",
        ])
        .arg(format!(
            "UserKnownHostsFile=\"{}\"",
            known.replace('%', "%%")
        ))
        .arg("-i")
        .arg(disk.home.join(format!("linux-{id}")));
    }
    cmd.args([
        "-T",
        "-o",
        "BatchMode=yes",
        "-o",
        "StrictHostKeyChecking=yes",
        "-o",
        "ConnectTimeout=6",
        "-o",
        "ForwardAgent=no",
        "-o",
        "ClearAllForwardings=yes",
        "-o",
        "ControlPath=none",
        host,
        "python3 -I -",
    ])
    .kill_on_drop(true)
    .stdin(Stdio::piped())
    .stdout(Stdio::piped())
    .stderr(Stdio::null());
    Ok(cmd)
}

async fn check(disk: &Store, host: &str) -> Result<V> {
    let mut child = ssh(disk, host)?.spawn()?;
    let probe = async {
        child
            .stdin
            .take()
            .context("stdin")?
            .write_all(include_bytes!("server_check.py"))
            .await?;
        let mut bytes = Vec::new();
        child
            .stdout
            .take()
            .context("stdout")?
            .take(8193)
            .read_to_end(&mut bytes)
            .await?;
        ensure!(bytes.len() <= 8192 && child.wait().await?.success());
        let inventory: V = serde_json::from_slice(&bytes)?;
        ensure!(inventory["linux"] == true);
        for field in ["arch", "gpu", "docker", "lid"] {
            ensure!(inventory[field].as_str().is_some_and(|s| s.len() <= 512));
        }
        for field in ["cores", "memory", "disk", "available"] {
            ensure!(inventory[field].is_null() || inventory[field].is_u64());
        }
        for field in ["battery", "dockerDisk", "python", "compose"] {
            ensure!(inventory[field].is_boolean());
        }
        Ok::<_, anyhow::Error>(inventory)
    };
    Ok(match timeout(Duration::from_secs(22), probe).await {
        Ok(Ok(inventory)) => json!({"host":host,"inventory":inventory}),
        _ => {
            json!({"host":host,"error":"Couldn’t check Linux. Verify SSH key access, the host fingerprint and Python 3, then retry."})
        }
    })
}

pub async fn run(disk: &Store) -> Result<()> {
    let _lock = disk.lock("linux-setup.lock")?;
    let request: V = serde_json::from_slice(&cli::input()?)?;
    let value = st(&request["value"]);
    let result = match st(&request["action"]) {
        "export" => export(disk, value).await?,
        "pair" => pair(disk, value).await?,
        "check" => check(disk, value).await?,
        _ => bail!("Unknown setup action"),
    };
    println!("{result}");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_approved_destination_and_code_match() -> Result<()> {
        let mut key = b"\0\0\0\x0bssh-ed25519\0\0\0 ".to_vec();
        key.extend([1; 32]);
        let key = STANDARD.encode(key);
        let body = format!("sam@192.168.1.8 {key}");
        let signed = format!("{body} {}", sign("test", &format!("{body} 003456")));
        let ip = "192.168.1.8".parse()?;
        let (host, pubkey, reply) = authenticate(&signed, ip, "test", "003456")?;
        assert_eq!(host, "sam@192.168.1.8");
        assert_eq!(pubkey, key);
        assert_eq!(reply, sign("test", &format!("accept {body} 003456")));
        assert!(authenticate(&signed, ip, "test", "123456").is_err());
        assert!(authenticate(&signed, ip, "other", "003456").is_err());
        assert!(authenticate(&signed, "192.168.1.9".parse()?, "test", "003456").is_err());
        for host in ["-F", "a b", "a@-x", "user:pass@foo", "a\n", "a;ls", ""] {
            assert!(!valid_host(host));
        }
        Ok(())
    }
}
