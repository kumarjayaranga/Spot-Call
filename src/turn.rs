//! A small TURN relay (RFC 8656): TCP towards the browsers, UDP relays on
//! this PC's loopback address.
//!
//! Calls normally go straight between the members' PCs. Some networks do
//! not allow that (mobile data, many home routers): the call then joins, but
//! no sound or picture arrives. With this relay the media can go through the
//! host instead. A friend reaches it through the same invite-code tunnel
//! that carries the page (see internet.rs), and the host's own page reaches
//! it on 127.0.0.1. Nothing has to be opened on any router.
//!
//! The relays only pass data between each other: every relay address is on
//! 127.0.0.1, and a relay sends only to another live relay. So the relay
//! cannot be used to reach anything else, on this PC or on the internet.
//!
//! Every member gets their own sign-in for it (their user id, and a password
//! derived from it), checked against the member list on every request, so a
//! banned member loses the relay too.

use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream, UdpSocket};
use tokio::sync::mpsc;
use tokio::time::Instant;

const MAGIC: u32 = 0x2112_A442;
const REALM: &str = "spot";
/// At most this many relays at the same time. A browser makes one per call
/// link and network adapter: a full call (12 people) with up to three
/// adapters each fits.
const MAX_RELAYS: usize = 12 * 11 * 3;
/// At most this many for one member.
const MAX_PER_USER: usize = 11 * 3;
/// At most this many connections to the relay at the same time.
const MAX_CONNECTIONS: usize = 1024;
const LIFETIME: u32 = 600;
const PERMISSION: Duration = Duration::from_secs(300);
/// A connection that has no relay is closed after this long.
const IDLE: Duration = Duration::from_secs(60);
/// The largest message taken from a browser.
const MAX_MESSAGE: usize = 8192;

// Methods, and the class bits added to them.
const BINDING: u16 = 0x0001;
const ALLOCATE: u16 = 0x0003;
const REFRESH: u16 = 0x0004;
const SEND: u16 = 0x0006;
const DATA: u16 = 0x0007;
const CREATE_PERMISSION: u16 = 0x0008;
const CHANNEL_BIND: u16 = 0x0009;
const INDICATION: u16 = 0x0010;
const SUCCESS: u16 = 0x0100;
const ERROR: u16 = 0x0110;

// Attributes.
const A_USERNAME: u16 = 0x0006;
const A_INTEGRITY: u16 = 0x0008;
const A_ERROR: u16 = 0x0009;
const A_CHANNEL: u16 = 0x000C;
const A_LIFETIME: u16 = 0x000D;
const A_PEER: u16 = 0x0012;
const A_DATA: u16 = 0x0013;
const A_REALM: u16 = 0x0014;
const A_NONCE: u16 = 0x0015;
const A_RELAYED: u16 = 0x0016;
const A_TRANSPORT: u16 = 0x0019;
const A_MAPPED: u16 = 0x0020;
const A_FINGERPRINT: u16 = 0x8028;

/// Who may use the relay: given a user id, whether they may (exists, not banned).
type Check = Box<dyn Fn(u64) -> bool + Send + Sync>;

/// The running relay.
pub struct Turn {
    /// The TCP port on 127.0.0.1.
    pub port: u16,
    shared: Arc<Shared>,
}

impl Turn {
    /// The sign-in for one member: their user id, and a password only this
    /// server can work out.
    pub fn credential(&self, uid: u64) -> (String, String) {
        let user = uid.to_string();
        let pass = password(&self.shared.secret, &user);
        (user, pass)
    }

    /// Sets who may use the relay. Until it is set, nobody may.
    pub fn set_check(&self, check: impl Fn(u64) -> bool + Send + Sync + 'static) {
        let _ = self.shared.check.set(Box::new(check));
    }
}

struct Shared {
    secret: [u8; 20],
    nonce: String,
    check: OnceLock<Check>,
    /// The live relays, all on 127.0.0.1: port -> the member using it.
    relays: Mutex<HashMap<u16, u64>>,
    connections: Arc<tokio::sync::Semaphore>,
}

fn password(secret: &[u8], user: &str) -> String {
    crate::util::hex(&hmac_sha1(secret, user.as_bytes()))
}

