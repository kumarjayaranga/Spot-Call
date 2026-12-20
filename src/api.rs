//! HTTP side: the built-in web interface, sign-in, and file uploads.
//! Everything else (messages, channels, voice signalling) goes over /ws.

use crate::store::{FileMeta, Role, User};
use crate::internet::INVITE_KEY;
use crate::{media, util, ws, App, VERSION};
use axum::body::{Body, Bytes};
use axum::extract::{ConnectInfo, DefaultBodyLimit, Multipart, Path as AxPath, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::Arc;
use tokio::io::AsyncWriteExt;

type S = State<Arc<App>>;

// The interface is compiled into the program, so the host needs one file.
const ASSETS: &[(&str, &str, &[u8])] = &[
    ("index.html", "text/html; charset=utf-8", include_bytes!("../web/index.html")),
    ("app.js", "text/javascript; charset=utf-8", include_bytes!("../web/app.js")),
    ("style.css", "text/css; charset=utf-8", include_bytes!("../web/style.css")),
    ("icon.png", "image/png", include_bytes!("../assets/icon.png")),
    ("wordmark.png", "image/png", include_bytes!("../assets/wordmark.png")),
    ("media-worker.js", "text/javascript; charset=utf-8", include_bytes!("../web/media-worker.js")),
    // Noise cancellation, run in the page (see THIRD_PARTY_NOTICES.md).
    ("mic-worklet.js", "text/javascript; charset=utf-8", include_bytes!("../web/mic-worklet.js")),
    ("gate-worklet.js", "text/javascript; charset=utf-8", include_bytes!("../web/gate-worklet.js")),
    ("rnnoise-worklet.js", "text/javascript; charset=utf-8", include_bytes!("../web/rnnoise-worklet.js")),
    ("rnnoise.wasm", "application/wasm", include_bytes!("../web/rnnoise.wasm")),
    ("rnnoise-simd.wasm", "application/wasm", include_bytes!("../web/rnnoise-simd.wasm")),
];

// 'wasm-unsafe-eval' lets the page run WebAssembly (RNNoise); it does not allow eval.
const PAGE_CSP: &str = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; \
img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; \
base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

pub fn router(app: Arc<App>) -> Router {
    let upload_limit = (app.cfg.max_upload_mb as usize + 1) * 1024 * 1024;
    Router::new()
        .route("/", get(|State(app): S| async move { asset(&app, "index.html") }))
        .route("/app.js", get(|State(app): S| async move { asset(&app, "app.js") }))
        .route("/style.css", get(|State(app): S| async move { asset(&app, "style.css") }))
        .route("/icon.png", get(|State(app): S| async move { asset(&app, "icon.png") }))
        .route("/wordmark.png", get(|State(app): S| async move { asset(&app, "wordmark.png") }))
        .route("/mic-worklet.js", get(|State(app): S| async move { asset(&app, "mic-worklet.js") }))
        .route("/gate-worklet.js", get(|State(app): S| async move { asset(&app, "gate-worklet.js") }))
        .route("/rnnoise-worklet.js", get(|State(app): S| async move { asset(&app, "rnnoise-worklet.js") }))
        .route("/rnnoise.wasm", get(|State(app): S| async move { asset(&app, "rnnoise.wasm") }))
        .route("/rnnoise-simd.wasm", get(|State(app): S| async move { asset(&app, "rnnoise-simd.wasm") }))
        .route("/api/info", get(info))
        .route("/api/register", post(register))
        .route("/api/login", post(login))
        .route("/api/logout", post(logout))
        .route("/api/password", post(password))
        .route("/api/invite-password", post(invite_password))
        .route("/api/invite-link", post(invite_link))
        .route("/api/upload", post(upload).layer(DefaultBodyLimit::max(upload_limit)))
        .route("/api/name", post(rename))
        .route("/api/avatar", post(set_avatar).layer(DefaultBodyLimit::max(AVATAR_MAX)))
        .route("/avatars/:file", get(avatar_file))
        .route("/files/:id/:name", get(file))
        .route("/media-worker.js", get(|State(app): S| async move { asset(&app, "media-worker.js") }))
        .route("/media", get(media::handler))
        .route("/ws", get(ws::handler))
        .with_state(app)
}

fn asset(app: &App, name: &'static str) -> Response {
    let (_, mime, body) = ASSETS.iter().find(|a| a.0 == name).expect("known asset");
    // `--web <folder>` lets a developer edit the interface without rebuilding.
    let bytes = match &app.cfg.web_dir {
        Some(dir) => match std::fs::read(dir.join(name)) {
            Ok(b) => Bytes::from(b),
            Err(_) => Bytes::from_static(body),
        },
        None => Bytes::from_static(body),
    };
    (
        [
            (header::CONTENT_TYPE, *mime),
            (header::CACHE_CONTROL, "no-cache"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (header::REFERRER_POLICY, "no-referrer"),
            (header::CONTENT_SECURITY_POLICY, PAGE_CSP),
        ],
        bytes,
    )
        .into_response()
}

fn err(code: StatusCode, msg: &str) -> Response {
    (code, Json(json!({ "error": msg }))).into_response()
}

fn bearer(h: &HeaderMap) -> Option<&str> {
    h.get(header::AUTHORIZATION)?.to_str().ok()?.strip_prefix("Bearer ")
}

fn auth(app: &App, h: &HeaderMap) -> Option<User> {
    app.user_from_token(bearer(h)?)
}

async fn info(State(app): S) -> Response {
    let https = if app.https_on { app.cfg.https_port } else { None };
    Json(json!({
        "app": "ma-servers",
        "version": VERSION,
        "name": *app.name.read().unwrap(),
        "setup": app.users.read().unwrap().is_empty(),
        "locked": app.invite_lock.read().unwrap().is_some(),
        "link": !app.invite_key.read().unwrap().is_empty(),
        "https_port": https,
        "max_upload_mb": app.cfg.max_upload_mb,
    }))
    .into_response()
}

// ---- accounts -------------------------------------------------------------

fn clean_name(s: &str) -> Result<String, &'static str> {
    let n = s.split_whitespace().collect::<Vec<_>>().join(" ");
    let len = n.chars().count();
    if !(2..=24).contains(&len) {
        return Err("Names must be 2 to 24 characters long.");
    }
    if n.chars().any(|c| c.is_control() || "@#:`<>\"\\/".contains(c)) {
        return Err("Names cannot contain @ # : ` < > \" \\ or /.");
    }
    // Only checked for new names: sign-in does not use this, so existing
    // accounts keep working.
    if n.chars().any(util::invisible) {
        return Err("Names cannot contain invisible or text-direction characters.");
    }
    Ok(n)
}

/// This PC itself. Members who join with the invite code arrive from other
/// 127.x addresses (see internet.rs), so `is_loopback()` would let them in.
fn from_host_pc(ip: IpAddr) -> bool {
    ip == IpAddr::V4(Ipv4Addr::LOCALHOST) || ip == IpAddr::V6(Ipv6Addr::LOCALHOST)
}

fn check_password(p: &str) -> Result<(), &'static str> {
    let len = p.chars().count();
    if len < 8 {
        return Err("Passwords must be at least 8 characters long.");
    }
    if len > 128 {
        return Err("Passwords can be at most 128 characters long.");
    }
    Ok(())
}

