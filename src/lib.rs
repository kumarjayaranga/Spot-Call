//! Spot core: the chat server that both the console binary and the
//! desktop program run.

mod api;
pub mod internet;
mod media;
mod pace;
pub mod store;
mod turn;
mod tls;
mod web_tunnel;
pub mod util;
mod ws;

use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::sync::atomic::AtomicU64;
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};
use store::{Channel, Res, Role, Store, User};
use tokio::sync::mpsc;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Clone)]
pub struct Config {
    pub port: u16,
    /// Self-signed HTTPS listener, so browsers on other devices allow the
    /// microphone. `None` turns it off.
    pub https_port: Option<u16>,
    pub data_dir: PathBuf,
    pub max_upload_mb: u64,
    /// STUN/TURN URLs handed to clients for voice. Empty = local network only.
    pub ice: Vec<String>,
    /// Serve the interface from this folder instead of the built-in copy.
    pub web_dir: Option<PathBuf>,
    /// Let people join from other networks with an invite code.
    pub internet: bool,
    /// With `internet`: also let them join from a web browser.
    pub browsers: bool,
}

impl Default for Config {
    fn default() -> Self {
        Config {
            port: 7777,
            https_port: Some(7443),
            data_dir: PathBuf::from("data"),
            max_upload_mb: 25,
            ice: vec!["stun:stun.l.google.com:19302".to_string()],
            web_dir: None,
            internet: false,
            browsers: true,
        }
    }
}

pub struct Conn {
    pub user: u64,
    /// Key of the sign-in session it authenticated with (SHA-256 of the
    /// token, as in the sessions table), so a password change can close
    /// the other devices' sockets.
    pub session: String,
    pub tx: mpsc::Sender<Arc<str>>,
    /// Opens this connection's media connection (see media.rs).
    pub media: String,
}

/// Uploads not yet in a message, per person: at most this much, so nobody
/// can fill the disk with files they never send.
const PENDING_BYTES: u64 = 200 * 1024 * 1024;
const PENDING_FILES: usize = 500;
/// Unsent uploads are deleted after a day.
const PENDING_KEEP: Duration = Duration::from_secs(24 * 3600);

#[derive(Clone)]
pub struct Voice {
    pub channel: u64,
    pub conn: u64,
    /// Stable for a short reconnect, different in a second window.
    pub call_id: String,
    pub muted: bool,
    pub deaf: bool,
    /// Only resume watching the same uninterrupted share after a disconnect.
    pub cam_id: Option<String>,
    pub screen_id: Option<String>,
}

impl Voice {
    fn set_video(&mut self, video: bool, screen: bool) {
        if self.cam_id.is_some() != video {
            self.cam_id = video.then(|| util::rand_hex(8));
        }
        if self.screen_id.is_some() != screen {
            self.screen_id = screen.then(|| util::rand_hex(8));
        }
    }
}

pub struct App {
    pub cfg: Config,
    pub store: Store,
    pub users: RwLock<HashMap<u64, User>>,
    pub channels: RwLock<Vec<Channel>>,
    pub name: RwLock<String>,
    /// Salt and hash of the invite password, when new people need one.
    pub invite_lock: RwLock<Option<(String, String)>>,
    /// The changeable part of the invite link. New people need the current
    /// one; empty until the owner asks for a new link for the first time.
    /// The rest of the link is the host's address, which members keep using.
    pub invite_key: RwLock<String>,
    pub conns: Mutex<HashMap<u64, Conn>>,
    pub voice: Mutex<HashMap<u64, Voice>>,
    /// Media connections, by the main connection they belong to and whether
    /// they are the one for voice.
    pub media: Mutex<HashMap<(u64, bool), Arc<media::Peer>>>,
    /// People muted for everyone by an admin ("server mute"). Kept in
    /// memory until they are unmuted or the server restarts, also while
    /// they are out of voice. Voice travels directly between the clients,
    /// so it is each client that silences these people; the server only
    /// says who they are (`smuted` in the voice list).
    pub smuted: Mutex<HashSet<u64>>,
    pub next_conn: AtomicU64,
    /// Whether the HTTPS listener actually came up.
    pub https_on: bool,
    /// Internet joining, when it is switched on and could start.
    pub internet: Option<internet::Host>,
    /// Where web browsers on other networks reach this server right now.
    pub web: Mutex<Option<String>>,
    /// The call relay (see turn.rs).
    pub turn: Option<turn::Turn>,
    limiter: Mutex<HashMap<IpAddr, (u32, Instant)>>,
    reg_lock: Mutex<()>,
    /// Unsent uploads per user: (file id, size). Kept in memory only.
    pending: Mutex<HashMap<u64, Vec<(String, u64)>>>,
}

