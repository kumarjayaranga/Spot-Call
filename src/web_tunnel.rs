//! Joining from a web browser, on any network, with nothing to install.
//!
//! A browser cannot use the invite-code tunnel (internet.rs), so it needs
//! an ordinary https address. Cloudflare's free "quick tunnel" gives one:
//! its program `cloudflared` runs beside Spot, connects out to Cloudflare,
//! and passes on what arrives at a random `….trycloudflare.com` address.
//! No account is needed. The address changes at every start, so Spot
//! publishes the current one in the signed DNS record iroh keeps for the
//! host's key; the invite page looks it up there. The invite link itself
//! stays the same.
//!
//! Cloudflare ends the encryption at its servers, so unlike the invite-code
//! tunnel it could read what browser guests send and receive.

use crate::store::Res;
use crate::{util, App};
use axum::extract::{ConnectInfo, Request};
use axum::http::{header, HeaderValue};
use axum::middleware::Next;
use axum::response::Response;
use axum::Router;
use sha2::{Digest, Sha256};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Weak};
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

/// The one version Spot downloads, checked against its fingerprint.
#[cfg(all(windows, target_arch = "x86_64"))]
const PROGRAM: Option<(&str, &str, &str)> = Some((
    "cloudflared-2026.12.2.exe",
    "https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-windows-amd64.exe",
    "6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264",
));
/// Elsewhere: the `cloudflared` that is installed, if there is one.
#[cfg(not(all(windows, target_arch = "x86_64")))]
const PROGRAM: Option<(&str, &str, &str)> = None;
const MAX_BYTES: u64 = 120 * 1024 * 1024;

/// Guests get addresses from this range (it is reserved, so no real
/// computer has one).
const GUESTS: [u16; 4] = [0x100, 0, 0, 0];

pub fn is_guest(ip: IpAddr) -> bool {
    matches!(ip, IpAddr::V6(v6) if v6.segments()[..4] == GUESTS)
}

/// `cloudflared` connects from 127.0.0.1, which the server takes for the
/// host PC itself (it may create the owner account). So guests arrive at a
/// listener of their own, where each gets an address made from their real one.
async fn as_guest(mut req: Request, next: Next) -> Response {
    let from = req.headers().get("cf-connecting-ip").and_then(|v| v.to_str().ok()).unwrap_or("");
    // One home or phone often has a whole /64 of IPv6 addresses.
    let from = match from.parse::<IpAddr>() {
        Ok(IpAddr::V6(v6)) => format!("{:?}", &v6.segments()[..4]),
        _ => from.to_string(),
    };
    let h = Sha256::digest(from.as_bytes());
    let part = |i: usize| u16::from_be_bytes([h[i], h[i + 1]]);
    let ip = Ipv6Addr::new(GUESTS[0], GUESTS[1], GUESTS[2], GUESTS[3], part(0), part(2), part(4), part(6));
    req.extensions_mut().insert(ConnectInfo(SocketAddr::new(ip.into(), 0)));
    // The invite page asks from another site whether the server is there.
    let open = req.uri().path() == "/api/info";
    let mut resp = next.run(req).await;
    if open {
        resp.headers_mut().insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
    }
    resp
}

/// Starts the guests' listener and keeps the tunnel running for as long as
/// the server does.
pub async fn start(app: &Arc<App>, router: Router) -> Res<()> {
    let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await?;
    let port = listener.local_addr()?.port();
    let router = router.layer(axum::middleware::from_fn(as_guest));
    tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, router).await {
            eprintln!("Browser joining stopped: {e}");
        }
    });
    let (weak, dir) = (Arc::downgrade(app), app.cfg.data_dir.join("tunnel"));
    tokio::spawn(async move {
        let mut wait = 5;
        while weak.strong_count() > 0 {
            let begun = Instant::now();
            if let Err(e) = run(&weak, &dir, port).await {
                eprintln!("Browser joining: {e}");
            }
            publish(&weak, None);
            // One that ran for a while gets a quick restart.
            wait = if begun.elapsed() > Duration::from_secs(600) { 5 } else { (wait * 2).min(300) };
            tokio::time::sleep(Duration::from_secs(wait)).await;
        }
    });
    Ok(())
}

