//! Updates for the desktop program (a module of desktop.rs).
//!
//! It asks GitHub for the latest release, compares the version with this
//! program's, and can download the new `Spot.exe` into `<data>/update/`.
//! A download is only kept when its SHA-256 equals the one GitHub lists for
//! the file; anything else is deleted and reported as an error.
//!
//! Replacing the installed program is done by the downloaded copy itself
//! (`--apply-update`, see desktop.rs). This module only gets the file ready.

use ma_core::util;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::AsyncWriteExt;

/// Where a person gets the program by hand.
pub const RELEASES_PAGE: &str = "https://github.com/kumarjayaranga/Spot-Call/releases/latest";
const API: &str = "https://api.github.com/repos/kumarjayaranga/Spot-Call/releases/latest";
/// The release file that is this program.
const ASSET: &str = "Spot.exe";
const MAX_BYTES: u64 = 200 * 1024 * 1024;
const FIRST_CHECK: Duration = Duration::from_secs(20);
const CHECK_EVERY: Duration = Duration::from_secs(6 * 3600);
/// Pages can ask for a check or a download; these keep that from being
/// used to hammer the network.
const CHECK_GAP: Duration = Duration::from_secs(10);
const DOWNLOAD_GAP: Duration = Duration::from_secs(30);
/// Written beside a finished download: its version, file name and SHA-256.
const PENDING: &str = "pending.json";

#[derive(Clone, Copy, PartialEq)]
enum Phase {
    Idle,
    Checking,
    Available,
    Downloading,
    Ready,
    Error,
}

impl Phase {
    fn name(self) -> &'static str {
        match self {
            Phase::Idle => "idle",
            Phase::Checking => "checking",
            Phase::Available => "available",
            Phase::Downloading => "downloading",
            Phase::Ready => "ready",
            Phase::Error => "error",
        }
    }
}

/// A release newer than this program.
#[derive(Clone)]
struct Release {
    version: [u64; 3],
    /// Download address of `Spot.exe`, when the release has that file.
    url: Option<String>,
    /// Its SHA-256 as GitHub lists it (lower-case hex).
    sha256: Option<String>,
    size: Option<u64>,
}

/// A downloaded and verified update, waiting to be installed.
#[derive(Clone)]
pub struct Ready {
    pub version: String,
    pub path: PathBuf,
}

struct State {
    phase: Phase,
    /// The phase to go back to when a check in the background fails.
    before: Phase,
    latest: Option<String>,
    progress: u8,
    error: Option<String>,
    /// The person chose "Later" for this version: the bar stays hidden.
    later: Option<String>,
    /// A check has finished since the program started.
    checked: bool,
    release: Option<Release>,
    ready: Option<Ready>,
    /// "Update now" was clicked: install as soon as the download is ready.
    install_after: bool,
    /// "Update now" was clicked while a check was running: download when
    /// the check is over. The value is `install_after` for that download.
    want: Option<bool>,
    last_check: Option<Instant>,
    last_download: Option<Instant>,
}

struct Inner {
    dir: PathBuf,
    state: Mutex<State>,
    auto: AtomicBool,
    /// False for a copy that is not installed: it only points to the
    /// release page and never downloads.
    can_install: bool,
    /// Called after every change, from any thread.
    notify: Box<dyn Fn() + Send + Sync>,
    rt: tokio::runtime::Handle,
}

#[derive(Clone)]
pub struct Updater {
    inner: Arc<Inner>,
}

impl Updater {
    /// `ready` is an update downloaded by an earlier run (see `ready_file`).
    pub fn new(
        dir: PathBuf,
        rt: tokio::runtime::Handle,
        can_install: bool,
        auto: bool,
        ready: Option<Ready>,
        notify: impl Fn() + Send + Sync + 'static,
    ) -> Self {
        // The same TLS provider as the server; it may already be set.
        #[allow(deprecated)]
        let _ =rustls::crypto::ring::default_provider().install_default();
        let state = State {
            phase: if ready.is_some() { Phase::Ready } else { Phase::Idle },
            before: Phase::Idle,
            latest: ready.as_ref().map(|r| r.version.clone()),
            progress: if ready.is_some() { 100 } else { 0 },
            error: None,
            later: None,
            checked: false,
            release: None,
            ready,
            install_after: false,
            want: None,
            last_check: None,
            last_download: None,
        };
        let inner = Inner { dir, state: Mutex::new(state), auto: AtomicBool::new(auto), can_install, notify: Box::new(notify), rt };
        Updater { inner: Arc::new(inner) }
    }

