//! Camera and screen sharing.
//!
//! Video calls normally make the picture smaller or drop frames when the
//! network is slow. Spot does the opposite: the sender encodes each frame
//! once, at exactly the chosen size and frame rate, and it travels over a
//! connection that never loses data (one WebSocket at `/media` per person
//! in a call). A slow network then adds delay. This module passes the
//! frames on to viewers in the same voice channel, with a queue for each
//! viewer, so one slow viewer does not hold up the others.
//!
//! How far a viewer may fall behind is the sender's choice and comes with
//! each frame: 10 or 30 seconds, after which they jump forward to the newest
//! full picture while size, frame rate and sharpness never change. Or "no
//! delay": then pictures never wait, and when a viewer's connection cannot
//! keep up the sender is told, who makes the pictures less sharp.

use crate::{util, App};
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::State;
use axum::response::Response;
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::json;
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::Notify;
use tokio::time::timeout;

/// First byte of a binary message.
const FRAME: u8 = 1;
const ACK: u8 = 2;
/// Frame header: type, kind, flags, lane, sender (u32, filled in here),
/// number (u32), time of capture (f64, ms, this server's clock), length of
/// the JSON description that follows (u16), share number (u16).
const HEAD: usize = 24;
const KEY: u8 = 1;
const LIVE: u8 = 4;
const LONG: u8 = 8;

/// Kinds: 1 camera, 2 screen, 3 the screen's sound, 4 voice.
const CAMERA: u8 = 1;
const SCREEN: u8 = 2;
const SOUND: u8 = 3;
const VOICE: u8 = 4;

/// One 4K picture at the highest quality stays well below this.
const MAX_FRAME: usize = 16 * 1024 * 1024;
/// A queue this large jumps forward too (10 seconds at about 130 Mbps).
const MAX_QUEUE: usize = 160 * 1024 * 1024;
/// The same for 30 seconds, at about 85 Mbps.
const MAX_LONG_QUEUE: usize = 320 * 1024 * 1024;
/// Live: how long a picture may wait here, and from when on the sender is
/// told that it does.
const LIVE_WAIT: Duration = Duration::from_millis(600);
const LIVE_SLOW: Duration = Duration::from_millis(150);
/// Live: how long one full picture may be on its way.
const LIVE_FULL: Duration = Duration::from_secs(3);

/// The time all stamps here use. It starts from the system's clock but never
/// steps when that one is corrected: a step would look like a slow upload.
fn clock_ms() -> u64 {
    static START: std::sync::OnceLock<(Instant, u64)> = std::sync::OnceLock::new();
    let (at, ms) = START.get_or_init(|| (Instant::now(), util::now_ms()));
    ms + at.elapsed().as_millis() as u64
}
/// Live: how much longer than the way there and back a picture may be
/// under way before the next one has to wait here, where it can be skipped.
const LIVE_FLIGHT: Duration = Duration::from_millis(200);

/// How far behind, in ms, is allowed. 0: live.
fn limit(flags: u8) -> f64 {
    match flags & (LIVE | LONG) {
        0 => 10_000.0,
        LONG => 30_000.0,
        _ => 0.0,
    }
}
/// What may be on its way to a viewer: about one second of what their
/// connection carries, so that the rest waits here, where it can be skipped.
const MIN_FLIGHT: u64 = 512 * 1024;
const MAX_FLIGHT: u64 = 24 * 1024 * 1024;
/// Voice has a connection of its own, so that it never waits behind video,
/// and is live: what could not be sent in time is left out.
const VOICE_FLIGHT: u64 = 32 * 1024;
const VOICE_OLD_MS: f64 = 500.0;

#[derive(Deserialize)]
struct Watch {
    cam: HashSet<u64>,
    screen: HashSet<u64>,
}

impl Watch {
    fn includes(&self, from: u64, camera: bool) -> bool {
        if camera { self.cam.contains(&from) } else { self.screen.contains(&from) }
    }
}