impl App {
    pub fn public_user(u: &User) -> Value {
        json!({ "id": u.id, "name": u.name, "role": u.role, "banned": u.banned, "created": u.created, "avatar": u.avatar })
    }

    pub fn user(&self, id: u64) -> Option<User> {
        self.users.read().unwrap().get(&id).cloned()
    }

    /// Resolve a login token to its (not banned) user.
    pub fn user_from_token(&self, token: &str) -> Option<User> {
        if token.len() < 32 || token.len() > 128 {
            return None;
        }
        let uid = self.store.session_get(&util::sha256_hex(token)).ok()??;
        self.user(uid).filter(|u| !u.banned)
    }

    pub fn online(&self) -> HashSet<u64> {
        self.conns.lock().unwrap().values().map(|c| c.user).collect()
    }

    fn deliver(&self, v: &Value, pick: impl Fn(u64, &Conn) -> bool) {
        let text: Arc<str> = v.to_string().into();
        let mut conns = self.conns.lock().unwrap();
        // A client whose queue is full has stopped reading: drop it instead
        // of buffering without limit.
        conns.retain(|id, c| !pick(*id, c) || c.tx.try_send(text.clone()).is_ok());
    }

    pub fn send_all(&self, v: &Value) {
        self.deliver(v, |_, _| true);
    }

    pub fn send_conn(&self, conn: u64, v: &Value) {
        self.deliver(v, |id, _| id == conn);
    }

    /// Whether `u` may see channel `c`: everyone sees a public channel; a
    /// private one only its members and staff.
    pub fn can_see(u: &User, c: &Channel) -> bool {
        !c.private || u.role.rank() >= Role::Admin.rank() || c.members.contains(&u.id)
    }

    /// Who may see each private channel (public ones are not listed).
    fn private_audiences(&self) -> HashMap<u64, HashSet<u64>> {
        let private: Vec<Channel> = self.channels.read().unwrap().iter().filter(|c| c.private).cloned().collect();
        if private.is_empty() {
            return HashMap::new();
        }
        let users = self.users.read().unwrap();
        private
            .into_iter()
            .map(|c| {
                let who = users.values().filter(|u| !u.banned && Self::can_see(u, &c)).map(|u| u.id).collect();
                (c.id, who)
            })
            .collect()
    }

    /// Who may see each channel, public ones included.
    pub fn audiences(&self) -> HashMap<u64, HashSet<u64>> {
        let chans = self.channels.read().unwrap().clone();
        let users = self.users.read().unwrap();
        chans
            .iter()
            .map(|c| (c.id, users.values().filter(|u| !u.banned && Self::can_see(u, c)).map(|u| u.id).collect()))
            .collect()
    }

    /// Sends to every connection of the given users.
    pub fn send_users(&self, who: &HashSet<u64>, v: &Value) {
        self.deliver(v, |_, c| who.contains(&c.user));
    }

    /// Brings everyone up to date after a change of who may see which
    /// channel (`before` from `audiences`): those who lost a channel get
    /// it removed and leave its voice; those who gained one get it.
    pub fn apply_access(&self, before: &HashMap<u64, HashSet<u64>>) {
        let after = self.audiences();
        let chans = self.channels.read().unwrap().clone();
        let mut kicked = Vec::new();
        for c in &chans {
            let (Some(old), Some(new)) = (before.get(&c.id), after.get(&c.id)) else { continue };
            let lost: HashSet<u64> = old.difference(new).copied().collect();
            let gained: HashSet<u64> = new.difference(old).copied().collect();
            if !lost.is_empty() {
                self.send_users(&lost, &json!({ "t": "channel_delete", "id": c.id }));
                let mut v = self.voice.lock().unwrap();
                for u in &lost {
                    if v.get(u).is_some_and(|s| s.channel == c.id) {
                        kicked.extend(v.remove(u).map(|s| s.conn));
                    }
                }
            }
            if !gained.is_empty() {
                let last = self.store.last_id(c.id).unwrap_or(0);
                self.send_users(&gained, &json!({ "t": "channel", "channel": c, "last": last }));
            }
        }
        for conn in &kicked {
            self.send_conn(*conn, &json!({ "t": "voice_kicked" }));
        }
        // Their voice list changes too (a private call now shown or hidden).
        self.broadcast_voice();
    }