async fn hash(password: String, salt: String) -> Option<String> {
    tokio::task::spawn_blocking(move || util::hash_password(&password, &salt))
        .await
        .ok()?
        .ok()
}

fn new_session(app: &App, uid: u64) -> Option<String> {
    let token = util::rand_hex(32);
    tokio::task::block_in_place(|| app.store.session_put(&util::sha256_hex(&token), uid)).ok()?;
    Some(token)
}

#[derive(Deserialize)]
struct RegisterReq {
    name: String,
    password: String,
    /// The invite password, when the server has one.
    #[serde(default)]
    invite: String,
    /// The changeable part of the invite link they came with.
    #[serde(default)]
    link: String,
}

/// Whether someone with this link may make an account.
fn link_ok(app: &App, link: &str) -> bool {
    let key = app.invite_key.read().unwrap();
    key.is_empty() || util::ct_eq(link.as_bytes(), key.as_bytes())
}
const OLD_LINK: &str = "This invite link no longer works. Ask for the new invite link.";

async fn register(
    State(app): S,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Json(req): Json<RegisterReq>,
) -> Response {
    if !app.allow_attempt(addr.ip()) {
        return err(StatusCode::TOO_MANY_REQUESTS, "Too many attempts. Wait a minute and try again.");
    }
    // Checked first, so that without them nothing can be found out about the
    // names here. Not for the owner, whose account is made on the host PC.
    if !link_ok(&app, &req.link) && !app.users.read().unwrap().is_empty() {
        return err(StatusCode::FORBIDDEN, OLD_LINK);
    }
    let lock = app.invite_lock.read().unwrap().clone();
    if let Some((salt, expected)) = lock.clone() {
        if !app.users.read().unwrap().is_empty() {
            if req.invite.is_empty() {
                return err(StatusCode::FORBIDDEN, "This server asks new people for an invite password. Get it from the person who sent you the link.");
            }
            let got = if req.invite.len() > 512 { String::new() } else { hash(req.invite, salt).await.unwrap_or_default() };
            if !util::ct_eq(got.as_bytes(), expected.as_bytes()) {
                return err(StatusCode::FORBIDDEN, "The invite password is wrong.");
            }
        }
    }
    let name = match clean_name(&req.name) {
        Ok(n) => n,
        Err(e) => return err(StatusCode::BAD_REQUEST, e),
    };
    if let Err(e) = check_password(&req.password) {
        return err(StatusCode::BAD_REQUEST, e);
    }
    let salt = util::rand_hex(16);
    let Some(hash) = hash(req.password, salt.clone()).await else {
        return err(StatusCode::INTERNAL_SERVER_ERROR, "Could not create the account.");
    };

    let created: Result<User, (StatusCode, &'static str)> = tokio::task::block_in_place(|| {
        // One registration at a time, so two people cannot take the same
        // name and only the very first account becomes the owner.
        let _guard = app.reg_lock.lock().unwrap();
        let lower = name.to_lowercase();
        let (taken, first, full) = {
            let u = app.users.read().unwrap();
            (
                u.values().any(|x| x.name.to_lowercase() == lower),
                u.is_empty(),
                // Banned accounts do not count, so a flood of sign-ups that
                // gets banned cannot keep the server closed.
                u.values().filter(|x| !x.banned).count() >= 10_000,
            )
        };
        // The first account becomes the owner, so it can only be made on
        // the host PC, not by whoever finds the address first.
        if first && !from_host_pc(addr.ip()) {
            return Err((StatusCode::FORBIDDEN, "The owner account has to be created on the host PC first."));
        }
        // Set or changed during the hashing above.
        if !first && !link_ok(&app, &req.link) {
            return Err((StatusCode::FORBIDDEN, OLD_LINK));
        }
        if !first && *app.invite_lock.read().unwrap() != lock {
            return Err((StatusCode::FORBIDDEN, "The invite password has just changed. Try again."));
        }
        if taken {
            return Err((StatusCode::CONFLICT, "That name is already taken."));
        }
        if full {
            return Err((StatusCode::CONFLICT, "This server is full."));
        }
        let role = if first { Role::Owner } else { Role::Member };
        let u = app
            .store
            .create_user(&name, &salt, &hash, role, util::now_ms())
            .map_err(|_| (StatusCode::CONFLICT, "Could not save the account."))?;
        app.users.write().unwrap().insert(u.id, u.clone());
        Ok(u)
    });
    let user = match created {
        Ok(u) => u,
        Err((code, e)) => return err(code, e),
    };
    app.send_all(&json!({ "t": "user", "user": App::public_user(&user) }));
    match new_session(&app, user.id) {
        Some(token) => Json(json!({ "token": token })).into_response(),
        None => err(StatusCode::INTERNAL_SERVER_ERROR, "Account created, but sign-in failed. Try signing in."),
    }
}