#[derive(Deserialize)]
#[serde(tag = "t", rename_all = "snake_case")]
enum In {
    /// First message: the key from the main connection's `ready`.
    Open {
        key: String,
        /// This connection is for voice, for people whose PCs cannot reach
        /// each other directly.
        #[serde(default)]
        voice: bool,
        /// Older clients omit this and receive every stream. An empty
        /// selection on a new client's very first message means none.
        watch: Option<Watch>,
    },
    /// Asks for this server's time.
    Clock { c: f64 },
    /// Whether the call view is open. Closed, only sound is sent.
    View { on: bool, watch: Option<Watch> },
    /// A stalled decoder needs a new full picture on just this stream.
    Refresh { user: u64, kind: u8 },
    /// Who needs this person's voice through the host.
    To { users: HashSet<u64> },
}

struct Item {
    data: Arc<Vec<u8>>,
    at: f64,
    came: Instant,
    /// A full picture: playing can start here.
    key: bool,
    video: bool,
}

/// What waits for one viewer from one camera, or one screen with its sound.
#[derive(Default)]
struct Queue {
    items: VecDeque<Item>,
    bytes: usize,
    /// Nothing can be shown until a full picture comes.
    need_key: bool,
    /// When the last live frame came, if the last one was live.
    live: Option<Instant>,
    /// Bytes sent so far, to share the connection evenly between queues.
    used: u64,
}

impl Queue {
    fn reset_picture(&mut self) {
        self.items.retain(|i| !i.video);
        self.bytes = self.items.iter().map(|i| i.data.len()).sum();
        self.need_key = true;
    }
}

struct Out {
    control: VecDeque<Message>,
    queues: HashMap<(u64, bool), Queue>,
    view: bool,
    watch: Option<Watch>,
    sent: u64,
    acked: u64,
    /// (when, acked by then), for the last few seconds.
    marks: VecDeque<(Instant, u64)>,
    flight: u64,
    /// (when, `sent` after it) of what is on its way.
    flying: VecDeque<(Instant, u64)>,
    /// The shortest way there and back lately: in the 30 seconds before
    /// `since`, and after it.
    trip: (Duration, Duration),
    since: Instant,
    /// The last live full picture handed over (`sent` after it, when), until
    /// it has arrived; and when that was. One takes a while on a slow
    /// connection, and what waits behind it meanwhile is no standstill.
    full: Option<(u64, Instant)>,
    full_done: Option<Instant>,
    /// `used` of the queue that was last served.
    turn: u64,
    to: HashSet<u64>,
    closed: bool,
}

enum Push {
    Ok,
    /// This viewer can only start with a full picture.
    NeedKey,
    /// This viewer was too far behind and jumped forward.
    Skipped,
    /// Live, and this viewer's connection does not keep up.
    Slow,
    /// The same, and what waited was left out: goes on with a full picture.
    Dropped,
}

/// One person's media connection.
pub struct Peer {
    uid: u64,
    voice: bool,
    out: Mutex<Out>,
    wake: Notify,
}

impl Peer {
    fn new(uid: u64, voice: bool, watch: Option<Watch>) -> Self {
        Peer {
            uid,
            voice,
            out: Mutex::new(Out {
                control: VecDeque::new(),
                queues: HashMap::new(),
                view: true,
                watch,
                sent: 0,
                acked: 0,
                marks: VecDeque::new(),
                flight: if voice { VOICE_FLIGHT } else { MIN_FLIGHT },
                flying: VecDeque::new(),
                trip: (Duration::MAX, Duration::MAX),
                since: Instant::now(),
                full: None,
                full_done: None,
                turn: 0,
                to: HashSet::new(),
                closed: false,
            }),
            wake: Notify::new(),
        }
    }

    fn view(&self, on: bool, watch: Option<Watch>) {
        if self.voice {
            return;
        }
        let mut o = self.out.lock().unwrap();
        o.view = on;
        if let Some(w) = watch {
            // Screen picture and its audio share a queue. Discard both the
            // moment a viewer stops, even if they are far behind live.
            o.queues.retain(|&(from, camera), _| w.includes(from, camera));
            o.watch = Some(w);
        }
        if !on {
            for q in o.queues.values_mut() {
                q.reset_picture();
            }
        }
    }