/// Starts the relay on a free port of 127.0.0.1.
pub async fn start() -> std::io::Result<Turn> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await?;
    let port = listener.local_addr()?.port();
    let mut secret = [0u8; 20];
    getrandom::getrandom(&mut secret).map_err(|e| std::io::Error::other(e.to_string()))?;
    let shared = Arc::new(Shared {
        secret,
        nonce: crate::util::rand_hex(8),
        check: OnceLock::new(),
        relays: Mutex::new(HashMap::new()),
        connections: Arc::new(tokio::sync::Semaphore::new(MAX_CONNECTIONS)),
    });
    let sh = shared.clone();
    tokio::spawn(async move {
        loop {
            let Ok(permit) = sh.connections.clone().acquire_owned().await else { return };
            match listener.accept().await {
                Ok((stream, peer)) => {
                    let sh = sh.clone();
                    tokio::spawn(async move {
                        let _ = serve(stream, peer, sh).await;
                        drop(permit);
                    });
                }
                Err(_) => tokio::time::sleep(Duration::from_millis(50)).await,
            }
        }
    });
    Ok(Turn { port, shared })
}

fn md5(data: &[u8]) -> [u8; 16] {
    use md5::Digest;
    md5::Md5::digest(data).into()
}

fn hmac_sha1(key: &[u8], data: &[u8]) -> [u8; 20] {
    use hmac::{Hmac, Mac};
    let mut mac = <Hmac<sha1::Sha1> as Mac>::new_from_slice(key).expect("any key length");
    mac.update(data);
    mac.finalize().into_bytes().into()
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &b in data {
        crc ^= b as u32;
        for _ in 0..8 {
            crc = if crc & 1 != 0 { (crc >> 1) ^ 0xEDB8_8320 } else { crc >> 1 };
        }
    }
    !crc
}

/// Relay addresses this relay may send to: another live relay.
fn is_relay(sh: &Shared, to: SocketAddr) -> bool {
    to.ip() == IpAddr::V4(Ipv4Addr::LOCALHOST) && sh.relays.lock().unwrap().contains_key(&to.port())
}

// ---- messages ---------------------------------------------------------------

struct Msg<'a> {
    kind: u16,
    tid: [u8; 12],
    raw: &'a [u8],
    /// (type, value, offset of the attribute in `raw`)
    attrs: Vec<(u16, &'a [u8], usize)>,
}

impl<'a> Msg<'a> {
    fn parse(raw: &'a [u8]) -> Option<Msg<'a>> {
        if raw.len() < 20 || u32::from_be_bytes(raw[4..8].try_into().ok()?) != MAGIC {
            return None;
        }
        let kind = u16::from_be_bytes([raw[0], raw[1]]);
        let len = u16::from_be_bytes([raw[2], raw[3]]) as usize;
        if raw.len() != 20 + len {
            return None;
        }
        let tid = raw[8..20].try_into().ok()?;
        let mut attrs = Vec::new();
        let mut off = 20;
        while off + 4 <= raw.len() {
            let t = u16::from_be_bytes([raw[off], raw[off + 1]]);
            let l = u16::from_be_bytes([raw[off + 2], raw[off + 3]]) as usize;
            let v = raw.get(off + 4..off + 4 + l)?;
            attrs.push((t, v, off));
            off += 4 + l.div_ceil(4) * 4;
        }
        Some(Msg { kind, tid, raw, attrs })
    }

    fn get(&self, t: u16) -> Option<&'a [u8]> {
        self.attrs.iter().find(|a| a.0 == t).map(|a| a.1)
    }

