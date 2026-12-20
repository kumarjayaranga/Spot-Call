//! Realtime side. One WebSocket per open client carries messages, presence,
//! channel/member management and the signalling for peer-to-peer voice.

use crate::store::{Channel, Message as ChatMessage, ReplyRef, Role, User};
use crate::{util, App, Conn, Voice};
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, State};
use axum::response::Response;
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::mpsc;
use tokio::time::timeout;

const MAX_MESSAGE_CHARS: usize = 4000;
const PAGE: usize = 50;
const MAX_VOICE_PEERS: usize = 12;
const MAX_CHANNELS: usize = 100;
/// Longest life of a temporary channel, and longest disappearing-message timer.
const MAX_TTL_SECS: u64 = 30 * 24 * 3600;
const MAX_MEMBERS: usize = 500;

/// Private, temporary and disappearing settings, as the page sends them.
/// A missing field is left as it is.
#[derive(Deserialize, Default)]
struct ChannelOpts {
    #[serde(default)]
    private: Option<bool>,
    #[serde(default)]
    members: Option<Vec<u64>>,
    /// Seconds from now until the channel is deleted; 0 keeps it.
    #[serde(default)]
    ttl: Option<u64>,
    /// Seconds after which messages disappear; 0 keeps them.
    #[serde(default)]
    vanish: Option<u64>,
}

#[derive(Deserialize)]
#[serde(tag = "t", rename_all = "snake_case")]
enum In {
    Auth { token: String },
    Ping,
    Send {
        channel: u64,
        #[serde(default)]
        content: String,
        #[serde(default)]
        files: Vec<String>,
        #[serde(default)]
        reply: Option<u64>,
        #[serde(default)]
        nonce: Option<String>,
    },
    Edit { channel: u64, id: u64, content: String },
    Delete { channel: u64, id: u64 },
    History {
        channel: u64,
        #[serde(default)]
        before: Option<u64>,
        rid: u64,
    },
    Typing { channel: u64 },
    /// Throw away uploads that will not be sent after all (the person
    /// removed them from the message box).
    UploadDrop { files: Vec<String> },
    ChannelCreate {
        name: String,
        kind: String,
        #[serde(flatten)]
        opts: ChannelOpts,
    },
    ChannelUpdate {
        id: u64,
        #[serde(default)]
        name: Option<String>,
        #[serde(default)]
        topic: Option<String>,
        #[serde(flatten)]
        opts: ChannelOpts,
    },
    ChannelDelete { id: u64 },
    SetRole { user: u64, role: String },
    SetBanned { user: u64, banned: bool },
    ServerUpdate { name: String },
    VoiceJoin {
        channel: u64,
        resume: Option<String>,
        #[serde(default)]
        muted: bool,
        #[serde(default)]
        deaf: bool,
    },
    VoiceLeave,
    VoiceState {
        muted: bool,
        deaf: bool,
        #[serde(default)]
        video: bool,
        #[serde(default)]
        screen: bool,
    },
    /// Server mute: staff silence someone for the whole server.
    VoiceMute { user: u64, muted: bool },
    /// Staff take someone out of the voice channel they are in.
    VoiceKick { user: u64 },
    Signal { to: u64, data: Value },
}

/// Separate allowances, so voice signalling cannot starve other actions.
struct Limits {
    chat: Bucket,
    other: Bucket,
    signal: Bucket,
}

/// Simple allowance: `cap` actions, refilled over `per`.
struct Bucket {
    tokens: f64,
    cap: f64,
    per: f64,
    last: Instant,
}

impl Bucket {
    fn new(cap: f64, per_secs: f64) -> Self {
        Bucket { tokens: cap, cap, per: per_secs, last: Instant::now() }
    }
    fn take(&mut self) -> bool {
        let now = Instant::now();
        let dt = now.duration_since(self.last).as_secs_f64();
        self.last = now;
        self.tokens = (self.tokens + dt * self.cap / self.per).min(self.cap);
        if self.tokens >= 1.0 {
            self.tokens -= 1.0;
            true
        } else {
            false
        }
    }
}