    fn refresh(&self, user: u64, kind: u8) {
        if self.voice || !matches!(kind, CAMERA | SCREEN) {
            return;
        }
        let mut o = self.out.lock().unwrap();
        if !o.view {
            return;
        }
        // No new subscription. push() asks the sender for a rate-limited
        // key frame on the next delta. Leave shared sound and voice alone.
        if let Some(q) = o.queues.get_mut(&(user, kind == CAMERA)) {
            q.reset_picture();
        }
    }

    fn tell(&self, v: serde_json::Value) {
        self.control(Message::Text(v.to_string()));
    }

    fn control(&self, m: Message) {
        let mut o = self.out.lock().unwrap();
        // Someone who stopped reading: these small messages must not pile up.
        if o.closed || o.control.len() > 2000 {
            o.closed = true;
            o.control.clear();
        } else {
            o.control.push_back(m);
        }
        drop(o);
        self.wake.notify_one();
    }

    pub fn close(&self) {
        self.out.lock().unwrap().closed = true;
        self.wake.notify_one();
    }

    fn ack(&self, total: u64) {
        let mut o = self.out.lock().unwrap();
        let now = Instant::now();
        o.acked = total.clamp(o.acked, o.sent);
        let acked = o.acked;
        while let Some((t, _)) = o.flying.front().copied().filter(|f| f.1 <= acked) {
            o.flying.pop_front();
            o.trip.1 = o.trip.1.min(now - t);
        }
        if o.full.is_some_and(|f| f.0 <= acked) {
            o.full = None;
            o.full_done = Some(now);
        }
        if now.duration_since(o.since) > Duration::from_secs(30) {
            o.trip = (o.trip.1, Duration::MAX);
            o.since = now;
        }
        o.marks.push_back((now, acked));
        while o.marks.len() > 2 && now.duration_since(o.marks[0].0) > Duration::from_secs(1) {
            o.marks.pop_front();
        }
        let (t0, a0) = o.marks[0];
        let secs = now.duration_since(t0).as_secs_f64();
        if secs > 0.2 && !self.voice {
            let rate = ((acked - a0) as f64 / secs) as u64;
            // Only a busy connection shows how much it can carry; a quiet
            // one keeps what was found before.
            if rate > o.flight {
                o.flight = rate.min(MAX_FLIGHT);
            } else if o.sent - acked > o.flight / 2 {
                o.flight = (o.flight - (o.flight - rate) / 16).max(MIN_FLIGHT);
            }
        }
        drop(o);
        self.wake.notify_one();
    }

    /// The next message to send, or None when it has to wait.
    fn next(&self) -> Result<Option<Message>, ()> {
        let mut guard = self.out.lock().unwrap();
        let o = &mut *guard;
        if o.closed {
            return Err(());
        }
        if let Some(m) = o.control.pop_front() {
            return Ok(Some(m));
        }
        // Voice: room for what each person sends in about half a second.
        let flight = if self.voice { VOICE_FLIGHT.max(o.queues.len() as u64 * 16 * 1024) } else { o.flight };
        if o.sent - o.acked >= flight {
            return Ok(None);
        }
        // With a live picture among them nothing may pile up on the way.
        let trip = o.trip.0.min(o.trip.1).min(Duration::from_secs(2));
        let live = |q: &Queue| q.live.is_some_and(|t| t.elapsed() < Duration::from_millis(1500));
        if o.queues.values().any(live) && o.flying.front().is_some_and(|f| f.0.elapsed() > trip + LIVE_FLIGHT) {
            return Ok(None);
        }
        // The queue that had the least so far goes first.
        let Some(q) = o.queues.values_mut().filter(|q| !q.items.is_empty()).min_by_key(|q| q.used) else {
            return Ok(None);
        };
        let it = q.items.pop_front().unwrap();
        q.bytes -= it.data.len();
        o.turn = q.used;
        q.used += it.data.len() as u64;
        o.sent += it.data.len() as u64;
        let sent = o.sent;
        o.flying.push_back((Instant::now(), sent));
        if it.key && it.video && it.data[2] & LIVE != 0 {
            o.full = Some((sent, Instant::now()));
        }
        Ok(Some(Message::Binary(it.data.to_vec())))
    }