// ---- profile --------------------------------------------------------------

/// Profile pictures arrive already cut to a small square by the page.
const AVATAR_MAX: usize = 512 * 1024;

#[derive(Deserialize)]
struct RenameReq {
    name: String,
}

/// Changes your own name. It is also the name you sign in with.
async fn rename(
    State(app): S,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(req): Json<RenameReq>,
) -> Response {
    let Some(user) = auth(&app, &headers) else {
        return err(StatusCode::UNAUTHORIZED, "Sign in again.");
    };
    if !app.allow_attempt(addr.ip()) {
        return err(StatusCode::TOO_MANY_REQUESTS, "Too many attempts. Wait a minute and try again.");
    }
    let name = match clean_name(&req.name) {
        Ok(n) => n,
        Err(e) => return err(StatusCode::BAD_REQUEST, e),
    };
    let saved: Result<User, (StatusCode, &'static str)> = tokio::task::block_in_place(|| {
        // Same lock as new accounts, so a name cannot be taken twice.
        let _guard = app.reg_lock.lock().unwrap();
        let lower = name.to_lowercase();
        let mut users = app.users.write().unwrap();
        if users.values().any(|u| u.id != user.id && u.name.to_lowercase() == lower) {
            return Err((StatusCode::CONFLICT, "That name is already taken."));
        }
        let Some(cur) = users.get_mut(&user.id) else {
            return Err((StatusCode::UNAUTHORIZED, "Sign in again."));
        };
        let mut next = cur.clone();
        next.name = name.clone();
        app.store
            .put_user(&next)
            .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Could not save the name."))?;
        *cur = next.clone();
        Ok(next)
    });
    match saved {
        Ok(u) => {
            app.send_all(&json!({ "t": "user", "user": App::public_user(&u) }));
            Json(App::public_user(&u)).into_response()
        }
        Err((code, e)) => err(code, e),
    }
}