    /// Check soon after start and then every few hours.
    pub fn start_timer(&self) {
        let me = self.clone();
        self.inner.rt.spawn(async move {
            tokio::time::sleep(FIRST_CHECK).await;
            loop {
                me.check(false);
                tokio::time::sleep(CHECK_EVERY).await;
            }
        });
    }

    /// The state as pages receive it (`window.__spotUpdate`).
    pub fn json(&self, can_set: bool) -> Value {
        let s = self.inner.state.lock().unwrap();
        json!({
            "current": ma_core::VERSION,
            "latest": s.latest,
            "state": s.phase.name(),
            "progress": s.progress,
            "auto": self.inner.auto.load(Ordering::Relaxed),
            "canSet": can_set,
            "installed": self.inner.can_install,
            "error": s.error,
            // Extra to the basics: "Later" was chosen for this version, and
            // whether a check has finished since the program started.
            "later": s.later.is_some() && s.later == s.latest,
            "checked": s.checked,
        })
    }

    pub fn can_install(&self) -> bool {
        self.inner.can_install
    }

    /// True while a newer version is known (also during a new check).
    pub fn has_update(&self) -> bool {
        self.inner.state.lock().unwrap().latest.is_some()
    }

    /// The downloaded update, once it is ready to install.
    pub fn ready(&self) -> Option<Ready> {
        let s = self.inner.state.lock().unwrap();
        if s.phase == Phase::Ready {
            s.ready.clone()
        } else {
            None
        }
    }

    /// The update to install now because "Update now" was clicked. Returned
    /// once: if installing fails, it is not tried again by itself.
    pub fn take_install(&self) -> Option<Ready> {
        let mut s = self.inner.state.lock().unwrap();
        if s.phase == Phase::Ready && s.install_after {
            s.install_after = false;
            s.ready.clone()
        } else {
            None
        }
    }

    pub fn fail(&self, message: String) {
        {
            let mut s = self.inner.state.lock().unwrap();
            s.phase = Phase::Error;
            s.error = Some(message);
            s.install_after = false;
        }
        (self.inner.notify)();
    }

    /// Hide the bar until a newer version is found or the program restarts.
    pub fn later(&self) {
        {
            let mut s = self.inner.state.lock().unwrap();
            s.later = s.latest.clone();
            s.install_after = false;
            s.want = None;
            // "Later" on an error puts it away. A download that is still
            // there and was checked stays ready to install.
            if s.phase == Phase::Error {
                s.phase = if kept(&mut s) {
                    Phase::Ready
                } else if s.release.is_some() {
                    Phase::Available
                } else {
                    Phase::Idle
                };
                s.error = None;
            }
        }
        (self.inner.notify)();
    }

    pub fn set_auto(&self, on: bool) {
        self.inner.auto.store(on, Ordering::Relaxed);
        let waiting = self.inner.state.lock().unwrap().phase == Phase::Available;
        if on && waiting && self.inner.can_install {
            self.download(false);
        } else {
            (self.inner.notify)();
        }
    }

    /// "Update now" on a copy that can install: download if needed. With
    /// `restart` the caller then installs (when `take_install` returns the
    /// file), which ends the program; without it the update is only made
    /// ready. Pages of other people's servers never get `restart`.
    pub fn install(&self, restart: bool) {
        enum Next {
            Notify,
            Download,
            Check,
        }
        let next = {
            let mut s = self.inner.state.lock().unwrap();
            // After an error (say, the update could not be started), the
            // file that was downloaded and checked is used again.
            if s.phase == Phase::Error && kept(&mut s) {
                s.phase = Phase::Ready;
                s.progress = 100;
                s.error = None;
            }
            match s.phase {
                Phase::Ready | Phase::Downloading => {
                    s.install_after |= restart;
                    Next::Notify
                }
                // Remembered until the check is over (see `check`).
                Phase::Checking => {
                    s.want = Some(s.want.unwrap_or(false) || restart);
                    Next::Notify
                }
                Phase::Available => Next::Download,
                Phase::Error if s.release.is_some() => Next::Download,
                // An error before any release was found: look again.
                Phase::Error if restart => Next::Check,
                Phase::Error | Phase::Idle => Next::Notify,
            }
        };
        match next {
            Next::Notify => (self.inner.notify)(),
            Next::Download => self.download(restart),
            Next::Check => self.check(true),
        }
    }