    /// Adds a frame for this viewer.
    fn push(&self, from: u64, kind: u8, key: bool, at: f64, data: &Arc<Vec<u8>>) -> Push {
        if kind == VOICE {
            let mut o = self.out.lock().unwrap();
            let q = o.queues.entry((from, false)).or_default();
            let old = clock_ms() as f64 - VOICE_OLD_MS;
            q.items.retain(|i| i.at > old);
            q.items.push_back(Item { data: data.clone(), at, came: Instant::now(), key: false, video: false });
            q.bytes = q.items.iter().map(|i| i.data.len()).sum();
            drop(o);
            self.wake.notify_one();
            return Push::Ok;
        }
        let video = kind != SOUND;
        let max = limit(data[2]);
        let mut skipped = 0.0;
        let mut guard = self.out.lock().unwrap();
        let o = &mut *guard;
        if o.watch.as_ref().is_some_and(|w| !w.includes(from, kind == CAMERA)) {
            return Push::Ok;
        }
        // A queue that was empty must not catch up on what it did not use.
        let turn = o.turn;
        let q = o.queues.entry((from, kind == CAMERA)).or_insert_with(|| Queue { need_key: true, ..Queue::default() });
        if q.items.is_empty() {
            q.used = q.used.max(turn);
        }
        if video {
            if !o.view {
                q.need_key = true;
                return Push::Ok;
            }
            if q.need_key && !key {
                return Push::NeedKey;
            }
            q.need_key = false;
        }
        q.live = (max == 0.0).then(Instant::now);
        q.bytes += data.len();
        q.items.push_back(Item { data: data.clone(), at, came: Instant::now(), key, video });
        if q.live.is_some() {
            let age = q.items[0].came.elapsed();
            let mut to = if age > LIVE_SLOW { Push::Slow } else { Push::Ok };
            let waited = match o.full {
                // Full pictures of others must not put this off for ever.
                _ if age > LIVE_FULL + LIVE_WAIT => age,
                Some((_, t)) if t.elapsed() < LIVE_FULL => Duration::ZERO,
                _ => o.full_done.map_or(age, |t| age.min(t.elapsed())),
            };
            if waited > LIVE_WAIT {
                // On from the newest full picture, or from the next one.
                let from = q.items.iter().rposition(|i| i.key && i.video);
                match from {
                    Some(i) if i > 0 => drop(q.items.drain(..i)),
                    Some(_) => {}
                    None => {
                        q.need_key = q.items.iter().any(|i| i.video) || q.need_key;
                        q.items.clear();
                        to = Push::Dropped;
                    }
                }
                // One full picture and what follows it, still not sent: start again later.
                if waited > LIVE_WAIT * 3 && q.items.front().is_some_and(|i| i.came.elapsed() > LIVE_WAIT * 3) {
                    q.items.clear();
                    q.need_key = true;
                    to = Push::Dropped;
                }
                q.bytes = q.items.iter().map(|i| i.data.len()).sum();
            }
            drop(guard);
            self.wake.notify_one();
            return to;
        }

        let behind = clock_ms() as f64 - q.items[0].at;
        let max_queue = if max > 10_000.0 { MAX_LONG_QUEUE } else { MAX_QUEUE };
        if behind > max || q.bytes > max_queue {
            if let Some(i) = q.items.iter().rposition(|i| i.key && i.video) {
                // Sound from before that moment goes too, so both stay together.
                if i > 0 && q.items[i].at - q.items[0].at > 1000.0 {
                    skipped = q.items[i].at - q.items[0].at;
                    q.items.drain(..i);
                }
            } else if q.items.iter().all(|i| !i.video) {
                skipped = behind;
                q.items.clear();
            }
            if q.bytes > max_queue && skipped == 0.0 {
                // One picture after another without a full one in between.
                q.items.clear();
                q.need_key = true;
            }
            q.bytes = q.items.iter().map(|i| i.data.len()).sum();
        }
        drop(guard);
        self.wake.notify_one();
        if skipped > 0.0 {
            self.tell(json!({ "t": "skipped", "user": from, "ms": skipped.round(), "max": max }));
            return Push::Skipped;
        }
        Push::Ok
    }
}