/// The image type, from the file's first bytes (not from what the sender says).
fn avatar_ext(b: &[u8]) -> Option<&'static str> {
    if b.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("png")
    } else if b.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("jpg")
    } else if b.len() > 12 && &b[0..4] == b"RIFF" && &b[8..12] == b"WEBP" {
        Some("webp")
    } else {
        None
    }
}

/// Sets your profile picture (PNG, JPEG or WebP); an empty body removes it.
async fn set_avatar(State(app): S, ConnectInfo(addr): ConnectInfo<SocketAddr>, headers: HeaderMap, body: Bytes) -> Response {
    let Some(user) = auth(&app, &headers) else {
        return err(StatusCode::UNAUTHORIZED, "Sign in again.");
    };
    // Every change goes out to everyone online, so it is limited.
    if !app.allow_attempt(addr.ip()) {
        return err(StatusCode::TOO_MANY_REQUESTS, "Too many changes. Wait a minute and try again.");
    }
    let dir = app.cfg.data_dir.join("avatars");
    let new = if body.is_empty() {
        None
    } else {
        let Some(ext) = avatar_ext(&body) else {
            return err(StatusCode::BAD_REQUEST, "Use a PNG, JPEG or WebP picture.");
        };
        let file = format!("{}.{ext}", util::rand_hex(16));
        if tokio::fs::write(dir.join(&file), &body).await.is_err() {
            return err(StatusCode::INTERNAL_SERVER_ERROR, "Could not save the picture.");
        }
        Some(file)
    };
    let saved: Result<(User, Option<String>), ()> = tokio::task::block_in_place(|| {
        let mut users = app.users.write().unwrap();
        let cur = users.get_mut(&user.id).ok_or(())?;
        let mut next = cur.clone();
        let old = std::mem::replace(&mut next.avatar, new.clone());
        app.store.put_user(&next).map_err(|_| ())?;
        *cur = next.clone();
        Ok((next, old))
    });
    match saved {
        Ok((u, old)) => {
            if let Some(old) = old.filter(|o| avatar_name_ok(o)) {
                let _ = tokio::fs::remove_file(dir.join(old)).await;
            }
            app.send_all(&json!({ "t": "user", "user": App::public_user(&u) }));
            Json(App::public_user(&u)).into_response()
        }
        Err(()) => {
            if let Some(f) = new {
                let _ = tokio::fs::remove_file(dir.join(f)).await;
            }
            err(StatusCode::INTERNAL_SERVER_ERROR, "Could not save the picture.")
        }
    }
}