    /// Ask GitHub for the latest release. `manual` is a click on "Check
    /// now": only then is a failure shown, since a PC is often offline.
    pub fn check(&self, manual: bool) {
        {
            let mut s = self.inner.state.lock().unwrap();
            let busy = matches!(s.phase, Phase::Checking | Phase::Downloading | Phase::Ready);
            let soon = manual && s.last_check.is_some_and(|t| t.elapsed() < CHECK_GAP);
            if busy || soon {
                drop(s);
                return (self.inner.notify)();
            }
            s.before = s.phase;
            s.phase = Phase::Checking;
            s.last_check = Some(Instant::now());
        }
        (self.inner.notify)();
        let me = self.clone();
        self.inner.rt.spawn(async move {
            let found = fetch_release().await;
            // Some(install_after) when a download should follow.
            let download = {
                let mut s = me.inner.state.lock().unwrap();
                // "Update now" was clicked while this check was running.
                let want = s.want.take();
                match found {
                    Ok(Some(rel)) => {
                        let auto = me.inner.auto.load(Ordering::Relaxed) && me.inner.can_install && rel.url.is_some() && rel.sha256.is_some();
                        s.latest = Some(show(rel.version));
                        s.release = Some(rel);
                        s.phase = Phase::Available;
                        s.error = None;
                        s.checked = true;
                        want.or(auto.then_some(false))
                    }
                    Ok(None) => {
                        s.latest = None;
                        s.release = None;
                        s.phase = Phase::Idle;
                        s.error = None;
                        s.checked = true;
                        None
                    }
                    Err(e) if manual => {
                        s.phase = Phase::Error;
                        s.error = Some(e);
                        None
                    }
                    Err(_) => {
                        // Back to what was known before, release included.
                        s.phase = s.before;
                        want.filter(|_| s.release.is_some() && matches!(s.phase, Phase::Available | Phase::Error))
                    }
                }
            };
            match download {
                Some(install_after) => me.download(install_after),
                None => (me.inner.notify)(),
            }
        });
    }

    fn download(&self, install_after: bool) {
        let rel = {
            let mut s = self.inner.state.lock().unwrap();
            if s.phase == Phase::Downloading || s.phase == Phase::Ready {
                s.install_after |= install_after;
                drop(s);
                return (self.inner.notify)();
            }
            let Some(rel) = s.release.clone() else { return };
            // That version is here already, downloaded and checked: do not
            // fetch it again (which would also delete it first).
            if s.ready.as_ref().is_some_and(|r| r.version == show(rel.version)) && kept(&mut s) {
                s.phase = Phase::Ready;
                s.progress = 100;
                s.error = None;
                s.install_after = install_after;
                drop(s);
                return (self.inner.notify)();
            }
            let problem = if !self.inner.can_install {
                Some("Install Spot first. Then it can update itself.")
            } else if rel.url.is_none() {
                Some("This release has no Spot.exe to download. Get it from the release page.")
            } else if rel.sha256.is_none() {
                Some("This release has no checksum, so Spot will not install it by itself. Get it from the release page.")
            } else if s.last_download.is_some_and(|t| t.elapsed() < DOWNLOAD_GAP) {
                Some("The download failed a moment ago. Wait half a minute and try again.")
            } else {
                None
            };
            if let Some(p) = problem {
                s.phase = Phase::Error;
                s.error = Some(p.to_string());
                s.install_after = false;
                drop(s);
                return (self.inner.notify)();
            }
            s.phase = Phase::Downloading;
            s.progress = 0;
            s.error = None;
            s.install_after = install_after;
            s.last_download = Some(Instant::now());
            rel
        };
        (self.inner.notify)();
        let me = self.clone();
        self.inner.rt.spawn(async move {
            let result = me.fetch_file(&rel).await;
            {
                let mut s = me.inner.state.lock().unwrap();
                match result {
                    Ok(path) => {
                        s.phase = Phase::Ready;
                        s.progress = 100;
                        s.ready = Some(Ready { version: show(rel.version), path });
                    }
                    Err(e) => {
                        s.phase = Phase::Error;
                        s.error = Some(e);
                        s.install_after = false;
                    }
                }
            }
            (me.inner.notify)();
        });
    }