pub async fn handler(ws: WebSocketUpgrade, State(app): State<Arc<App>>) -> Response {
    ws.max_message_size(MAX_FRAME).max_frame_size(MAX_FRAME).on_upgrade(move |socket| run(socket, app))
}

async fn run(socket: WebSocket, app: Arc<App>) {
    let (mut sink, mut stream) = socket.split();
    let (key, voice, watch) = match timeout(Duration::from_secs(15), stream.next()).await {
        Ok(Some(Ok(Message::Text(t)))) => match serde_json::from_str::<In>(&t) {
            Ok(In::Open { key, voice, watch }) => (key, voice, watch),
            _ => return,
        },
        _ => return,
    };
    // The key belongs to one signed-in main connection, and ends with it.
    let found = app.conns.lock().unwrap().iter().find(|(_, c)| c.media == key).map(|(id, c)| (*id, c.user));
    let Some((conn, uid)) = found else {
        let _ = sink.close().await;
        return;
    };
    let me = Arc::new(Peer::new(uid, voice, watch));
    if let Some(old) = app.media.lock().unwrap().insert((conn, voice), me.clone()) {
        old.close();
    }
    me.tell(json!({ "t": "opened" }));

    let writer = me.clone();
    let mut out = tokio::spawn(async move {
        loop {
            match writer.next() {
                Err(()) => break,
                Ok(None) => writer.wake.notified().await,
                Ok(Some(m)) => {
                    if sink.send(m).await.is_err() {
                        break;
                    }
                }
            }
        }
        let _ = sink.close().await;
    });

    let mut got = 0u64;
    let mut asked: HashMap<(u8, u8), Instant> = HashMap::new();
    // Pages ask for the time every 2 seconds, so silence means they are gone.
    // `out` ends when this connection was replaced or its owner signed out.
    while !out.is_finished() && !me.out.lock().unwrap().closed {
        let Ok(Some(Ok(msg))) = timeout(Duration::from_secs(30), stream.next()).await else { break };
        match msg {
            Message::Text(t) => match serde_json::from_str::<In>(&t) {
                Ok(In::Clock { c }) => {
                    if !app.conns.lock().unwrap().contains_key(&conn) {
                        break;
                    }
                    me.tell(json!({ "t": "clock", "c": c, "s": clock_ms() }));
                }
                Ok(In::To { users }) => me.out.lock().unwrap().to = users,
                Ok(In::View { on, watch }) => me.view(on, watch),
                Ok(In::Refresh { user, kind }) => me.refresh(user, kind),
                _ => {}
            },
            Message::Binary(b) if b.first() == Some(&ACK) && b.len() == 9 => {
                let n = f64::from_le_bytes(b[1..9].try_into().unwrap());
                if n.is_finite() && n >= 0.0 {
                    me.ack(n as u64);
                }
            }
            Message::Binary(b) if b.first() == Some(&FRAME) && b.len() > HEAD => {
                got += b.len() as u64;
                let mut a = vec![ACK];
                a.extend_from_slice(&(got as f64).to_le_bytes());
                // When, so that the sender can tell a slow upload from a slow answer.
                a.extend_from_slice(&(clock_ms() as f64).to_le_bytes());
                me.control(Message::Binary(a));
                frame(&app, &me, conn, b, &mut asked);
            }
            Message::Close(_) => break,
            _ => {}
        }
    }
    me.close();
    if timeout(Duration::from_secs(2), &mut out).await.is_err() {
        // Stuck in sending to someone who does not read: let go of it all.
        out.abort();
    }
    let mut m = app.media.lock().unwrap();
    if m.get(&(conn, voice)).is_some_and(|p| Arc::ptr_eq(p, &me)) {
        m.remove(&(conn, voice));
    }
}

