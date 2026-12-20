//! Joining over the internet, from any network, with no router setup.
//!
//! A PC behind a home router cannot be reached from outside, so the host
//! makes an outgoing connection instead. This uses the open-source iroh
//! library: every host has a permanent key, and its public half is the
//! server's invite code. Someone with the code can connect from anywhere.
//! iroh first meets through a public relay server and then moves to a
//! direct connection between the two PCs when their routers allow it.
//! Everything is encrypted end to end with the host's key, so relays only
//! ever carry scrambled data.
//!
//! Each browser request from a member becomes one stream that the host
//! copies to its own local web port, so the chat server itself is unchanged.

use crate::store::Res;
use iroh::endpoint::{presets, Connection, QuicTransportConfig, RecvStream, SendStream, VarInt};
use iroh::address_lookup::UserData;
use iroh::{Endpoint, EndpointId, SecretKey};

/// The part of an invite code that identifies a host: its public key.
pub type InviteId = EndpointId;
use std::collections::HashMap;
use std::net::{Ipv4Addr, SocketAddr};
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tokio::net::{TcpListener, TcpSocket, TcpStream};

const ALPN: &[u8] = b"ma-servers/1";
const PREFIX: &str = "spot-";
/// An invite code can end in "-" and this many hex digits: the part that
/// changes when the owner makes a new link (see `App::invite_key`). It says
/// who may make an account, not where the host is.
pub const INVITE_KEY: usize = 24;
/// Codes made before the program was called Spot.
const OLD_PREFIX: &str = "ma-";

/// An invite code's two parts: the host's address, and the changeable part
/// ("" when there is none).
pub fn split_key(code: &str) -> (&str, &str) {
    match code.rsplit_once('-') {
        Some((host, key)) if key.len() == INVITE_KEY && host.contains('-') => (host, key),
        _ => (code, ""),
    }
}

pub fn code_of(id: EndpointId) -> String {
    format!("{PREFIX}{id}")
}

/// Reads an invite code such as `ma-3f9a…` (64 hex digits after the dash).
pub fn parse_code(input: &str) -> Option<EndpointId> {
    let s = input.trim().to_ascii_lowercase();
    let s = s.strip_prefix(PREFIX).or_else(|| s.strip_prefix(OLD_PREFIX)).unwrap_or(&s);
    if s.len() != 64 || !s.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    s.parse().ok()
}

fn builder() -> iroh::endpoint::Builder {
    let mut quic = QuicTransportConfig::builder()
        // One stream can carry a lot of video, so more of it may be on its
        // way at once than the library allows by itself; all streams of one
        // member together get no more than that either.
        .stream_receive_window(VarInt::from_u32(16 << 20))
        .receive_window(VarInt::from_u32(24 << 20))
        .send_window(24 << 20);
    // See pace.rs. MA_CUBIC=1 goes back to the library's default.
    if std::env::var_os("MA_CUBIC").is_none() {
        quic = quic.congestion_controller_factory(std::sync::Arc::new(crate::pace::PaceConfig::default()));
    }
    let b = Endpoint::builder(presets::N0).transport_config(quic.build());
    // For testing: MA_RELAY_ONLY=1 turns direct connections off, so all
    // data takes the relay path that the hardest networks fall back to.
    if std::env::var_os("MA_RELAY_ONLY").is_some() {
        b.clear_ip_transports()
    } else {
        b
    }
}

/// The hosting side: accepts members and passes them to the local server.
pub struct Host {
    endpoint: Endpoint,
    code: String,
}

impl Host {
    /// `turn` is the call relay's port: connections that speak TURN
    /// instead of HTTP go there (see turn.rs).
    pub async fn start(data_dir: &Path, port: u16, turn: Option<u16>) -> Res<Host> {
        let endpoint = builder()
            .secret_key(load_key(data_dir))
            .alpns(vec![ALPN.to_vec()])
            .bind()
            .await
            .map_err(|e| format!("Internet joining could not start: {e}"))?;
        let code = code_of(endpoint.id());

        let ep = endpoint.clone();
        tokio::spawn(async move {
            while let Some(incoming) = ep.accept().await {
                tokio::spawn(async move {
                    let Ok(conn) = incoming.await else { return };
                    // The local server limits sign-in attempts per address.
                    // Give every member their own loopback address so one
                    // member cannot use up the allowance of the others.
                    let b = conn.remote_id();
                    let b = b.as_bytes();
                    let from = Ipv4Addr::new(127, 1 + b[0] % 254, b[1], 1 + b[2] % 254);
                    while let Ok((send, mut recv)) = conn.accept_bi().await {
                        tokio::spawn(async move {
                            // The joining PC passes on whatever connects to
                            // its local port: the page (HTTP) and the call
                            // relay (TURN) both arrive here. A TURN message
                            // starts with 0x00 or 0x01, HTTP with a letter.
                            let mut first = [0u8; 1];
                            let Some(Some(1)) = tokio::time::timeout(Duration::from_secs(60), recv.read(&mut first)).await.ok().map(|r| r.ok().flatten()) else {
                                return;
                            };
                            let to = match turn {
                                Some(t) if first[0] < 0x40 => t,
                                _ => port,
                            };
                            if let Ok(mut tcp) = connect_local(from, to).await {
                                if tcp.write_all(&first).await.is_err() {
                                    return;
                                }
                                let mut remote = tokio::io::join(recv, send);
                                let _ = tokio::io::copy_bidirectional(&mut tcp, &mut remote).await;
                            }
                        });
                    }
                });
            }
        });
        Ok(Host { endpoint, code })
    }