/// Only names this server made: 32 hex digits and a known extension.
fn avatar_name_ok(file: &str) -> bool {
    match file.split_once('.') {
        Some((id, ext)) => id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit()) && matches!(ext, "png" | "jpg" | "webp"),
        None => false,
    }
}

async fn avatar_file(State(app): S, AxPath(file): AxPath<String>) -> Response {
    if !avatar_name_ok(&file) {
        return StatusCode::NOT_FOUND.into_response();
    }
    let Ok(bytes) = tokio::fs::read(app.cfg.data_dir.join("avatars").join(&file)).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mime = match file.rsplit('.').next() {
        Some("png") => "image/png",
        Some("jpg") => "image/jpeg",
        _ => "image/webp",
    };
    (
        [
            (header::CONTENT_TYPE, mime),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            // A new picture gets a new name, so this one never changes.
            (header::CACHE_CONTROL, "public, max-age=31536000, immutable"),
            (header::CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox"),
        ],
        bytes,
    )
        .into_response()
}

#[derive(Deserialize)]
struct LoginReq {
    name: String,
    password: String,
}

async fn login(
    State(app): S,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Json(req): Json<LoginReq>,
) -> Response {
    if !app.allow_attempt(addr.ip()) {
        return err(StatusCode::TOO_MANY_REQUESTS, "Too many attempts. Wait a minute and try again.");
    }
    if req.password.len() > 512 {
        return err(StatusCode::UNAUTHORIZED, "Wrong name or password.");
    }
    let lower = req.name.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase();
    let found = app
        .users
        .read()
        .unwrap()
        .values()
        .find(|u| u.name.to_lowercase() == lower)
        .cloned();
    // Hash even when the name is unknown, so timing does not reveal which
    // names exist.
    let (salt, expected) = match &found {
        Some(u) => (u.salt.clone(), u.hash.clone()),
        None => ("00000000000000000000000000000000".to_string(), String::new()),
    };
    let got = hash(req.password, salt).await.unwrap_or_default();
    let ok = found.is_some() && util::ct_eq(got.as_bytes(), expected.as_bytes());
    let Some(user) = found.filter(|_| ok) else {
        return err(StatusCode::UNAUTHORIZED, "Wrong name or password.");
    };
    if user.banned {
        return err(StatusCode::FORBIDDEN, "This account has been banned from the server.");
    }
    let Some(token) = new_session(&app, user.id) else {
        return err(StatusCode::INTERNAL_SERVER_ERROR, "Sign-in failed.");
    };
    // A password change or ban during the hashing above signs out every
    // other device; this new session must not outlive it. Checked after
    // saving it, so a change that lands later deletes it instead.
    if !app.user(user.id).is_some_and(|u| u.hash == user.hash && !u.banned) {
        let _ = tokio::task::block_in_place(|| app.store.session_del(&util::sha256_hex(&token)));
        return err(StatusCode::UNAUTHORIZED, "Wrong name or password.");
    }
    Json(json!({ "token": token })).into_response()
}

#[derive(Deserialize)]
struct InvitePasswordReq {
    /// Empty: no password any more.
    password: String,
}

/// The owner sets, changes or removes the password new people need.
async fn invite_password(State(app): S, headers: HeaderMap, Json(req): Json<InvitePasswordReq>) -> Response {
    let Some(user) = auth(&app, &headers) else {
        return err(StatusCode::UNAUTHORIZED, "Sign in again.");
    };
    if user.role != Role::Owner {
        return err(StatusCode::FORBIDDEN, "Only the owner can change the invite password.");
    }
    let lock = if req.password.is_empty() {
        None
    } else {
        if let Err(e) = check_password(&req.password) {
            return err(StatusCode::BAD_REQUEST, e);
        }
        let salt = util::rand_hex(16);
        let Some(hash) = hash(req.password, salt.clone()).await else {
            return err(StatusCode::INTERNAL_SERVER_ERROR, "Could not save the password.");
        };
        Some((salt, hash))
    };
    let text = lock.as_ref().map(|(s, h)| format!("{s}:{h}")).unwrap_or_default();
    let saved: crate::store::Res<()> = tokio::task::block_in_place(|| {
        let _guard = app.reg_lock.lock().unwrap();
        app.store.meta_set("invite_lock", &text)?;
        *app.invite_lock.write().unwrap() = lock;
        Ok(())
    });
    if saved.is_err() {
        return err(StatusCode::INTERNAL_SERVER_ERROR, "Could not save the password.");
    }
    app.send_all(&app.server_json());
    Json(json!({ "ok": true })).into_response()
}

/// The owner asks for a new invite link: from now on nobody can make an
/// account with an earlier one. Members are not affected.
async fn invite_link(State(app): S, headers: HeaderMap) -> Response {
    let Some(user) = auth(&app, &headers) else {
        return err(StatusCode::UNAUTHORIZED, "Sign in again.");
    };
    if user.role != Role::Owner {
        return err(StatusCode::FORBIDDEN, "Only the owner can change the invite link.");
    }
    let key = util::rand_hex(INVITE_KEY / 2);
    let saved: crate::store::Res<()> = tokio::task::block_in_place(|| {
        let _guard = app.reg_lock.lock().unwrap();
        app.store.meta_set("invite_key", &key)?;
        *app.invite_key.write().unwrap() = key;
        Ok(())
    });
    if saved.is_err() {
        return err(StatusCode::INTERNAL_SERVER_ERROR, "Could not save the new link.");
    }
    let now = app.server_json();
    app.send_all(&now);
    Json(now).into_response()
}

async fn logout(State(app): S, headers: HeaderMap) -> Response {
    if let Some(token) = bearer(&headers) {
        let key = util::sha256_hex(token);
        let _ = tokio::task::block_in_place(|| app.store.session_del(&key));
    }
    Json(json!({ "ok": true })).into_response()
}

#[derive(Deserialize)]
struct PasswordReq {
    old: String,
    new: String,
}

async fn password(
    State(app): S,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(req): Json<PasswordReq>,
) -> Response {
    let Some(user) = auth(&app, &headers) else {
        return err(StatusCode::UNAUTHORIZED, "Sign in again.");
    };
    if !app.allow_attempt(addr.ip()) {
        return err(StatusCode::TOO_MANY_REQUESTS, "Too many attempts. Wait a minute and try again.");
    }
    if let Err(e) = check_password(&req.new) {
        return err(StatusCode::BAD_REQUEST, e);
    }
    let got = hash(req.old, user.salt.clone()).await.unwrap_or_default();
    if !util::ct_eq(got.as_bytes(), user.hash.as_bytes()) {
        return err(StatusCode::FORBIDDEN, "Your current password is not correct.");
    }
    let salt = util::rand_hex(16);
    let Some(new_hash) = hash(req.new, salt.clone()).await else {
        return err(StatusCode::INTERNAL_SERVER_ERROR, "Could not change the password.");
    };
    let keep = bearer(&headers).map(util::sha256_hex);
    let failed = "Could not change the password.";
    let saved: Result<(), (StatusCode, &str)> = tokio::task::block_in_place(|| {
        {
            // `user` is from before the hashing above. Change only the
            // password of the current record, so a ban or role change made
            // meanwhile is kept.
            let mut users = app.users.write().unwrap();
            let Some(cur) = users.get_mut(&user.id) else {
                return Err((StatusCode::UNAUTHORIZED, "Sign in again."));
            };
            if cur.banned {
                return Err((StatusCode::FORBIDDEN, "This account has been banned from the server."));
            }
            if cur.salt != user.salt || cur.hash != user.hash {
                return Err((StatusCode::CONFLICT, "Your password was just changed elsewhere. Sign in again."));
            }
            let mut next = cur.clone();
            next.salt = salt;
            next.hash = new_hash;
            app.store
                .put_user(&next)
                .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, failed))?;
            *cur = next;
        }
        // Sign out every other device.
        let signed_out = app
            .store
            .sessions_del_user(user.id, keep.as_deref())
            .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, failed));
        // Deleting the sessions does not close sockets that are already
        // open. Done after it (a socket checks its session once added) and
        // even if it failed, since the password has changed.
        app.drop_sessions(user.id, keep.as_deref());
        signed_out
    });
    if let Err((code, msg)) = saved {
        return err(code, msg);
    }
    Json(json!({ "ok": true })).into_response()
}