/// Passes one frame on to the others in the sender's voice channel.
fn frame(app: &App, me: &Peer, conn: u64, mut b: Vec<u8>, asked: &mut HashMap<(u8, u8), Instant>) {
    let (kind, key, lane) = (b[1], b[2] & KEY != 0, b[3]);
    let at = f64::from_le_bytes(b[12..20].try_into().unwrap());
    // A wrong time would make every viewer jump, or wait for ever.
    let now = clock_ms() as f64;
    if !(CAMERA..=VOICE).contains(&kind) || (kind == VOICE) != me.voice || !at.is_finite() || at > now + 5_000.0 || at < now - 120_000.0 {
        return;
    }
    b[4..8].copy_from_slice(&(me.uid as u32).to_le_bytes());
    let to: Vec<u64> = {
        let v = app.voice.lock().unwrap();
        let Some(mine) = v.get(&me.uid).filter(|s| s.conn == conn) else { return };
        let ch = mine.channel;
        let only = me.voice.then(|| me.out.lock().unwrap().to.clone());
        v.iter()
            .filter(|(u, s)| **u != me.uid && s.channel == ch && only.as_ref().is_none_or(|t| t.contains(u)))
            .map(|(_, s)| s.conn)
            .collect()
    };
    if (kind == SOUND || kind == VOICE) && app.smuted.lock().unwrap().contains(&me.uid) {
        return;
    }
    let peers: Vec<Arc<Peer>> = {
        let m = app.media.lock().unwrap();
        to.iter().filter_map(|c| m.get(&(*c, me.voice)).cloned()).collect()
    };
    let data = Arc::new(b);
    let (mut want, mut slow) = (false, false);
    for p in &peers {
        match p.push(me.uid, kind, key, at, &data) {
            Push::Ok => {}
            Push::NeedKey => want = true,
            Push::Dropped => (want, slow) = (true, true),
            Push::Slow => slow = true,
            Push::Skipped => me.tell(json!({ "t": "viewerslow", "user": p.uid, "max": limit(data[2]) })),
        }
    }
    // (255 is no lane: the time of the last such message.)
    if slow && asked.get(&(kind, 255)).is_none_or(|t| t.elapsed() > Duration::from_millis(200)) {
        asked.insert((kind, 255), Instant::now());
        me.tell(json!({ "t": "pressure", "kind": if kind == SOUND { SCREEN } else { kind } }));
    }
    // Someone new is watching. At most one extra full picture a second:
    // they are large, and everyone gets them.
    if want && asked.get(&(kind, lane)).is_none_or(|t| t.elapsed() > Duration::from_secs(1)) {
        asked.insert((kind, lane), Instant::now());
        me.tell(json!({ "t": "key", "kind": kind }));
    }
}

