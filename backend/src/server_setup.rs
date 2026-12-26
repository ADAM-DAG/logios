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
        "ConnectTimeout=12",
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
    .stderr(Stdio::piped());
    Ok(cmd)
}

// Only return stable categories to the web view. SSH diagnostics may include
// private sign-in links, file names, or untrusted text from the server.
fn failure(code: Option<i32>, stderr: &[u8]) -> &'static str {
    let line = String::from_utf8_lossy(stderr).to_ascii_lowercase();
    let has = |words: &[&str]| words.iter().any(|w| line.contains(w));
    if has(&[
        "identification has changed",
        "host key has changed",
        "revoked host key",
        "possible dns spoofing",
    ]) {
        "changed"
    } else if line.contains("host key verification failed")
        || line.contains("requested strict checking")
    {
        "trust"
    } else if has(&[
        "could not resolve hostname",
        "name or service not known",
        "nodename nor servname",
    ]) {
        "dns"
    } else if line.contains("connection refused") {
        "refused"
    } else if has(&[
        "timed out",
        "no route to host",
        "network is unreachable",
        "operation timed out",
        "host is down",
    ]) {
        "unreachable"
    } else if line.contains("tailscale")
        && has(&[
            "authenticate",
            "reauth",
            "check mode",
            "to proceed",
            "login.tailscale.com",
        ])
    {
        "approval"
    } else if has(&[
        "bad configuration option",
        "bad owner or permissions",
        "bad configuration",
        "invalid format",
    ]) {
        "config"
    } else if code == Some(127)
        || (line.contains("python3") && has(&["not found", "no such file", "permission denied"]))
    {
        "python"
    } else if has(&[
        "permission denied",
        "authentication failed",
        "too many authentication failures",
        "signing failed",
        "agent refused",
        "denied by tailscale",
    ]) {
        "auth"
    } else if code == Some(255) || code.is_none() {
        "ssh"
    } else {
        "report"
    }
}

fn inventory(stdout: &[u8]) -> Result<V> {
    let inventory = stdout
        .rsplit(|c| *c == b'\n')
        .filter_map(|line| serde_json::from_slice::<V>(line).ok())
        .find(|v| v["logiosInventory"] == 1)
        .context("missing inventory")?;
    ensure!(inventory["linux"].is_boolean());
    for field in ["arch", "gpu", "docker", "lid"] {
        ensure!(inventory[field].as_str().is_some_and(|s| s.len() <= 512));
    }
    for field in ["cores", "memory", "disk", "available"] {
        ensure!(inventory[field].is_null() || inventory[field].is_u64());
    }
    for field in ["battery", "dockerDisk", "python", "compose"] {
        ensure!(inventory[field].is_boolean());
    }
    Ok(inventory)
}

async fn probe(mut cmd: Command) -> Result<V> {
    let mut child = cmd.spawn()?;
    let mut input = child.stdin.take().context("stdin")?;
    let mut out = child.stdout.take().context("stdout")?.take(32769);
    let mut err = child.stderr.take().context("stderr")?.take(16385);
    let mut stdout = Vec::new();
    let mut stderr = Vec::new();
    // Read both pipes while writing. SSH can exit before it reads stdin.
    // In that case the diagnostic takes precedence over a broken pipe.
    let send = async move { input.write_all(include_bytes!("server_check.py")).await };
    let attempt = async {
        tokio::join!(
            send,
            async {
                let result = out.read_to_end(&mut stdout).await;
                drop(out);
                result
            },
            async {
                let result = err.read_to_end(&mut stderr).await;
                drop(err);
                result
            },
            child.wait()
        )
    };
    let Ok((sent, read_out, read_err, status)) = timeout(Duration::from_secs(26), attempt).await
    else {
        let issue = failure(None, &stderr);
        return Ok(json!({"issue":if issue == "ssh" { "timeout" } else { issue }}));
    };
    let status = status?;
    read_out?;
    read_err?;
    if !status.success() {
        return Ok(json!({"issue":failure(status.code(), &stderr)}));
    }
    if sent.is_err() || stdout.len() > 32768 {
        return Ok(json!({"issue":"report"}));
    }
    Ok(match inventory(&stdout) {
        Ok(v) if v["linux"] != true => json!({"issue":"platform"}),
        Ok(v) => json!({"inventory":v}),
        Err(_) => json!({"issue":"report"}),
    })
}

async fn check(disk: &Store, host: &str) -> Result<V> {
    ensure!(valid_host(host));
    let paired = disk
        .home
        .join(format!("linux-{}", hash(host)))
        .try_exists()?;
    let mut result = match ssh(disk, host) {
        Err(_) => json!({"issue":"pairing"}),
        Ok(cmd) => probe(cmd)
            .await
            .unwrap_or_else(|_| json!({"issue":"local"})),
    };
    result["host"] = json!(host);
    result["paired"] = json!(paired);
    Ok(result)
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
    fn ssh_problems_are_distinct() {
        for (line, issue) in [
            ("Could not resolve hostname workshop", "dns"),
            (
                "connect to host example port 22: Connection refused",
                "refused",
            ),
            ("No route to host", "unreachable"),
            ("Permission denied (publickey).", "auth"),
            ("Host key verification failed.", "trust"),
            (
                "REMOTE HOST IDENTIFICATION HAS CHANGED! Host key verification failed.",
                "changed",
            ),
            ("Tailscale SSH requires you to authenticate", "approval"),
            ("Bad configuration option: Example", "config"),
            ("Connection closed by remote host", "ssh"),
        ] {
            assert_eq!(failure(Some(255), line.as_bytes()), issue);
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn ssh_child_output_is_bounded_and_private() -> Result<()> {
        // Replace ssh with a local process. No network, SSH config or credentials.
        async fn fixture(program: &str) -> Result<V> {
            let mut command = Command::new("/bin/sh");
            command
                .env_clear()
                .args(["-c", program])
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());
            probe(command).await
        }
        let output = fixture("echo 'Permission denied. PRIVATE-DIAGNOSTIC' >&2; exit 255").await?;
        assert_eq!(output, json!({"issue":"auth"}));
        assert_eq!(fixture("exit 127").await?, json!({"issue":"python"}));
        let report = json!({"logiosInventory":1,"linux":true,"arch":"x86_64","gpu":"",
            "docker":"","lid":"","battery":false,"dockerDisk":false,"python":true,"compose":false});
        let script = format!("/bin/cat >/dev/null; echo 'Welcome!'; echo '{report}'; echo 'Bye'");
        assert_eq!(fixture(&script).await?, json!({"inventory":report}));
        assert_eq!(
            fixture(&script.replace("true", "false")).await?["issue"],
            "platform"
        );
        assert_eq!(
            fixture("/bin/cat >/dev/null; echo '{invalid}'").await?["issue"],
            "report"
        );
        assert_eq!(
            fixture("/bin/cat >/dev/null; /usr/bin/head -c 33000 /dev/zero").await?["issue"],
            "report"
        );
        Ok(())
    }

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