    fn text(&self, t: u16) -> Option<&'a str> {
        self.get(t).and_then(|v| std::str::from_utf8(v).ok())
    }

    fn peer(&self, v: &[u8]) -> Option<SocketAddr> {
        // IPv4 only: every relay is on 127.0.0.1.
        if v.len() != 8 || v[1] != 0x01 {
            return None;
        }
        let port = u16::from_be_bytes([v[2], v[3]]) ^ (MAGIC >> 16) as u16;
        let ip = u32::from_be_bytes(v[4..8].try_into().ok()?) ^ MAGIC;
        Some(SocketAddr::from((Ipv4Addr::from(ip), port)))
    }

    /// The long-term credential checks out.
    fn integrity_ok(&self, key: &[u8]) -> bool {
        let Some(&(_, mac, off)) = self.attrs.iter().find(|a| a.0 == A_INTEGRITY) else {
            return false;
        };
        if mac.len() != 20 {
            return false;
        }
        // Computed over everything before the attribute, with the length
        // field as if the message ended right after it.
        let mut copy = self.raw[..off].to_vec();
        let len = (off + 24 - 20) as u16;
        copy[2..4].copy_from_slice(&len.to_be_bytes());
        hmac_sha1(key, &copy).as_slice() == mac
    }
}

struct Out {
    buf: Vec<u8>,
    tid: [u8; 12],
}

impl Out {
    fn new(kind: u16, tid: [u8; 12]) -> Self {
        let mut buf = Vec::with_capacity(128);
        buf.extend_from_slice(&kind.to_be_bytes());
        buf.extend_from_slice(&[0, 0]);
        buf.extend_from_slice(&MAGIC.to_be_bytes());
        buf.extend_from_slice(&tid);
        Out { buf, tid }
    }

    fn attr(mut self, t: u16, v: &[u8]) -> Self {
        self.buf.extend_from_slice(&t.to_be_bytes());
        self.buf.extend_from_slice(&(v.len() as u16).to_be_bytes());
        self.buf.extend_from_slice(v);
        while self.buf.len() % 4 != 0 {
            self.buf.push(0);
        }
        self
    }

    fn addr(self, t: u16, a: SocketAddr) -> Self {
        let port = a.port() ^ (MAGIC >> 16) as u16;
        let mut v = vec![0, 0];
        v.extend_from_slice(&port.to_be_bytes());
        match a.ip() {
            IpAddr::V4(ip) => {
                v[1] = 0x01;
                v.extend_from_slice(&(u32::from(ip) ^ MAGIC).to_be_bytes());
            }
            IpAddr::V6(ip) => {
                v[1] = 0x02;
                let mut mask = MAGIC.to_be_bytes().to_vec();
                mask.extend_from_slice(&self.tid);
                v.extend(ip.octets().iter().zip(mask).map(|(a, b)| a ^ b));
            }
        }
        self.attr(t, &v)
    }

    fn error(self, code: u16, reason: &str) -> Self {
        let mut v = vec![0, 0, (code / 100) as u8, (code % 100) as u8];
        v.extend_from_slice(reason.as_bytes());
        self.attr(A_ERROR, &v)
    }

    fn set_len(&mut self, extra: usize) {
        let len = (self.buf.len() - 20 + extra) as u16;
        self.buf[2..4].copy_from_slice(&len.to_be_bytes());
    }

    /// Adds MESSAGE-INTEGRITY (with a key) and FINGERPRINT.
    fn finish(mut self, key: Option<&[u8]>) -> Vec<u8> {
        if let Some(key) = key {
            self.set_len(24);
            let mac = hmac_sha1(key, &self.buf);
            self = self.attr(A_INTEGRITY, &mac);
        }
        self.set_len(8);
        let crc = crc32(&self.buf) ^ 0x5354_554E;
        self = self.attr(A_FINGERPRINT, &crc.to_be_bytes());
        self.buf
    }
}

fn channel_data(ch: u16, data: &[u8]) -> Vec<u8> {
    let mut b = Vec::with_capacity(4 + data.len() + 3);
    b.extend_from_slice(&ch.to_be_bytes());
    b.extend_from_slice(&(data.len() as u16).to_be_bytes());
    b.extend_from_slice(data);
    // Over TCP, channel data is padded to a multiple of 4.
    while b.len() % 4 != 0 {
        b.push(0);
    }
    b
}

// ---- one browser connection -----------------------------------------------------

#[derive(Default)]
struct Perms {
    /// Peer IP -> until when sending to and from it is allowed.
    ips: HashMap<IpAddr, Instant>,
    chans: HashMap<u16, SocketAddr>,
    chan_of: HashMap<SocketAddr, u16>,
}