/// After a change of who is in voice: what waits from people who are no
/// longer in the same channel is dropped, and whoever signed out is closed.
pub fn tidy(app: &App) {
    let voice = app.voice.lock().unwrap().clone();
    let live: HashSet<u64> = app.conns.lock().unwrap().keys().copied().collect();
    let peers: Vec<(u64, Arc<Peer>)> = app.media.lock().unwrap().iter().map(|((c, _), p)| (*c, p.clone())).collect();
    for (conn, p) in peers {
        if !live.contains(&conn) {
            p.close();
            continue;
        }
        let mine = voice.get(&p.uid).filter(|s| s.conn == conn).map(|s| s.channel);
        p.out.lock().unwrap().queues.retain(|(from, _), _| mine.is_some() && voice.get(from).map(|s| s.channel) == mine);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn open(message: &str) -> Peer {
        let In::Open { voice, watch, .. } = serde_json::from_str(message).unwrap() else { panic!() };
        Peer::new(1, voice, watch)
    }

    fn send(p: &Peer, from: u64, kind: u8, key: bool) -> Push {
        p.push(from, kind, key, clock_ms() as f64, &Arc::new(vec![0; HEAD + 1]))
    }

    #[test]
    fn refresh_only_resets_a_watched_picture_and_keeps_sound() {
        let p = open(r#"{"t":"open","key":"test","watch":{"cam":[2],"screen":[2]}}"#);
        for kind in [CAMERA, SCREEN, SOUND] {
            send(&p, 2, kind, true);
        }
        p.refresh(3, SCREEN);
        p.refresh(2, SCREEN);
        assert!(matches!(send(&p, 2, SCREEN, false), Push::NeedKey));
        assert!(matches!(send(&p, 2, CAMERA, false), Push::Ok));
        assert!(matches!(send(&p, 3, SCREEN, true), Push::Ok));
        {
            let o = p.out.lock().unwrap();
            assert_eq!(o.queues.len(), 2);
            assert_eq!(o.queues[&(2, true)].items.len(), 2);
            let q = &o.queues[&(2, false)];
            assert_eq!(q.bytes, HEAD + 1);
            assert!(!q.items[0].video);
        }
        assert!(matches!(send(&p, 2, SCREEN, true), Push::Ok));
        assert!(matches!(send(&p, 2, SCREEN, false), Push::Ok));
    }

    #[test]
    fn video_is_opt_in_and_stopping_discards_queued_audio_and_pictures() {
        let p = open(r#"{"t":"open","key":"test","watch":{"cam":[],"screen":[]}}"#);
        for kind in [CAMERA, SCREEN, SOUND] {
            assert!(matches!(send(&p, 2, kind, true), Push::Ok));
        }
        assert!(p.out.lock().unwrap().queues.is_empty());
        let In::View { on, watch } =
            serde_json::from_str(r#"{"t":"view","on":true,"watch":{"cam":[3],"screen":[2]}}"#).unwrap()
        else { panic!() };
        p.view(on, watch);
        for uid in [2, 3] {
            for kind in [CAMERA, SCREEN, SOUND] {
                send(&p, uid, kind, true);
            }
        }
        {
            let o = p.out.lock().unwrap();
            assert_eq!(o.queues.len(), 2);
            assert_eq!(o.queues[&(2, false)].items.len(), 2);
            assert_eq!(o.queues[&(3, true)].items.len(), 1);
        }
        p.view(true, Some(Watch { cam: [3].into(), screen: HashSet::new() }));
        send(&p, 2, SOUND, true);
        assert_eq!(p.out.lock().unwrap().queues.len(), 1);
        p.view(true, Some(Watch { cam: [3].into(), screen: [2].into() }));
        assert!(matches!(send(&p, 2, SCREEN, false), Push::NeedKey));
        assert!(matches!(send(&p, 3, CAMERA, false), Push::Ok));
        p.view(false, None);
        send(&p, 2, SOUND, true);
        send(&p, 3, SOUND, true);
        let o = p.out.lock().unwrap();
        assert_eq!(o.queues.len(), 2);
        assert_eq!(o.queues[&(2, false)].items.len(), 1);
        assert!(o.queues[&(3, true)].items.is_empty());
    }

    #[test]
    fn legacy_viewers_and_relay_voice_are_independent_of_watch_controls() {
        let old = open(r#"{"t":"open","key":"test"}"#);
        send(&old, 2, SCREEN, true);
        send(&old, 2, SOUND, true);
        send(&old, 2, CAMERA, true);
        assert_eq!(old.out.lock().unwrap().queues.len(), 2);
        let voice = open(r#"{"t":"open","key":"test","voice":true}"#);
        voice.view(false, Some(Watch { cam: HashSet::new(), screen: HashSet::new() }));
        send(&voice, 2, VOICE, false);
        assert_eq!(voice.out.lock().unwrap().queues[&(2, false)].items.len(), 1);
    }
}