pub async fn handler(
    ws: WebSocketUpgrade,
    State(app): State<Arc<App>>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
) -> Response {
    ws.max_message_size(128 * 1024)
        .max_frame_size(128 * 1024)
        .on_upgrade(move |socket| run(socket, app, addr))
}

async fn run(socket: WebSocket, app: Arc<App>, addr: SocketAddr) {
    let (mut sink, mut stream) = socket.split();

    // The first frame must be the login token. It is sent inside the socket
    // rather than in the URL so it never lands in logs or history.
    let user = match timeout(Duration::from_secs(15), stream.next()).await {
        Ok(Some(Ok(Message::Text(t)))) => match serde_json::from_str::<In>(&t) {
            Ok(In::Auth { token }) => tokio::task::block_in_place(|| app.user_from_token(&token))
                .map(|u| (u, util::sha256_hex(&token))),
            _ => None,
        },
        _ => None,
    };
    let Some((user, session)) = user else {
        let _ = sink.send(Message::Text(json!({ "t": "auth_failed" }).to_string())).await;
        let _ = sink.close().await;
        return;
    };
    let uid = user.id;

    let (tx, mut rx) = mpsc::channel::<Arc<str>>(512);
    let media = util::rand_hex(16);
    let conn = app.next_conn.fetch_add(1, Ordering::Relaxed);
    let first = {
        let mut c = app.conns.lock().unwrap();
        let first = !c.values().any(|x| x.user == uid);
        c.insert(conn, Conn { user: uid, session: session.clone(), tx, media: media.clone() });
        first
    };
    // A password change between the token check and the insert above
    // would have missed this socket: check the session still exists.
    let valid = tokio::task::block_in_place(|| app.store.session_get(&session)).ok().flatten() == Some(uid);
    if !valid {
        app.conns.lock().unwrap().remove(&conn);
        let _ = sink.send(Message::Text(json!({ "t": "auth_failed" }).to_string())).await;
        let _ = sink.close().await;
        return;
    }
    if first {
        app.send_all(&json!({ "t": "presence", "user": uid, "online": true }));
    }
    let hello = tokio::task::block_in_place(|| ready(&app, &user, addr, &media));
    app.send_conn(conn, &hello);

    // Writer: ends when the connection is removed from `conns` (which drops
    // the only sender), for example on a ban or a full queue.
    tokio::spawn(async move {
        while let Some(m) = rx.recv().await {
            if sink.send(Message::Text(m.to_string())).await.is_err() {
                break;
            }
        }
        let _ = sink.close().await;
    });

    let mut limits = Limits {
        chat: Bucket::new(8.0, 6.0),
        other: Bucket::new(60.0, 10.0),
        // Voice set-up sends many small signals (ICE candidates) to every
        // peer at once: 400 at most, refilling 40 per second.
        signal: Bucket::new(400.0, 10.0),
    };
    // Clients ping regularly. Allow for background timer throttling.
    while let Ok(Some(Ok(msg))) = timeout(Duration::from_secs(75), stream.next()).await {
        match msg {
            Message::Text(t) => {
                let keep = tokio::task::block_in_place(|| handle(&app, uid, conn, &t, &mut limits));
                if !keep {
                    break;
                }
            }
            Message::Close(_) => break,
            _ => {}
        }
    }

    let last = {
        let mut c = app.conns.lock().unwrap();
        c.remove(&conn);
        !c.values().any(|x| x.user == uid)
    };
    let left_voice = {
        let mut v = app.voice.lock().unwrap();
        if v.get(&uid).map(|s| s.conn == conn).unwrap_or(false) {
            v.remove(&uid);
            true
        } else {
            false
        }
    };
    if left_voice {
        app.broadcast_voice();
    }
    if last {
        app.send_all(&json!({ "t": "presence", "user": uid, "online": false }));
    }
}