impl Perms {
    fn allows(&self, ip: IpAddr) -> bool {
        self.ips.get(&ip).is_some_and(|t| *t > Instant::now())
    }
}

struct Relay {
    sock: Arc<UdpSocket>,
    port: u16,
    perms: Arc<Mutex<Perms>>,
    task: tokio::task::JoinHandle<()>,
    expires: Instant,
}

impl Relay {
    fn close(self, sh: &Shared) {
        self.task.abort();
        sh.relays.lock().unwrap().remove(&self.port);
    }
}

async fn read_frame(rd: &mut tokio::net::tcp::OwnedReadHalf) -> std::io::Result<Vec<u8>> {
    let mut head = [0u8; 4];
    rd.read_exact(&mut head).await?;
    let len = u16::from_be_bytes([head[2], head[3]]) as usize;
    let body = match head[0] >> 6 {
        // A STUN message: a 20-byte header, then `len` bytes.
        0 => 16 + len,
        // Channel data: padded to a multiple of 4.
        1 => len.div_ceil(4) * 4,
        _ => return Err(std::io::ErrorKind::InvalidData.into()),
    };
    if body > MAX_MESSAGE {
        return Err(std::io::ErrorKind::InvalidData.into());
    }
    let mut frame = head.to_vec();
    frame.resize(4 + body, 0);
    rd.read_exact(&mut frame[4..]).await?;
    if head[0] >> 6 == 1 {
        frame.truncate(4 + len);
    }
    Ok(frame)
}

async fn serve(stream: TcpStream, peer: SocketAddr, sh: Arc<Shared>) -> std::io::Result<()> {
    stream.set_nodelay(true)?;
    let (mut rd, mut wr) = stream.into_split();
    let (tx, mut rx) = mpsc::channel::<Vec<u8>>(512);
    let writer = tokio::spawn(async move {
        while let Some(b) = rx.recv().await {
            if wr.write_all(&b).await.is_err() {
                break;
            }
        }
    });
    let mut relay: Option<Relay> = None;
    // The member this connection signed in as (fixed by the first request).
    let mut who: Option<u64> = None;
    // A connection that never gets a relay is closed after IDLE.
    let idle = Instant::now() + IDLE;
    let result = async {
        loop {
            let deadline = relay.as_ref().map(|r| r.expires).unwrap_or(idle);
            let frame = match tokio::time::timeout_at(deadline, read_frame(&mut rd)).await {
                Ok(f) => f?,
                // The relay ran out, or nothing was asked for.
                Err(_) => return Ok(()),
            };
            if frame[0] >> 6 == 1 {
                // Channel data from the browser: on to the bound peer.
                let ch = u16::from_be_bytes([frame[0], frame[1]]);
                if let Some(r) = &relay {
                    let to = r.perms.lock().unwrap().chans.get(&ch).copied();
                    if let Some(to) = to.filter(|t| is_relay(&sh, *t)) {
                        let _ = r.sock.try_send_to(&frame[4..], to);
                    }
                }
                continue;
            }
            let Some(msg) = Msg::parse(&frame) else { continue };
            if let Some(reply) = handle(&msg, peer, &sh, &mut relay, &mut who, &tx).await {
                if tx.send(reply).await.is_err() {
                    return Ok(());
                }
            }
        }
    }
    .await;
    if let Some(r) = relay.take() {
        r.close(&sh);
    }
    writer.abort();
    result
}