fn publish(app: &Weak<App>, name: Option<&str>) {
    let Some(app) = app.upgrade() else { return };
    *app.web.lock().unwrap() = name.map(|n| format!("https://{n}.trycloudflare.com"));
    if let Some(host) = &app.internet {
        host.publish_web(name);
    }
}

async fn run(app: &Weak<App>, dir: &Path, port: u16) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let exe = program(dir).await?;
    // Without this, a config file of the user's own tunnel would be used.
    let config = dir.join("empty.yml");
    std::fs::write(&config, "{}\n").map_err(|e| e.to_string())?;
    let mut cmd = tokio::process::Command::new(&exe);
    cmd.args(["tunnel", "--no-autoupdate", "--config"])
        .arg(&config)
        .args(["--url", &format!("http://127.0.0.1:{port}")])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // no console window
    let mut child = cmd.spawn().map_err(|e| format!("cloudflared could not start: {e}"))?;
    #[cfg(windows)]
    if let Some(h) = child.raw_handle() {
        job::ends_with_us(h);
    }

    let mut lines = BufReader::new(child.stderr.take().unwrap()).lines();
    let mut name: Option<String> = None;
    let mut published = false;
    let mut check = tokio::time::interval_at(tokio::time::Instant::now() + Duration::from_secs(60), Duration::from_secs(60));
    // After sleep, not all the missed checks at once.
    check.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    let mut failed = 0;
    let client = client()?;
    loop {
        tokio::select! {
            line = lines.next_line() => {
                let Ok(Some(line)) = line else { break };
                if name.is_none() {
                    if let Some(n) = tunnel_name(&line) {
                        name = Some(n);
                    }
                // The address is given out before anything is connected.
                } else if !published && line.contains("Registered tunnel connection") {
                    published = true;
                    let n = name.as_deref().unwrap_or_default();
                    // Nor can it be found at once, and who asks too early is
                    // told "no such name" for the next minute.
                    tokio::time::sleep(Duration::from_secs(4)).await;
                    if !findable(&client, n).await {
                        tokio::time::sleep(Duration::from_secs(16)).await;
                    }
                    publish(app, Some(n));
                }
            }
            _ = check.tick() => {
                if app.strong_count() == 0 {
                    return Ok(());
                }
                // After the PC slept, Cloudflare may have given the address
                // up while cloudflared keeps trying. Start over then.
                let Some(n) = &name else { return Err("no address after a minute".into()) };
                let url = format!("https://{n}.trycloudflare.com/api/info");
                let ok = matches!(client.get(&url).timeout(Duration::from_secs(20)).send().await, Ok(r) if r.status().is_success());
                failed = if ok { 0 } else { failed + 1 };
                if failed >= 3 {
                    return Err("the address stopped working; getting a new one".into());
                }
            }
        }
    }
    let _ = child.wait().await;
    Err("cloudflared stopped".into())
}

/// `https://some-random-words.trycloudflare.com` in a line of its log.
fn tunnel_name(line: &str) -> Option<String> {
    let end = line.find(".trycloudflare.com")?;
    let start = line[..end].rfind("https://")? + 8;
    let n = &line[start..end];
    let fine = !n.is_empty() && n != "api" && n.len() <= 63 && n.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    fine.then(|| n.to_string())
}

async fn findable(client: &reqwest::Client, name: &str) -> bool {
    let url = format!("https://dns.google/resolve?type=A&name={name}.trycloudflare.com");
    let Ok(r) = client.get(url).timeout(Duration::from_secs(5)).send().await else { return false };
    r.text().await.is_ok_and(|t| t.contains("\"Answer\""))
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(concat!("Spot/", env!("CARGO_PKG_VERSION")))
        .https_only(true)
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| e.to_string())
}