/// Everything a client needs to draw the interface after connecting.
/// How this client reaches the call relay, if it can.
fn turn_for(app: &App, addr: SocketAddr, uid: u64) -> Option<Value> {
    let t = app.turn.as_ref()?;
    let url = match addr.ip() {
        // The host PC itself.
        ip if ip == IpAddr::V4(Ipv4Addr::LOCALHOST) || ip == IpAddr::V6(Ipv6Addr::LOCALHOST) => {
            format!("turn:127.0.0.1:{}?transport=tcp", t.port)
        }
        // A member through the invite-code tunnel: the relay is reached at
        // the page's own address on their PC (the page fills it in).
        IpAddr::V4(ip) if ip.is_loopback() && app.internet.is_some() => "turn:{page}?transport=tcp".to_string(),
        // On the local network, calls connect directly.
        _ => return None,
    };
    let (username, credential) = t.credential(uid);
    Some(json!({ "urls": url, "username": username, "credential": credential }))
}

fn ready(app: &App, me: &User, addr: SocketAddr, media: &str) -> Value {
    let users: Vec<Value> = app.users.read().unwrap().values().map(App::public_user).collect();
    let channels: Vec<_> = app.channels.read().unwrap().iter().filter(|c| App::can_see(me, c)).cloned().collect();
    let mut last = HashMap::new();
    for c in channels.iter().filter(|c| c.kind == "text") {
        last.insert(c.id.to_string(), app.store.last_id(c.id).unwrap_or(0));
    }
    json!({
        "t": "ready",
        "me": me.id,
        "server": { "name": *app.name.read().unwrap(), "version": crate::VERSION, "locked": app.invite_lock.read().unwrap().is_some() },
        "users": users,
        "online": app.online().into_iter().collect::<Vec<_>>(),
        "channels": channels,
        "last": last,
        "voice": app.voice_list_for(me.id),
        "ice": app.cfg.ice,
        "turn": turn_for(app, addr, me.id),
        "media": media,
        "max_upload_mb": app.cfg.max_upload_mb,
        "https_port": if app.https_on { app.cfg.https_port } else { None },
        "port": app.cfg.port,
        "lan_ip": util::lan_ip().map(|ip| ip.to_string()),
        "invite": app.invite(),
        "invite_key": *app.invite_key.read().unwrap(),
    })
}

/// Returns false when the connection should be closed.
fn handle(app: &Arc<App>, uid: u64, conn: u64, text: &str, limits: &mut Limits) -> bool {
    if !app.conns.lock().unwrap().contains_key(&conn) {
        return false;
    }
    // Re-read the user on every message so role changes and bans apply at once.
    let me = match app.user(uid) {
        Some(u) if !u.banned => u,
        _ => return false,
    };
    let Ok(msg) = serde_json::from_str::<In>(text) else {
        return true;
    };
    if let Err(e) = act(app, &me, conn, msg, limits) {
        app.send_conn(conn, &json!({ "t": "error", "message": e }));
    }
    true
}

fn db<E: std::fmt::Display>(e: E) -> String {
    eprintln!("storage error: {e}");
    "The server could not save that. Try again.".to_string()
}

fn need(me: &User, role: Role) -> Result<(), String> {
    if me.role.rank() >= role.rank() {
        Ok(())
    } else {
        Err("You do not have permission to do that.".to_string())
    }
}

fn tidy(s: &str, max: usize) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(max).collect()
}

fn snippet(m: &ChatMessage) -> String {
    if m.content.is_empty() {
        return m.files.first().map(|f| f.name.clone()).unwrap_or_default();
    }
    tidy(&m.content, 140)
}

/// The kind of channel `id`, when it exists and `me` may see it.
fn channel_kind(app: &App, me: &User, id: u64) -> Option<String> {
    app.channels.read().unwrap().iter().find(|c| c.id == id && App::can_see(me, c)).map(|c| c.kind.clone())
}

/// Whether user `uid` may see channel `id` right now (fresh lookup).
fn still_sees(app: &App, uid: u64, id: u64) -> bool {
    let Some(u) = app.user(uid).filter(|u| !u.banned) else { return false };
    app.channels.read().unwrap().iter().any(|c| c.id == id && App::can_see(&u, c))
}

/// Text channels that are public and permanent. A server keeps at least
/// one, so everyone always has somewhere to talk.
fn open_text_channels(chans: &[Channel]) -> usize {
    chans.iter().filter(|c| c.kind == "text" && !c.private && c.expires.is_none()).count()
}