    /// The host's address, the first part of the invite code. It stays the
    /// same for as long as the data folder is kept.
    pub fn code(&self) -> &str {
        &self.code
    }

    /// Publishes (or takes back) the web address browsers join at, in the
    /// same signed DNS record through which members find this host.
    pub fn publish_web(&self, name: Option<&str>) {
        let data = name.and_then(|n| UserData::try_from(crate::web_tunnel::record(n)).ok());
        self.endpoint.set_user_data_for_address_lookup(data);
    }

    /// Waits until a relay is connected, so people outside can reach this PC.
    pub async fn wait_online(&self, max: Duration) -> bool {
        tokio::time::timeout(max, self.endpoint.online()).await.is_ok()
    }

    /// Waits, with no time limit, until a relay is connected. For when
    /// [`Host::wait_online`] gave up but the network may still come up later.
    pub async fn online(&self) {
        self.endpoint.online().await;
    }
}

/// The host's permanent key. Whoever has this file can pretend to be this
/// server, so it stays in the data folder and is never sent anywhere.
fn load_key(data_dir: &Path) -> SecretKey {
    let path = data_dir.join("internet.key");
    if let Ok(text) = std::fs::read_to_string(&path) {
        if let Some(bytes) = crate::util::unhex(text.trim()) {
            if let Ok(arr) = <[u8; 32]>::try_from(bytes.as_slice()) {
                return SecretKey::from_bytes(&arr);
            }
        }
    }
    let key = SecretKey::generate();
    let _ = std::fs::write(&path, crate::util::hex(&key.to_bytes()));
    key
}

async fn connect_local(from: Ipv4Addr, port: u16) -> std::io::Result<TcpStream> {
    let to = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    // No fallback to plain 127.0.0.1: the server treats that address as the
    // host PC itself (it may create the owner account), so a member must
    // never arrive from it. Windows and Linux route all of 127/8 locally.
    let socket = TcpSocket::new_v4()?;
    socket.bind(SocketAddr::from((from, 0)))?;
    socket.connect(to).await
}

/// The joining side: reaches hosts by invite code.
#[derive(Default)]
pub struct Dialer {
    endpoint: tokio::sync::OnceCell<Endpoint>,
    conns: Mutex<HashMap<EndpointId, Connection>>,
}

impl Dialer {
    pub fn new() -> Self {
        Self::default()
    }

    async fn connect(&self, id: EndpointId) -> Res<Connection> {
        if let Some(c) = self.conns.lock().unwrap().get(&id) {
            if c.close_reason().is_none() {
                return Ok(c.clone());
            }
        }
        let endpoint = self
            .endpoint
            .get_or_try_init(|| async { builder().bind().await })
            .await
            .map_err(|e| format!("Could not start the internet connection: {e}"))?;
        let unreachable = "Could not reach that server. Check the invite code, and that the host has Spot running.";
        let conn = tokio::time::timeout(Duration::from_secs(25), endpoint.connect(id, ALPN))
            .await
            .map_err(|_| unreachable)?
            .map_err(|_| unreachable)?;
        self.conns.lock().unwrap().insert(id, conn.clone());
        Ok(conn)
    }

    async fn open(&self, id: EndpointId) -> Res<(SendStream, RecvStream)> {
        let conn = self.connect(id).await?;
        if let Ok(pair) = conn.open_bi().await {
            return Ok(pair);
        }
        // The connection died since it was last used (the host restarted,
        // or this PC changed network): connect again once.
        self.conns.lock().unwrap().remove(&id);
        let conn = self.connect(id).await?;
        Ok(conn.open_bi().await.map_err(|e| e.to_string())?)
    }

    /// Makes sure the host can be reached. Call before [`Dialer::forward`].
    pub async fn check(&self, id: EndpointId) -> Res<()> {
        self.connect(id).await.map(|_| ())
    }

    /// Passes everything that connects to `listener` on to the host.
    pub async fn forward(self: std::sync::Arc<Self>, id: EndpointId, listener: TcpListener) {
        loop {
            // An accept error (for example too many open connections) is
            // temporary: keep the relay alive, since its port stays in use.
            let Ok((mut tcp, _)) = listener.accept().await else {
                tokio::time::sleep(Duration::from_millis(50)).await;
                continue;
            };
            let me = self.clone();
            tokio::spawn(async move {
                if let Ok((send, recv)) = me.open(id).await {
                    let mut remote = tokio::io::join(recv, send);
                    let _ = tokio::io::copy_bidirectional(&mut tcp, &mut remote).await;
                }
            });
        }
    }
}