// ---- files ----------------------------------------------------------------

/// The name kept for an upload. Invisible and text-direction characters
/// are dropped: they can make a program file read as a harmless document.
fn clean_filename(s: &str) -> String {
    let base = s.rsplit(['/', '\\']).next().unwrap_or("file");
    let n: String = base
        .chars()
        .filter(|c| !c.is_control() && !util::invisible(*c) && !"<>:\"|?*".contains(*c))
        .take(120)
        .collect();
    let n = n.trim().trim_matches('.').to_string();
    if n.is_empty() {
        "file".to_string()
    } else {
        n
    }
}

/// The type is decided by the server from the file extension. What the
/// uploader's browser claims is never trusted.
fn mime_for(name: &str) -> &'static str {
    let ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "wav" => "audio/wav",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "pdf" => "application/pdf",
        "txt" => "text/plain; charset=utf-8",
        "zip" => "application/zip",
        _ => "application/octet-stream",
    }
}

async fn upload(State(app): S, headers: HeaderMap, mut mp: Multipart) -> Response {
    let Some(user) = auth(&app, &headers) else {
        return err(StatusCode::UNAUTHORIZED, "Sign in again.");
    };
    let max = app.cfg.max_upload_mb * 1024 * 1024;
    let too_big = format!("Files can be at most {} MB.", app.cfg.max_upload_mb);
    // Files not yet sent in a message are limited per person.
    let pending_full = "Send or remove your other uploads first.";
    let room = app.upload_room(user.id);
    if room == 0 {
        return err(StatusCode::TOO_MANY_REQUESTS, pending_full);
    }

    while let Ok(Some(mut field)) = mp.next_field().await {
        if field.name() != Some("file") {
            continue;
        }
        let name = clean_filename(field.file_name().unwrap_or("file"));
        // Stored under a random name; the original name never touches disk.
        let id = util::rand_hex(16);
        let path = app.cfg.data_dir.join("uploads").join(&id);
        // Declared before `out`, so it runs after the file is closed.
        let mut partial = Partial(Some(path.clone()));
        let Ok(mut out) = tokio::fs::File::create(&path).await else {
            return err(StatusCode::INTERNAL_SERVER_ERROR, "Could not save the file.");
        };
        let mut size = 0u64;
        let failure = loop {
            match field.chunk().await {
                Ok(Some(chunk)) => {
                    size += chunk.len() as u64;
                    if size > max {
                        break Some((StatusCode::PAYLOAD_TOO_LARGE, too_big.as_str()));
                    }
                    if size > room {
                        break Some((StatusCode::TOO_MANY_REQUESTS, pending_full));
                    }
                    if out.write_all(&chunk).await.is_err() {
                        break Some((StatusCode::INTERNAL_SERVER_ERROR, "Could not save the file."));
                    }
                }
                Ok(None) => break None,
                Err(_) => break Some((StatusCode::PAYLOAD_TOO_LARGE, too_big.as_str())),
            }
        };
        let _ = out.flush().await;
        drop(out);
        if let Some((code, msg)) = failure {
            let _ = tokio::fs::remove_file(&path).await;
            return err(code, msg);
        }
        if size == 0 {
            let _ = tokio::fs::remove_file(&path).await;
            return err(StatusCode::BAD_REQUEST, "That file is empty.");
        }
        // Checked again now that the size is known: the same person may
        // have other uploads running at the same time.
        if !app.upload_add(user.id, &id, size) {
            let _ = tokio::fs::remove_file(&path).await;
            return err(StatusCode::TOO_MANY_REQUESTS, pending_full);
        }
        let meta = FileMeta {
            id,
            mime: mime_for(&name).to_string(),
            name,
            size,
            by: user.id,
        };
        if tokio::task::block_in_place(|| app.store.file_put(&meta)).is_err() {
            app.uploads_done(std::slice::from_ref(&meta.id));
            let _ = tokio::fs::remove_file(&path).await;
            return err(StatusCode::INTERNAL_SERVER_ERROR, "Could not save the file.");
        }
        partial.0 = None;
        return Json(meta).into_response();
    }
    err(StatusCode::BAD_REQUEST, "No file was sent.")
}