/// Applies private/temporary/disappearing settings to `c`.
fn apply_opts(app: &App, c: &mut Channel, o: ChannelOpts) -> Result<(), String> {
    if let Some(p) = o.private {
        c.private = p;
    }
    if let Some(m) = o.members {
        let users = app.users.read().unwrap();
        let mut m: Vec<u64> = m.into_iter().filter(|u| users.contains_key(u)).collect();
        m.sort_unstable();
        m.dedup();
        if m.len() > MAX_MEMBERS {
            return Err(format!("A private channel can have at most {MAX_MEMBERS} members."));
        }
        c.members = m;
    }
    if let Some(t) = o.ttl {
        if t > MAX_TTL_SECS {
            return Err("A temporary channel can last at most 30 days.".into());
        }
        c.expires = if t == 0 { None } else { Some(util::now_ms() + t.max(60) * 1000) };
    }
    // A public channel keeps no member list: it would show everyone who
    // used to be in it.
    if !c.private {
        c.members.clear();
    }
    if let Some(v) = o.vanish {
        if v > MAX_TTL_SECS {
            return Err("Messages can disappear after at most 30 days.".into());
        }
        if c.kind != "text" && v != 0 {
            return Err("Only text channels have disappearing messages.".into());
        }
        let v = if v == 0 { 0 } else { v.max(30) };
        // Switching it on: only messages from now on disappear.
        if v != 0 && c.vanish == 0 {
            c.vanish_from = app.store.last_id(c.id).map_err(db)? + 1;
        }
        c.vanish = v;
    }
    Ok(())
}

/// Deletes a channel and tells those who could see it. With `keep_open`,
/// refuses to remove the last public, permanent text channel; the check
/// and the removal happen under one lock, so two admins cannot each
/// remove one of the last two.
fn remove_channel(app: &App, id: u64, keep_open: bool) -> Result<(), String> {
    let who = app.audiences().remove(&id).unwrap_or_default();
    {
        let mut chans = app.channels.write().unwrap();
        if !chans.iter().any(|c| c.id == id) {
            return Ok(());
        }
        let rest: Vec<Channel> = chans.iter().filter(|c| c.id != id).cloned().collect();
        if keep_open && open_text_channels(&rest) == 0 {
            return Err("A server needs at least one public, permanent text channel.".into());
        }
        *chans = rest;
    }
    let files = app.store.delete_channel(id).map_err(db)?;
    remove_uploads(app, &files);
    let kicked: Vec<u64> = {
        let mut v = app.voice.lock().unwrap();
        let gone: Vec<u64> = v.iter().filter(|(_, s)| s.channel == id).map(|(u, _)| *u).collect();
        gone.iter().filter_map(|u| v.remove(u)).map(|s| s.conn).collect()
    };
    app.send_users(&who, &json!({ "t": "channel_delete", "id": id }));
    if !kicked.is_empty() {
        app.broadcast_voice();
    }
    Ok(())
}

/// Runs every few seconds: deletes temporary channels whose time is up
/// and messages whose disappearing timer ran out.
pub(crate) fn sweep_channels(app: &App) {
    let now = util::now_ms();
    let chans = app.channels.read().unwrap().clone();
    for c in &chans {
        if c.expires.is_some_and(|t| t <= now) {
            if let Err(e) = remove_channel(app, c.id, false) {
                eprintln!("Could not remove temporary channel: {e}");
            }
            continue;
        }
        if c.vanish == 0 || c.kind != "text" {
            continue;
        }
        let before = now.saturating_sub(c.vanish * 1000);
        match app.store.delete_messages_before(c.id, c.vanish_from, before) {
            Ok((ids, files)) => {
                remove_uploads(app, &files);
                // One message for all of them: hundreds of single ones at
                // once could overflow a slow client's queue.
                if !ids.is_empty() {
                    app.send_channel(c.id, &json!({ "t": "msg_delete", "channel": c.id, "ids": ids }));
                }
            }
            Err(e) => eprintln!("Could not remove disappearing messages: {e}"),
        }
    }
}

