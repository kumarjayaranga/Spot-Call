//! HTTP side: the built-in web interface, sign-in, and file uploads.
//! Everything else (messages, channels, voice signalling) goes over /ws.

use crate::store::{FileMeta, Role, User};
use crate::{util, ws, App, VERSION};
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
];

const PAGE_CSP: &str = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; \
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
        .route("/api/info", get(info))
        .route("/api/register", post(register))
        .route("/api/login", post(login))
        .route("/api/logout", post(logout))
        .route("/api/password", post(password))
        .route("/api/upload", post(upload).layer(DefaultBodyLimit::max(upload_limit)))
        .route("/files/:id/:name", get(file))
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
}

async fn register(
    State(app): S,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Json(req): Json<RegisterReq>,
) -> Response {
    if !app.allow_attempt(addr.ip()) {
        return err(StatusCode::TOO_MANY_REQUESTS, "Too many attempts. Wait a minute and try again.");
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