    /// Sends to everyone who may see channel `ch`.
    pub fn send_channel(&self, ch: u64, v: &Value) {
        let exists = self.channels.read().unwrap().iter().any(|c| c.id == ch);
        if !exists {
            return;
        }
        match self.private_audiences().remove(&ch) {
            None => self.send_all(v),
            Some(who) => self.deliver(v, |_, c| who.contains(&c.user)),
        }
    }

    fn voice_entries(&self) -> Vec<(u64, Value)> {
        let v = self.voice.lock().unwrap();
        let smuted = self.smuted.lock().unwrap();
        v.iter()
            .map(|(u, s)| {
                (s.channel, json!({ "user": u, "channel": s.channel, "muted": s.muted, "deaf": s.deaf,
                    "video": s.cam_id.is_some(), "screen": s.screen_id.is_some(), "cam_id": s.cam_id, "screen_id": s.screen_id,
                    "smuted": smuted.contains(u) }))
            })
            .collect()
    }

    /// Who is in which voice channel, as `uid` may see it.
    pub fn voice_list_for(&self, uid: u64) -> Value {
        let hidden = self.private_audiences();
        let list = self.voice_entries().into_iter().filter(|(ch, _)| hidden.get(ch).is_none_or(|w| w.contains(&uid))).map(|(_, v)| v);
        Value::Array(list.collect())
    }

    pub fn broadcast_voice(&self) {
        media::tidy(self);
        let entries = self.voice_entries();
        let hidden = self.private_audiences();
        let mut conns = self.conns.lock().unwrap();
        conns.retain(|_, c| {
            let list: Vec<&Value> = entries.iter().filter(|(ch, _)| hidden.get(ch).is_none_or(|w| w.contains(&c.user))).map(|(_, v)| v).collect();
            let text: Arc<str> = json!({ "t": "voice", "list": list }).to_string().into();
            c.tx.try_send(text).is_ok()
        });
    }

    /// Disconnect every connection of a user (used when banning).
    pub fn drop_user(&self, uid: u64) {
        self.drop_sessions(uid, None);
    }

    /// Disconnect a user's connections, except those signed in with the
    /// session `keep`. Removing a `Conn` drops its only sender, which ends
    /// its writer task and closes the socket.
    pub fn drop_sessions(&self, uid: u64, keep: Option<&str>) {
        let alive: HashSet<u64> = {
            let mut c = self.conns.lock().unwrap();
            c.retain(|_, x| x.user != uid || Some(x.session.as_str()) == keep);
            c.iter().filter(|(_, x)| x.user == uid).map(|(id, _)| *id).collect()
        };
        let had_voice = {
            let mut v = self.voice.lock().unwrap();
            if v.get(&uid).is_some_and(|s| !alive.contains(&s.conn)) {
                v.remove(&uid);
                true
            } else {
                false
            }
        };
        if had_voice {
            self.broadcast_voice();
        }
        if alive.is_empty() {
            self.send_all(&json!({ "t": "presence", "user": uid, "online": false }));
        }
    }

    /// Bytes `uid` may still upload before sending what they have.
    pub(crate) fn upload_room(&self, uid: u64) -> u64 {
        let cap = PENDING_BYTES.max(self.cfg.max_upload_mb * 1024 * 1024);
        let p = self.pending.lock().unwrap();
        match p.get(&uid) {
            Some(v) if v.len() >= PENDING_FILES => 0,
            Some(v) => cap.saturating_sub(v.iter().map(|f| f.1).sum()),
            None => cap,
        }
    }

    /// Count a finished upload against its owner. False when it does not
    /// fit (checked again here: the same person can upload in parallel).
    pub(crate) fn upload_add(&self, uid: u64, id: &str, size: u64) -> bool {
        let cap = PENDING_BYTES.max(self.cfg.max_upload_mb * 1024 * 1024);
        let mut p = self.pending.lock().unwrap();
        let v = p.entry(uid).or_default();
        if v.len() >= PENDING_FILES || v.iter().map(|f| f.1).sum::<u64>() + size > cap {
            return false;
        }
        v.push((id.to_string(), size));
        true
    }

    /// Uploads that were sent in a message or deleted no longer count.
    pub(crate) fn uploads_done(&self, ids: &[String]) {
        if ids.is_empty() {
            return;
        }
        let mut p = self.pending.lock().unwrap();
        for v in p.values_mut() {
            v.retain(|f| !ids.contains(&f.0));
        }
        p.retain(|_, v| !v.is_empty());
    }

    /// Of the given ids, those that are unsent uploads of `uid`.
    pub(crate) fn uploads_of(&self, uid: u64, ids: &[String]) -> Vec<String> {
        let p = self.pending.lock().unwrap();
        let Some(mine) = p.get(&uid) else { return Vec::new() };
        ids.iter().filter(|id| mine.iter().any(|f| f.0 == **id)).cloned().collect()
    }