fn remove_uploads(app: &App, ids: &[String]) {
    for id in ids {
        let _ = std::fs::remove_file(app.cfg.data_dir.join("uploads").join(id));
    }
}

// A manual join can move a call to another device. An automatic retry
// must not displace someone who has since joined in a different window.
fn call_for_join(active: Option<&Voice>, channel: u64, resume: Option<String>) -> Result<String, String> {
    let Some(id) = resume else { return Ok(util::rand_hex(8)) };
    if active.is_some_and(|s| s.channel != channel || s.call_id != id) {
        return Err("Voice is active in another window.".into());
    }
    if id.len() != 16 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Please join the channel again.".into());
    }
    Ok(id)
}

fn act(app: &Arc<App>, me: &User, conn: u64, msg: In, limits: &mut Limits) -> Result<(), String> {
    match msg {
        In::Send { .. } | In::Edit { .. } => {
            if !limits.chat.take() {
                return Err("You are sending messages too fast. Wait a moment.".into());
            }
        }
        In::Signal { .. } => {
            if !limits.signal.take() {
                return Err("Slow down a moment.".into());
            }
        }
        _ => {
            // Tell the client, rather than drop the action without a word.
            if !limits.other.take() {
                return Err("Slow down a moment.".into());
            }
        }
    }

    match msg {
        In::Auth { .. } => {}
        In::Ping => app.send_conn(conn, &json!({ "t": "pong" })),

        // ---- messages -------------------------------------------------------
        In::Send { channel, content, files, reply, nonce } => {
            let content = content.trim().to_string();
            if content.chars().count() > MAX_MESSAGE_CHARS {
                return Err(format!("Messages can be at most {MAX_MESSAGE_CHARS} characters."));
            }
            if channel_kind(app, me, channel).as_deref() != Some("text") {
                return Err("That channel no longer exists.".into());
            }
            if files.len() > 10 {
                return Err("A message can have at most 10 attachments.".into());
            }
            let mut metas = Vec::new();
            for id in &files {
                match app.store.file_get(id).map_err(db)? {
                    Some(f) if f.by == me.id => metas.push(f),
                    _ => return Err("An attachment could not be found. Upload it again.".into()),
                }
            }
            if content.is_empty() && metas.is_empty() {
                return Ok(());
            }
            let reply = match reply {
                Some(rid) => app
                    .store
                    .get_message(channel, rid)
                    .map_err(db)?
                    .map(|m| ReplyRef { id: m.id, author: m.author, text: snippet(&m) }),
                None => None,
            };
            let Some(m) = app
                .store
                .add_message(channel, me.id, content, metas, reply, util::now_ms())
                .map_err(db)?
            else {
                return Err("An attachment could not be found. Upload it again.".into());
            };
            // Sent files no longer count against the unsent-upload limit.
            app.uploads_done(&files);
            // Removed from the channel while sending: take it back.
            if !still_sees(app, me.id, channel) {
                let _ = app.store.delete_message(channel, m.id);
                let ids: Vec<String> = m.files.iter().map(|f| f.id.clone()).collect();
                remove_uploads(app, &ids);
                return Err("That channel no longer exists.".into());
            }
            app.send_channel(channel, &json!({ "t": "msg", "m": m, "nonce": nonce }));
        }
        In::Edit { channel, id, content } => {
            if channel_kind(app, me, channel).is_none() {
                return Err("That channel no longer exists.".into());
            }
            let Some(mut m) = app.store.get_message(channel, id).map_err(db)? else {
                return Err("That message no longer exists.".into());
            };
            if m.author != me.id {
                return Err("You can only edit your own messages.".into());
            }
            let content = content.trim().to_string();
            if content.chars().count() > MAX_MESSAGE_CHARS {
                return Err(format!("Messages can be at most {MAX_MESSAGE_CHARS} characters."));
            }
            if content.is_empty() && m.files.is_empty() {
                return Err("A message cannot be empty. Delete it instead.".into());
            }
            m.content = content;
            m.edited = Some(util::now_ms());
            app.store.put_message(&m).map_err(db)?;
            app.send_channel(channel, &json!({ "t": "msg_edit", "m": m }));
        }
        In::Delete { channel, id } => {
            if channel_kind(app, me, channel).is_none() {
                return Err("That channel no longer exists.".into());
            }
            let Some(m) = app.store.get_message(channel, id).map_err(db)? else {
                return Ok(());
            };
            if m.author != me.id {
                need(me, Role::Admin)?;
            }
            app.store.delete_message(channel, id).map_err(db)?;
            let ids: Vec<String> = m.files.into_iter().map(|f| f.id).collect();
            remove_uploads(app, &ids);
            app.send_channel(channel, &json!({ "t": "msg_delete", "channel": channel, "id": id }));
        }
        In::History { channel, before, rid } => {
            if channel_kind(app, me, channel).as_deref() != Some("text") {
                return Err("That channel no longer exists.".into());
            }
            let messages = app.store.history(channel, before, PAGE).map_err(db)?;
            let more = messages.len() == PAGE;
            app.send_conn(
                conn,
                &json!({ "t": "history", "rid": rid, "channel": channel, "messages": messages, "more": more }),
            );
        }
        In::Typing { channel } => {
            if channel_kind(app, me, channel).as_deref() == Some("text") {
                app.send_channel(channel, &json!({ "t": "typing", "channel": channel, "user": me.id }));
            }
        }
        // Only the sender's own uploads that are not in a message. The
        // store checks that once more while it forgets them, so a message
        // sent at the same moment from another window keeps its files.
        In::UploadDrop { files } => {
            if files.len() > 10 {
                return Err("Remove at most 10 uploads at a time.".into());
            }
            let mine = app.uploads_of(me.id, &files);
            if !mine.is_empty() {
                let unused = app.store.drop_unused_files(&mine).map_err(db)?;
                remove_uploads(app, &unused);
                // Those that are in a message after all no longer count either.
                app.uploads_done(&mine);
            }
        }

        // ---- channels -------------------------------------------------------
        In::ChannelCreate { name, kind, opts } => {
            need(me, Role::Admin)?;
            let name = tidy(&name, 32);
            if name.is_empty() {
                return Err("Give the channel a name.".into());
            }
            if kind != "text" && kind != "voice" {
                return Err("Unknown channel type.".into());
            }
            if app.channels.read().unwrap().len() >= MAX_CHANNELS {
                return Err(format!("A server can have at most {MAX_CHANNELS} channels."));
            }
            let mut c = app.store.create_channel(&name, &kind).map_err(db)?;
            if let Err(e) = apply_opts(app, &mut c, opts) {
                let _ = app.store.delete_channel(c.id);
                return Err(e);
            }
            app.store.put_channel(&c).map_err(db)?;
            app.channels.write().unwrap().push(c.clone());
            app.send_channel(c.id, &json!({ "t": "channel", "channel": c }));
        }
        In::ChannelUpdate { id, name, topic, opts } => {
            need(me, Role::Admin)?;
            let Some(mut c) = app.channels.read().unwrap().iter().find(|c| c.id == id).cloned() else {
                return Err("That channel no longer exists.".into());
            };
            if let Some(n) = name {
                let n = tidy(&n, 32);
                if n.is_empty() {
                    return Err("Give the channel a name.".into());
                }
                c.name = n;
            }
            if let Some(t) = topic {
                c.topic = tidy(&t, 200);
            }
            apply_opts(app, &mut c, opts)?;
            let before = app.audiences();
            {
                let mut chans = app.channels.write().unwrap();
                let mut next = chans.clone();
                let Some(slot) = next.iter_mut().find(|x| x.id == id) else {
                    return Err("That channel no longer exists.".into());
                };
                *slot = c.clone();
                if open_text_channels(&next) == 0 {
                    return Err("Keep at least one text channel public and permanent.".into());
                }
                app.store.put_channel(&c).map_err(db)?;
                *chans = next;
            }
            app.send_channel(id, &json!({ "t": "channel", "channel": c }));
            app.apply_access(&before);
        }
        In::ChannelDelete { id } => {
            need(me, Role::Admin)?;
            remove_channel(app, id, true)?;
        }

        // ---- members and server settings ------------------------------------
        In::SetRole { user, role } => {
            need(me, Role::Owner)?;
            let role = match role.as_str() {
                "admin" => Role::Admin,
                "member" => Role::Member,
                _ => return Err("Unknown role.".into()),
            };
            // Read, change and save under the write lock, so a concurrent
            // change (such as a new password) is not overwritten.
            let before = app.audiences();
            let target = {
                let mut users = app.users.write().unwrap();
                let Some(cur) = users.get_mut(&user) else {
                    return Err("That member no longer exists.".into());
                };
                if cur.role == Role::Owner {
                    return Err("The owner's role cannot be changed.".into());
                }
                let mut next = cur.clone();
                next.role = role;
                app.store.put_user(&next).map_err(db)?;
                *cur = next.clone();
                next
            };
            app.send_all(&json!({ "t": "user", "user": App::public_user(&target) }));
            // Admins see every private channel; members only their own.
            app.apply_access(&before);
            // A server mute does not follow someone into the staff: the
            // admin who set it could no longer take it off (equal role).
            if target.role == Role::Admin && app.smuted.lock().unwrap().remove(&target.id) {
                app.broadcast_voice();
            }
        }
        In::SetBanned { user, banned } => {
            need(me, Role::Admin)?;
            // Same as SetRole: change the current record under the lock.
            let target = {
                let mut users = app.users.write().unwrap();
                let Some(cur) = users.get_mut(&user) else {
                    return Err("That member no longer exists.".into());
                };
                if cur.role.rank() >= me.role.rank() {
                    return Err("You can only ban members below your own role.".into());
                }
                let mut next = cur.clone();
                next.banned = banned;
                app.store.put_user(&next).map_err(db)?;
                *cur = next.clone();
                next
            };
            if banned {
                app.store.sessions_del_user(target.id, None).map_err(db)?;
                app.drop_user(target.id);
            }
            app.send_all(&json!({ "t": "user", "user": App::public_user(&target) }));
        }
        In::ServerUpdate { name } => {
            need(me, Role::Owner)?;
            let name = tidy(&name, 40);
            if name.is_empty() {
                return Err("Give the server a name.".into());
            }
            app.store.meta_set("name", &name).map_err(db)?;
            *app.name.write().unwrap() = name;
            app.send_all(&app.server_json());
        }

        // ---- voice ----------------------------------------------------------
        // Audio travels directly between the people in a voice channel
        // (WebRTC). The server only introduces them to each other.
        In::VoiceJoin { channel, resume, muted, deaf } => {
            if channel_kind(app, me, channel).as_deref() != Some("voice") {
                return Err("That voice channel no longer exists.".into());
            }
            let (peers, replaced, call_id) = {
                let mut v = app.voice.lock().unwrap();
                let call_id = call_for_join(v.get(&me.id), channel, resume)?;
                let peers: Vec<u64> = v
                    .iter()
                    .filter(|(u, s)| s.channel == channel && **u != me.id)
                    .map(|(u, _)| *u)
                    .collect();
                if peers.len() >= MAX_VOICE_PEERS {
                    return Err("That voice channel is full.".into());
                }
                let old = v.insert(me.id, Voice {
                    channel, conn, call_id: call_id.clone(), muted: muted || deaf, deaf,
                    cam_id: None, screen_id: None,
                });
                (peers, old.filter(|o| o.conn != conn).map(|o| o.conn), call_id)
            };
            // Access may have been taken away while joining (removed from
            // the channel, demoted): check again now that the entry is in, so
            // either this check or that change's clean-up sees it.
            if !still_sees(app, me.id, channel) {
                let mut v = app.voice.lock().unwrap();
                if v.get(&me.id).is_some_and(|s| s.conn == conn && s.channel == channel) {
                    v.remove(&me.id);
                }
                drop(v);
                app.broadcast_voice();
                return Err("That voice channel no longer exists.".into());
            }
            if let Some(old_conn) = replaced {
                app.send_conn(old_conn, &json!({ "t": "voice_moved" }));
            }
            let smuted = app.smuted.lock().unwrap().contains(&me.id);
            app.send_conn(conn, &json!({ "t": "voice_joined", "channel": channel, "peers": peers,
                "call_id": call_id, "smuted": smuted }));
            app.broadcast_voice();
        }
        In::VoiceLeave => {
            let left = {
                let mut v = app.voice.lock().unwrap();
                if v.get(&me.id).map(|s| s.conn == conn).unwrap_or(false) {
                    v.remove(&me.id);
                    true
                } else {
                    false
                }
            };
            if left {
                app.broadcast_voice();
            }
        }
        In::VoiceState { muted, deaf, video, screen } => {
            let changed = {
                let mut v = app.voice.lock().unwrap();
                match v.get_mut(&me.id) {
                    Some(s) if s.conn == conn => {
                        s.muted = muted;
                        s.deaf = deaf;
                        s.set_video(video, screen);
                        true
                    }
                    _ => false,
                }
            };
            if changed {
                app.broadcast_voice();
            }
        }
        // Server mute. Only staff (admin or owner) may do it, and only to
        // someone below their own role. The list lives in `App::smuted`;
        // every client silences the people on it.
        In::VoiceMute { user, muted } => {
            let refuse = || "You cannot mute that person.".to_string();
            if me.role.rank() < Role::Admin.rank() {
                return Err(refuse());
            }
            let target = app.user(user).ok_or_else(refuse)?;
            if target.role.rank() >= me.role.rank() {
                return Err(refuse());
            }
            let changed = {
                let mut s = app.smuted.lock().unwrap();
                if muted {
                    s.insert(user)
                } else {
                    s.remove(&user)
                }
            };
            if changed {
                app.broadcast_voice();
            }
        }
        // Disconnect from voice: the same rule as server mute. They can join
        // again; banning is how someone is kept out.
        In::VoiceKick { user } => {
            let refuse = || "You cannot disconnect that person.".to_string();
            if me.role.rank() < Role::Admin.rank() {
                return Err(refuse());
            }
            let target = app.user(user).ok_or_else(refuse)?;
            if target.role.rank() >= me.role.rank() {
                return Err(refuse());
            }
            let gone = app.voice.lock().unwrap().remove(&user);
            if let Some(v) = gone {
                app.send_conn(v.conn, &json!({ "t": "voice_kicked" }));
                app.broadcast_voice();
            }
        }
        In::Signal { to, data } => {
            let target = {
                let v = app.voice.lock().unwrap();
                match (v.get(&me.id), v.get(&to)) {
                    (Some(a), Some(b)) if a.conn == conn && a.channel == b.channel => Some(b.conn),
                    _ => None,
                }
            };
            if let Some(target) = target {
                app.send_conn(target, &json!({ "t": "signal", "from": me.id, "data": data }));
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconnect_preserves_only_the_original_call_and_share() {
        let In::VoiceJoin { channel, resume, muted, deaf } =
            serde_json::from_str(r#"{"t":"voice_join","channel":7}"#).unwrap()
        else { panic!() };
        assert!(!muted && !deaf && resume.is_none());
        let id = call_for_join(None, channel, resume).unwrap();
        let mut v = Voice {
            channel, conn: 42, call_id: id.clone(), muted, deaf, cam_id: None, screen_id: None,
        };
        assert_eq!(call_for_join(Some(&v), channel, Some(id.clone())).unwrap(), id);
        assert_eq!(call_for_join(None, channel, Some(id.clone())).unwrap(), id);
        assert!(call_for_join(Some(&v), 8, Some(id.clone())).is_err());
        let other = call_for_join(Some(&v), channel, None).unwrap();
        assert!(call_for_join(Some(&v), channel, Some(other)).is_err());
        v.set_video(true, true);
        let (cam, screen) = (v.cam_id.clone(), v.screen_id.clone());
        v.set_video(false, true);
        assert!(v.cam_id.is_none());
        v.set_video(true, true);
        assert_ne!(cam, v.cam_id);
        assert_eq!(screen, v.screen_id);
    }
}