async fn handle(
    msg: &Msg<'_>,
    peer: SocketAddr,
    sh: &Arc<Shared>,
    relay: &mut Option<Relay>,
    who: &mut Option<u64>,
    tx: &mpsc::Sender<Vec<u8>>,
) -> Option<Vec<u8>> {
    let method = msg.kind & 0x3EEF;
    let class = msg.kind & 0x0110;
    if class == INDICATION {
        if method == SEND {
            let r = relay.as_ref()?;
            let to = msg.peer(msg.get(A_PEER)?)?;
            let data = msg.get(A_DATA)?;
            if r.perms.lock().unwrap().allows(to.ip()) && is_relay(sh, to) {
                let _ = r.sock.try_send_to(data, to);
            }
        }
        return None;
    }
    if class != 0 {
        return None;
    }
    if method == BINDING {
        return Some(Out::new(BINDING | SUCCESS, msg.tid).addr(A_MAPPED, peer).finish(None));
    }
    if !matches!(method, ALLOCATE | REFRESH | CREATE_PERMISSION | CHANNEL_BIND) {
        return Some(Out::new(method | ERROR, msg.tid).error(400, "Bad Request").finish(None));
    }

    // Everything else needs the credential handed out with the page.
    let unauthorized = |code: u16, reason: &str| {
        Some(
            Out::new(method | ERROR, msg.tid)
                .error(code, reason)
                .attr(A_REALM, REALM.as_bytes())
                .attr(A_NONCE, sh.nonce.as_bytes())
                .finish(None),
        )
    };
    if msg.get(A_INTEGRITY).is_none() || msg.text(A_USERNAME).is_none() {
        return unauthorized(401, "Unauthorized");
    }
    if msg.text(A_NONCE) != Some(sh.nonce.as_str()) {
        return unauthorized(438, "Stale Nonce");
    }
    let user = msg.text(A_USERNAME).unwrap_or_default();
    let Ok(uid) = user.parse::<u64>() else {
        return unauthorized(401, "Unauthorized");
    };
    let key = md5(format!("{user}:{REALM}:{}", password(&sh.secret, user)).as_bytes());
    if msg.text(A_REALM) != Some(REALM) || !msg.integrity_ok(&key) {
        return unauthorized(401, "Unauthorized");
    }
    // Checked every time: a member banned meanwhile loses the relay at the
    // next refresh (Chrome refreshes every few minutes).
    if !sh.check.get().is_some_and(|c| c(uid)) || who.is_some_and(|w| w != uid) {
        return Some(Out::new(method | ERROR, msg.tid).error(441, "Wrong Credentials").finish(Some(&key)));
    }
    *who = Some(uid);
    let key = Some(&key[..]);
    let fail = |code: u16, reason: &str| Some(Out::new(method | ERROR, msg.tid).error(code, reason).finish(key));

    match method {
        ALLOCATE => {
            if relay.is_some() {
                return fail(437, "Allocation Mismatch");
            }
            if msg.get(A_TRANSPORT).and_then(|v| v.first()) != Some(&17) {
                return fail(442, "Unsupported Transport Protocol");
            }
            {
                let relays = sh.relays.lock().unwrap();
                if relays.len() >= MAX_RELAYS || relays.values().filter(|u| **u == uid).count() >= MAX_PER_USER {
                    return fail(486, "Allocation Quota Reached");
                }
            }
            let Ok(sock) = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).await else {
                return fail(508, "Insufficient Capacity");
            };
            let Ok(addr) = sock.local_addr() else {
                return fail(508, "Insufficient Capacity");
            };
            let sock = Arc::new(sock);
            let perms = Arc::new(Mutex::new(Perms::default()));
            sh.relays.lock().unwrap().insert(addr.port(), uid);
            let task = tokio::spawn(relay_in(sock.clone(), perms.clone(), tx.clone()));
            *relay = Some(Relay { sock, port: addr.port(), perms, task, expires: Instant::now() + Duration::from_secs(LIFETIME as u64) });
            Some(
                Out::new(ALLOCATE | SUCCESS, msg.tid)
                    .addr(A_RELAYED, addr)
                    .addr(A_MAPPED, peer)
                    .attr(A_LIFETIME, &LIFETIME.to_be_bytes())
                    .finish(key),
            )
        }
        REFRESH => {
            let asked = msg.get(A_LIFETIME).and_then(|v| v.try_into().ok()).map(u32::from_be_bytes);
            if asked == Some(0) {
                if let Some(r) = relay.take() {
                    r.close(sh);
                }
                return Some(Out::new(REFRESH | SUCCESS, msg.tid).attr(A_LIFETIME, &0u32.to_be_bytes()).finish(key));
            }
            let Some(r) = relay.as_mut() else {
                return fail(437, "Allocation Mismatch");
            };
            r.expires = Instant::now() + Duration::from_secs(LIFETIME as u64);
            Some(Out::new(REFRESH | SUCCESS, msg.tid).attr(A_LIFETIME, &LIFETIME.to_be_bytes()).finish(key))
        }
        CREATE_PERMISSION => {
            let Some(r) = relay.as_ref() else {
                return fail(437, "Allocation Mismatch");
            };
            let peers: Vec<SocketAddr> = msg.attrs.iter().filter(|a| a.0 == A_PEER).filter_map(|a| msg.peer(a.1)).collect();
            if peers.is_empty() || peers.iter().any(|p| p.ip() != IpAddr::V4(Ipv4Addr::LOCALHOST)) {
                return fail(403, "Forbidden");
            }
            let mut p = r.perms.lock().unwrap();
            for a in peers {
                p.ips.insert(a.ip(), Instant::now() + PERMISSION);
            }
            Some(Out::new(CREATE_PERMISSION | SUCCESS, msg.tid).finish(key))
        }
        CHANNEL_BIND => {
            let Some(r) = relay.as_ref() else {
                return fail(437, "Allocation Mismatch");
            };
            let ch = msg.get(A_CHANNEL).filter(|v| v.len() >= 2).map(|v| u16::from_be_bytes([v[0], v[1]]));
            let to = msg.get(A_PEER).and_then(|v| msg.peer(v));
            let (Some(ch), Some(to)) = (ch, to) else {
                return fail(400, "Bad Request");
            };
            if !(0x4000..=0x7FFE).contains(&ch) {
                return fail(400, "Bad Request");
            }
            if to.ip() != IpAddr::V4(Ipv4Addr::LOCALHOST) {
                return fail(403, "Forbidden");
            }
            let mut p = r.perms.lock().unwrap();
            if p.chans.get(&ch).is_some_and(|a| *a != to) || p.chan_of.get(&to).is_some_and(|c| *c != ch) {
                return fail(400, "Bad Request");
            }
            p.chans.insert(ch, to);
            p.chan_of.insert(to, ch);
            p.ips.insert(to.ip(), Instant::now() + PERMISSION);
            Some(Out::new(CHANNEL_BIND | SUCCESS, msg.tid).finish(key))
        }
        _ => None,
    }
}