/// Removes a half-received upload when the request stops early. If the
/// client goes away, the handler is dropped mid-way: without this the file
/// would stay on disk without counting against the upload limit.
struct Partial(Option<std::path::PathBuf>);

impl Drop for Partial {
    fn drop(&mut self) {
        if let Some(p) = self.0.take() {
            let _ = std::fs::remove_file(p);
        }
    }
}

/// Uploaded files are public to anyone who has the link (the id is a
/// 128-bit random value), so images can be shown with a plain <img>.
async fn file(State(app): S, AxPath((id, _name)): AxPath<(String, String)>, headers: HeaderMap) -> Response {
    if id.len() != 32 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return StatusCode::NOT_FOUND.into_response();
    }
    let meta = match tokio::task::block_in_place(|| app.store.file_get(&id)) {
        Ok(Some(m)) => m,
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    let Ok(mut f) = tokio::fs::File::open(app.cfg.data_dir.join("uploads").join(&id)).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    // Only plain image formats are shown in the page. Everything else is
    // downloaded, so an uploaded HTML or SVG file can never run as a page.
    // Common video formats play in the page too; nosniff and the sandbox
    // policy below keep them from ever being read as a page.
    let inline = matches!(
        meta.mime.as_str(),
        "image/png" | "image/jpeg" | "image/gif" | "image/webp" | "video/mp4" | "video/webm" | "video/ogg" | "audio/mpeg" | "audio/ogg" | "audio/wav" | "audio/webm"
    );
    // One byte range ("bytes=a-b", "bytes=a-" or "bytes=-n"), so video players can seek.
    let range = headers.get(header::RANGE).and_then(|v| v.to_str().ok()).and_then(|v| byte_range(v, meta.size));
    if headers.contains_key(header::RANGE) && range.is_none() && meta.size > 0 {
        return Response::builder()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{}", meta.size))
            .body(Body::empty())
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    }
    let disposition = format!(
        "{}; filename*=UTF-8''{}",
        if inline { "inline" } else { "attachment" },
        util::pct(&meta.name)
    );
    let (status, len) = match range {
        Some((a, b)) => {
            use tokio::io::AsyncSeekExt;
            if f.seek(std::io::SeekFrom::Start(a)).await.is_err() {
                return StatusCode::INTERNAL_SERVER_ERROR.into_response();
            }
            (StatusCode::PARTIAL_CONTENT, b - a + 1)
        }
        None => (StatusCode::OK, meta.size),
    };
    use tokio::io::AsyncReadExt;
    let mut res = Response::builder()
        .status(status)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_TYPE, meta.mime)
        .header(header::CONTENT_LENGTH, len)
        .header(header::CONTENT_DISPOSITION, disposition)
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(header::CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox")
        .header(header::CACHE_CONTROL, "private, max-age=31536000, immutable")
        ;
    if let Some((a, b)) = range {
        res = res.header(header::CONTENT_RANGE, format!("bytes {a}-{b}/{}", meta.size));
    }
    res.body(Body::from_stream(tokio_util::io::ReaderStream::new(f.take(len))))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

/// Parses a single HTTP byte range against a file of `size` bytes.
fn byte_range(v: &str, size: u64) -> Option<(u64, u64)> {
    let spec = v.trim().strip_prefix("bytes=")?;
    if spec.contains(',') || size == 0 {
        return None;
    }
    let (a, b) = spec.split_once('-')?;
    let (a, b) = match (a.trim(), b.trim()) {
        ("", n) => {
            let n: u64 = n.parse().ok()?;
            if n == 0 {
                return None;
            }
            (size.saturating_sub(n), size - 1)
        }
        (a, "") => (a.parse().ok()?, size - 1),
        (a, b) => (a.parse().ok()?, b.parse::<u64>().ok()?.min(size - 1)),
    };
    (a <= b && a < size).then_some((a, b))
}