/// The path of `cloudflared`, downloading it the first time.
async fn program(dir: &Path) -> Result<PathBuf, String> {
    let Some((file, url, sha)) = PROGRAM else { return Ok(PathBuf::from("cloudflared")) };
    let path = dir.join(file);
    let p = path.clone();
    // Checked at every start too: the file lies in a folder that other
    // programs can write to.
    let have = tokio::task::spawn_blocking(move || std::fs::read(p).ok().map(|b| util::hex(&Sha256::digest(b))));
    if have.await.ok().flatten().as_deref() == Some(sha) {
        return Ok(path);
    }
    let part = dir.join(format!("{file}.part"));
    let failed = |e: reqwest::Error| format!("cloudflared could not be downloaded: {}", e.without_url());
    let mut resp = client()?.get(url).send().await.and_then(|r| r.error_for_status()).map_err(failed)?;
    let mut out = tokio::fs::File::create(&part).await.map_err(|e| e.to_string())?;
    let (mut hash, mut got) = (Sha256::new(), 0u64);
    while let Some(chunk) = resp.chunk().await.map_err(failed)? {
        got += chunk.len() as u64;
        if got > MAX_BYTES {
            return Err("cloudflared is larger than expected, so it was not used".into());
        }
        hash.update(&chunk);
        out.write_all(&chunk).await.map_err(|e| e.to_string())?;
    }
    out.flush().await.map_err(|e| e.to_string())?;
    drop(out);
    if util::hex(&hash.finalize()) != sha {
        let _ = std::fs::remove_file(&part);
        return Err("the download of cloudflared is not the expected file, so it was not used".into());
    }
    // Older versions are not needed any more.
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let n = e.file_name().to_string_lossy().into_owned();
        if n.starts_with("cloudflared-") && n.ends_with(".exe") {
            let _ = std::fs::remove_file(e.path());
        }
    }
    std::fs::rename(&part, &path).map_err(|e| e.to_string())?;
    Ok(path)
}

/// Windows does not end a program's children with it, even when it crashes,
/// unless they are in a "job" that does.
#[cfg(windows)]
mod job {
    use std::ffi::c_void;
    use std::sync::OnceLock;

    #[repr(C)]
    #[derive(Default)]
    struct Limits {
        process_time: i64,
        job_time: i64,
        flags: u32,
        min_set: usize,
        max_set: usize,
        active: u32,
        affinity: usize,
        priority: u32,
        scheduling: u32,
        io: [u64; 6],
        memory: [usize; 4],
    }
    const EXTENDED_LIMITS: i32 = 9;
    const KILL_ON_CLOSE: u32 = 0x2000;

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateJobObjectW(attrs: *const c_void, name: *const u16) -> *mut c_void;
        fn SetInformationJobObject(job: *mut c_void, class: i32, info: *const c_void, len: u32) -> i32;
        fn AssignProcessToJobObject(job: *mut c_void, process: *mut c_void) -> i32;
    }

    pub fn ends_with_us(process: *mut c_void) {
        // Never closed by us: Windows closes it when this program ends, and
        // that ends what is in it.
        static JOB: OnceLock<usize> = OnceLock::new();
        let job = *JOB.get_or_init(|| {
            let info = Limits { flags: KILL_ON_CLOSE, ..Limits::default() };
            // SAFETY: `info` has the layout of JOBOBJECT_EXTENDED_LIMIT_INFORMATION
            // and lives through the call; no name and no attributes are passed.
            unsafe {
                let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                if !job.is_null() {
                    SetInformationJobObject(job, EXTENDED_LIMITS, (&raw const info).cast(), size_of::<Limits>() as u32);
                }
                job as usize
            }
        });
        if job != 0 {
            // SAFETY: both handles are open; `process` belongs to a live child.
            unsafe { AssignProcessToJobObject(job as *mut c_void, process) };
        }
    }
}

/// How the address is written in the DNS record, for the invite page.
pub fn record(name: &str) -> String {
    format!("web={name}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_address_in_the_log() {
        let l = "2026-12-20T08:44:18Z INF |  https://some-random-words-here.trycloudflare.com                 |";
        assert_eq!(tunnel_name(l).as_deref(), Some("some-random-words-here"));
        assert_eq!(tunnel_name("ERR POST https://api.trycloudflare.com/tunnel failed"), None);
        assert_eq!(tunnel_name("INF Requesting new quick Tunnel on trycloudflare.com..."), None);
        assert_eq!(tunnel_name("https://evil.com/?x=.trycloudflare.com"), None);
    }

    #[test]
    fn guests_are_not_the_host() {
        assert!(is_guest("100::1:2:3:4".parse().unwrap()));
        assert!(!is_guest("127.0.0.1".parse().unwrap()));
        assert!(!is_guest("::1".parse().unwrap()));
    }
}