/// Data arriving at a relay goes to its browser.
async fn relay_in(sock: Arc<UdpSocket>, perms: Arc<Mutex<Perms>>, tx: mpsc::Sender<Vec<u8>>) {
    let mut buf = vec![0u8; 65536];
    let mut tid = [0u8; 12];
    loop {
        let Ok((n, from)) = sock.recv_from(&mut buf).await else { return };
        let frame = {
            let p = perms.lock().unwrap();
            if !p.allows(from.ip()) {
                continue;
            }
            match p.chan_of.get(&from) {
                Some(ch) => channel_data(*ch, &buf[..n]),
                None => {
                    // A Data indication needs its own transaction id.
                    for (i, b) in tid.iter_mut().enumerate() {
                        *b = b.wrapping_add(1 + i as u8);
                    }
                    Out::new(DATA | INDICATION, tid).addr(A_PEER, from).attr(A_DATA, &buf[..n]).finish(None)
                }
            }
        };
        // A browser that does not keep up loses packets, as on any network.
        match tx.try_send(frame) {
            Ok(()) | Err(mpsc::error::TrySendError::Full(_)) => {}
            Err(mpsc::error::TrySendError::Closed(_)) => return,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crc32_matches_the_standard() {
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
    }

    #[test]
    fn integrity_round_trip() {
        let key = md5(b"spot:spot:secret");
        let msg = Out::new(ALLOCATE, [7; 12]).attr(A_USERNAME, b"spot").finish(Some(&key));
        let parsed = Msg::parse(&msg).unwrap();
        assert!(parsed.integrity_ok(&key));
        assert!(!parsed.integrity_ok(&md5(b"other")));
    }

    #[test]
    fn peer_address_round_trip() {
        let a: SocketAddr = "127.0.0.1:50123".parse().unwrap();
        let msg = Out::new(SEND | INDICATION, [1; 12]).addr(A_PEER, a).finish(None);
        let parsed = Msg::parse(&msg).unwrap();
        assert_eq!(parsed.peer(parsed.get(A_PEER).unwrap()), Some(a));
    }
}