    /// Download the release's `Spot.exe`, check it, and note it as pending.
    async fn fetch_file(&self, rel: &Release) -> Result<PathBuf, String> {
        let (Some(url), Some(want)) = (&rel.url, &rel.sha256) else {
            return Err("This release cannot be installed automatically.".into());
        };
        if !url_allowed(url) {
            return Err("The update's download address is not secure, so it was not used.".into());
        }
        if rel.size.is_some_and(|n| n > MAX_BYTES) {
            return Err("The update is larger than expected, so it was not downloaded.".into());
        }
        let dir = &self.inner.dir;
        let name = format!("Spot-{}.exe", show(rel.version));
        let part = dir.join(format!("{name}.part"));
        let done = dir.join(&name);
        tokio::fs::create_dir_all(dir).await.map_err(|e| format!("Could not create the update folder. ({e})"))?;
        let _ = tokio::fs::remove_file(dir.join(PENDING)).await;

        let result = self.stream_to(url, &part, rel.size).await;
        let hash = match result {
            Ok(hash) => hash,
            Err(e) => {
                let _ = tokio::fs::remove_file(&part).await;
                return Err(e);
            }
        };
        if !hash.eq_ignore_ascii_case(want) {
            let _ = tokio::fs::remove_file(&part).await;
            return Err("The downloaded update did not match its checksum, so it was deleted. Try again later.".into());
        }
        let _ = tokio::fs::remove_file(&done).await;
        tokio::fs::rename(&part, &done).await.map_err(|e| format!("Could not save the update. ({e})"))?;
        let note = json!({ "version": show(rel.version), "file": name, "sha256": hash });
        let _ = tokio::fs::write(dir.join(PENDING), note.to_string()).await;
        Ok(done)
    }

    /// Returns the SHA-256 of what was written.
    async fn stream_to(&self, url: &str, part: &Path, size: Option<u64>) -> Result<String, String> {
        let failed = |e: reqwest::Error| format!("The update could not be downloaded. ({})", plain(&e));
        let mut resp = client()?.get(url).send().await.map_err(failed)?;
        if !resp.status().is_success() {
            return Err(format!("The update could not be downloaded. (The server answered {}.)", resp.status().as_u16()));
        }
        let total = resp.content_length().or(size).filter(|n| *n > 0);
        if total.is_some_and(|n| n > MAX_BYTES) {
            return Err("The update is larger than expected, so it was not downloaded.".into());
        }
        let mut file = tokio::fs::File::create(part).await.map_err(|e| format!("Could not save the update. ({e})"))?;
        let mut hasher = Sha256::new();
        let mut got: u64 = 0;
        while let Some(chunk) = resp.chunk().await.map_err(failed)? {
            got += chunk.len() as u64;
            if got > MAX_BYTES {
                return Err("The update is larger than expected, so it was not downloaded.".into());
            }
            hasher.update(&chunk);
            file.write_all(&chunk).await.map_err(|e| format!("Could not save the update. ({e})"))?;
            if let Some(total) = total {
                let pct = (got.saturating_mul(100) / total).min(99) as u8;
                let changed = {
                    let mut s = self.inner.state.lock().unwrap();
                    let changed = s.progress != pct;
                    s.progress = pct;
                    changed
                };
                if changed {
                    (self.inner.notify)();
                }
            }
        }
        file.flush().await.map_err(|e| format!("Could not save the update. ({e})"))?;
        drop(file);
        Ok(util::hex(&hasher.finalize()))
    }
}

/// True while the update downloaded earlier is still on disk. One that has
/// gone is forgotten.
fn kept(s: &mut State) -> bool {
    match &s.ready {
        Some(r) if r.path.is_file() => true,
        _ => {
            s.ready = None;
            false
        }
    }
}

/// A test address set with SPOT_UPDATE_URL replaces GitHub's.
fn test_url() -> Option<String> {
    std::env::var("SPOT_UPDATE_URL").ok().filter(|u| !u.is_empty())
}