    /// Allow a limited number of sign-in attempts per address per minute.
    pub fn allow_attempt(&self, ip: IpAddr) -> bool {
        // 127.0.0.1 is this PC itself, or a tunnel the host set up, which
        // everyone behind it shares: it gets a larger budget.
        let local = ip == IpAddr::V4(Ipv4Addr::LOCALHOST) || ip == IpAddr::V6(std::net::Ipv6Addr::LOCALHOST);
        // People who join with the invite code arrive from other 127.x
        // addresses, one per member (see internet.rs). New member keys cost
        // nothing to make, so all of them together also share one budget.
        let shared = IpAddr::V4(Ipv4Addr::new(127, 255, 255, 255));
        let mut l = self.limiter.lock().unwrap();
        let now = Instant::now();
        let mut count = |key: IpAddr, max: u32| {
            let e = l.entry(key).or_insert((0, now));
            if now.duration_since(e.1) > Duration::from_secs(60) {
                *e = (0, now);
            }
            e.0 += 1;
            e.0 <= max
        };
        if local {
            count(ip, 120)
        } else if ip.is_loopback() {
            count(ip, 15) && count(shared, 120)
        } else if web_tunnel::is_guest(ip) {
            // The same for browser guests, who can change address as easily.
            count(ip, 15) && count(IpAddr::V6(std::net::Ipv6Addr::UNSPECIFIED), 120)
        } else {
            count(ip, 15)
        }
    }

    /// What every member may know about the server.
    pub fn server_json(&self) -> serde_json::Value {
        json!({ "t": "server", "name": *self.name.read().unwrap(), "locked": self.invite_lock.read().unwrap().is_some(),
            "invite": self.invite(), "invite_key": *self.invite_key.read().unwrap() })
    }

    /// The code people type to join from another network.
    pub fn invite(&self) -> Option<String> {
        let code = self.internet.as_ref()?.code();
        let key = self.invite_key.read().unwrap();
        Some(if key.is_empty() { code.to_string() } else { format!("{code}-{key}") })
    }

    /// The address to share with people on the same network who want to join.
    pub fn lan_url(&self) -> Option<String> {
        util::lan_ip().map(|ip| format!("http://{ip}:{}{}", self.cfg.port, self.join_part()))
    }

    /// What an address needs at its end for new people to make an account:
    /// nothing until the owner makes a new invite link.
    pub fn join_part(&self) -> String {
        let key = self.invite_key.read().unwrap();
        if key.is_empty() { String::new() } else { format!("/#join={key}") }
    }

    pub fn local_url(&self) -> String {
        format!("http://127.0.0.1:{}", self.cfg.port)
    }
}