/// HTTPS only. While testing with SPOT_UPDATE_URL, plain HTTP on this PC
/// (127.0.0.1) is also accepted.
fn url_allowed(url: &str) -> bool {
    let Some((scheme, rest)) = url.split_once("://") else { return false };
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    match scheme.to_ascii_lowercase().as_str() {
        "https" => !host.is_empty(),
        "http" => test_url().is_some() && (host == "127.0.0.1" || host.starts_with("127.0.0.1:")),
        _ => false,
    }
}

fn client() -> Result<reqwest::Client, String> {
    // Every address a redirect leads to is held to the same rule.
    let redirects = reqwest::redirect::Policy::custom(|attempt| {
        if attempt.previous().len() >= 8 {
            attempt.error("too many redirects")
        } else if url_allowed(attempt.url().as_str()) {
            attempt.follow()
        } else {
            attempt.error("redirect to an address that is not secure")
        }
    });
    reqwest::Client::builder()
        .user_agent(concat!("Spot/", env!("CARGO_PKG_VERSION")))
        .redirect(redirects)
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| format!("Could not prepare the update check. ({})", plain(&e)))
}

/// A short reason without the address (which can be very long).
fn plain(e: &reqwest::Error) -> &'static str {
    if e.is_timeout() {
        "It took too long."
    } else if e.is_connect() {
        "No connection."
    } else if e.is_redirect() {
        "It was sent to another address that is not allowed."
    } else {
        "The connection failed."
    }
}

/// The latest release when it is newer than this program, `None` when
/// there is nothing newer (or only a draft or pre-release).
async fn fetch_release() -> Result<Option<Release>, String> {
    let url = test_url().unwrap_or_else(|| API.to_string());
    if !url_allowed(&url) {
        return Err("The update address is not secure, so it was not used.".into());
    }
    let failed = |e: reqwest::Error| format!("Could not check for updates. ({})", plain(&e));
    let mut resp = client()?
        .get(&url)
        .header("Accept", "application/vnd.github+json")
        .timeout(Duration::from_secs(40))
        .send()
        .await
        .map_err(failed)?;
    match resp.status().as_u16() {
        // GitHub's answer while the project has no full release (none yet,
        // or only drafts and pre-releases): nothing newer.
        404 => return Ok(None),
        // Too many questions from this network address.
        403 | 429 => return Err("Could not check for updates. GitHub is busy. Try again later.".into()),
        code if !resp.status().is_success() => return Err(format!("Could not check for updates. (GitHub answered {code}.)")),
        _ => {}
    }
    let mut body = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(failed)? {
        if body.len() + chunk.len() > 2 * 1024 * 1024 {
            return Err("Could not check for updates. (The answer was too large.)".into());
        }
        body.extend_from_slice(&chunk);
    }
    let v: Value = serde_json::from_slice(&body).map_err(|_| "Could not check for updates. (The answer could not be read.)".to_string())?;
    Ok(release_from(&v))
}

fn release_from(v: &Value) -> Option<Release> {
    if v["draft"].as_bool().unwrap_or(false) || v["prerelease"].as_bool().unwrap_or(false) {
        return None;
    }
    let version = parse_version(v["tag_name"].as_str()?)?;
    if version <= parse_version(ma_core::VERSION)? {
        return None;
    }
    let asset = v["assets"].as_array().and_then(|a| a.iter().find(|x| x["name"] == ASSET));
    let text = |key: &str| asset.and_then(|a| a[key].as_str()).map(str::to_string);
    let sha256 = text("digest").and_then(|d| {
        let (kind, hex) = d.split_once(':')?;
        (kind.eq_ignore_ascii_case("sha256") && hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit())).then(|| hex.to_ascii_lowercase())
    });
    Some(Release { version, url: text("browser_download_url"), sha256, size: asset.and_then(|a| a["size"].as_u64()) })
}