/// Open the database, bind the listeners and start serving in the
/// background of the current Tokio runtime.
pub async fn start(cfg: Config) -> Res<Arc<App>> {
    // `ring` builds everywhere without extra tools; the newer default
    // provider needs CMake and a C toolchain on the host.
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    std::fs::create_dir_all(cfg.data_dir.join("uploads"))?;
    std::fs::create_dir_all(cfg.data_dir.join("avatars"))?;
    let store = Store::open(&cfg.data_dir.join("ma.redb"))?;

    if store.channels()?.is_empty() {
        store.create_channel("general", "text")?;
        store.create_channel("Lounge", "voice")?;
    }
    let name = match store.meta_get("name")? {
        Some(n) => n,
        None => "Spot".to_string(),
    };

    // "salt:hash", or empty when it was taken away.
    let invite_lock = store.meta_get("invite_lock")?.and_then(|v| v.split_once(':').map(|(s, h)| (s.to_string(), h.to_string())));

    let invite_key = store.meta_get("invite_key")?.unwrap_or_default();

    // Bind before building state so a busy port is reported to the caller.
    let listener = tokio::net::TcpListener::bind(SocketAddr::new(Ipv4Addr::UNSPECIFIED.into(), cfg.port))
        .await
        .map_err(|e| format!("Port {} is not available: {e}", cfg.port))?;

    let tls = match cfg.https_port {
        Some(p) => match tls::listener(&cfg.data_dir, p).await {
            Ok(t) => Some(t),
            Err(e) => {
                eprintln!("HTTPS is off: {e}");
                None
            }
        },
        None => None,
    };

    // The call relay, for when members' PCs cannot reach each other directly.
    let turn = match turn::start().await {
        Ok(t) => Some(t),
        Err(e) => {
            eprintln!("The call relay could not start: {e}");
            None
        }
    };

    let internet = if cfg.internet {
        match internet::Host::start(&cfg.data_dir, cfg.port, turn.as_ref().map(|t| t.port)).await {
            Ok(h) => Some(h),
            Err(e) => {
                eprintln!("{e}");
                None
            }
        }
    } else {
        None
    };

    let users = store.users()?.into_iter().map(|u| (u.id, u)).collect();
    let channels = store.channels()?;
    let app = Arc::new(App {
        cfg,
        store,
        users: RwLock::new(users),
        channels: RwLock::new(channels),
        name: RwLock::new(name),
        invite_lock: RwLock::new(invite_lock),
        invite_key: RwLock::new(invite_key),
        conns: Mutex::new(HashMap::new()),
        voice: Mutex::new(HashMap::new()),
        media: Mutex::new(HashMap::new()),
        smuted: Mutex::new(HashSet::new()),
        next_conn: AtomicU64::new(1),
        https_on: tls.is_some(),
        internet,
        web: Mutex::new(None),
        turn,
        limiter: Mutex::new(HashMap::new()),
        reg_lock: Mutex::new(()),
        pending: Mutex::new(HashMap::new()),
    });

    // The call relay serves members who exist and are not banned.
    if let Some(t) = &app.turn {
        let weak = Arc::downgrade(&app);
        t.set_check(move |uid| weak.upgrade().and_then(|a| a.user(uid)).is_some_and(|u| !u.banned));
    }

    let router = api::router(app.clone());
    if app.internet.is_some() && app.cfg.browsers {
        if let Err(e) = web_tunnel::start(&app, router.clone()).await {
            eprintln!("Browser joining is off: {e}");
        }
    }
    let svc = router.clone().into_make_service_with_connect_info::<SocketAddr>();
    tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, svc).await {
            eprintln!("HTTP server stopped: {e}");
        }
    });
    if let Some((std_listener, config)) = tls {
        let svc = router.into_make_service_with_connect_info::<SocketAddr>();
        tokio::spawn(async move {
            if let Err(e) = axum_server::from_tcp_rustls(std_listener, config).serve(svc).await {
                eprintln!("HTTPS server stopped: {e}");
            }
        });
    }

    // Forget old sign-in attempt counters.
    let weak = Arc::downgrade(&app);
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(300));
        loop {
            tick.tick().await;
            let Some(app) = weak.upgrade() else { break };
            let now = Instant::now();
            app.limiter
                .lock()
                .unwrap()
                .retain(|_, (_, t)| now.duration_since(*t) < Duration::from_secs(60));
        }
    });

    // Temporary channels and disappearing messages.
    let weak = Arc::downgrade(&app);
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(10));
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            tick.tick().await;
            let Some(app) = weak.upgrade() else { break };
            let _ = tokio::task::spawn_blocking(move || ws::sweep_channels(&app)).await;
        }
    });

    // Delete uploads that never made it into a message: soon after start
    // (to catch files left from before), then every hour.
    let weak = Arc::downgrade(&app);
    tokio::spawn(async move {
        let first = tokio::time::Instant::now() + Duration::from_secs(60);
        let mut tick = tokio::time::interval_at(first, Duration::from_secs(3600));
        // After the PC sleeps, run once rather than catch up every hour missed.
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            tick.tick().await;
            let Some(app) = weak.upgrade() else { break };
            if let Ok(Err(e)) = tokio::task::spawn_blocking(move || sweep_uploads(&app)).await {
                eprintln!("Upload cleanup failed: {e}");
            }
        }
    });

    Ok(app)
}

/// Removes upload files older than `PENDING_KEEP` that no message uses.
fn sweep_uploads(app: &App) -> Res<()> {
    let dir = app.cfg.data_dir.join("uploads");
    let mut old = Vec::new();
    for entry in std::fs::read_dir(&dir)? {
        let Ok(entry) = entry else { continue };
        let Ok(name) = entry.file_name().into_string() else { continue };
        // Only files this server named (random 32-hex ids).
        if name.len() != 32 || !name.bytes().all(|b| b.is_ascii_hexdigit()) {
            continue;
        }
        let stale = entry
            .metadata()
            .ok()
            .filter(|m| m.is_file())
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|age| age > PENDING_KEEP);
        if stale {
            old.push(name);
        }
    }
    if old.is_empty() {
        return Ok(());
    }
    // The store forgets them first, so they can no longer be attached.
    let unused = app.store.drop_unused_files(&old)?;
    for id in &unused {
        let _ = std::fs::remove_file(dir.join(id));
    }
    app.uploads_done(&unused);
    Ok(())
}