/// "v0.3.1" or "0.3.1" as numbers. Anything else (such as "0.4.0-beta")
/// is not a version this program installs.
fn parse_version(s: &str) -> Option<[u64; 3]> {
    let s = s.trim();
    let s = s.strip_prefix(['v', 'V']).unwrap_or(s);
    let mut out = [0u64; 3];
    let mut parts = s.split('.');
    for slot in &mut out {
        match parts.next() {
            Some(p) if !p.is_empty() && p.len() <= 9 && p.bytes().all(|b| b.is_ascii_digit()) => *slot = p.parse().ok()?,
            Some(_) => return None,
            None => break,
        }
    }
    (parts.next().is_none() && s.as_bytes().first().is_some_and(u8::is_ascii_digit)).then_some(out)
}

fn show(v: [u64; 3]) -> String {
    format!("{}.{}.{}", v[0], v[1], v[2])
}

fn file_sha256(path: &Path) -> Option<String> {
    use std::io::Read;
    let mut f = std::fs::File::open(path).ok()?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = f.read(&mut buf).ok()?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Some(util::hex(&hasher.finalize()))
}

/// An update that an earlier run downloaded and that is still good: newer
/// than this program, in the update folder, and unchanged since it was
/// checked (its SHA-256 is worked out again).
pub fn ready_file(dir: &Path) -> Option<Ready> {
    let note: Value = serde_json::from_slice(&std::fs::read(dir.join(PENDING)).ok()?).ok()?;
    let version = parse_version(note["version"].as_str()?)?;
    if version <= parse_version(ma_core::VERSION)? {
        return None;
    }
    // Only the name this module gives its downloads, so never a path.
    let name = note["file"].as_str()?;
    if name != format!("Spot-{}.exe", show(version)) {
        return None;
    }
    let path = dir.join(name);
    let want = note["sha256"].as_str()?;
    (file_sha256(&path)?.eq_ignore_ascii_case(want)).then(|| Ready { version: show(version), path })
}

/// Note in the pending update's file that Spot has started installing it by
/// itself, which is done once per download: if that does not work (the
/// update cannot replace the program, or is stopped half-way), Spot must
/// still open, and the person can start the update by hand. False when it
/// was noted before or cannot be noted; then it must not be started.
pub fn mark_tried(dir: &Path) -> bool {
    let path = dir.join(PENDING);
    let Some(mut note) = std::fs::read(&path).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) else { return false };
    if !note.is_object() || note["tried"].as_bool().unwrap_or(false) {
        return false;
    }
    note["tried"] = json!(true);
    std::fs::write(&path, note.to_string()).is_ok()
}

/// Remove what is left in the update folder (an installed update, a broken
/// download), except `keep`. The copy that just installed this version may
/// still be closing, so it is tried a few times, in the background.
pub fn clean(dir: &Path, keep: Option<&Path>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    let keep_name = keep.and_then(Path::file_name).map(|n| n.to_os_string());
    let old: Vec<PathBuf> = entries
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .filter(|e| match &keep_name {
            Some(k) => e.file_name() != *k && e.file_name() != PENDING,
            None => true,
        })
        .map(|e| e.path())
        .collect();
    if old.is_empty() {
        return;
    }
    std::thread::spawn(move || {
        for _ in 0..6 {
            if old.iter().all(|p| std::fs::remove_file(p).is_ok() || !p.exists()) {
                break;
            }
            std::thread::sleep(Duration::from_secs(2));
        }
    });
}

/// For the copy started with `--apply-update`: put this program file in
/// place of `target`. It is copied beside the target first and then
/// renamed over it, so the installed program is never half-written. The
/// rename is retried while the old copy still has its file open.
pub fn replace_program(target: &Path) -> Result<(), String> {
    let me = std::env::current_exe().map_err(|e| e.to_string())?;
    let dir = target.parent().ok_or("no install folder")?;
    let name = target.file_name().ok_or("no program name")?.to_string_lossy().into_owned();
    let staged = dir.join(format!("{name}.{}.new", std::process::id()));
    std::fs::copy(&me, &staged).map_err(|e| format!("could not copy the update: {e}"))?;
    let until = Instant::now() + Duration::from_secs(30);
    loop {
        match std::fs::rename(&staged, target) {
            Ok(()) => return Ok(()),
            Err(e) if Instant::now() >= until => {
                let _ = std::fs::remove_file(&staged);
                return Err(format!("could not replace the program: {e}"));
            }
            Err(_) => std::thread::sleep(Duration::from_millis(250)),
        }
    }
}
