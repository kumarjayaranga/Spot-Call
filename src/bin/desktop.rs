//! Spot desktop program.
//!
//! One .exe with its own window and a tray icon. It can:
//!   - install itself (copy to the user's Programs folder + shortcuts),
//!   - host a server on this PC (the same server as `spot-server`),
//!   - join someone else's server.
//!
//! The interface is drawn by the system web view (WebView2 on Windows).
//! While hosting, closing the window destroys the web view and leaves only
//! the small server running in the tray.
//!
//! Options:  --data <folder>   where server data and settings live
//!           --host            start hosting straight away
//!           --join <address>  open that server straight away
//!           spot://join/<code>  an invite link (Windows starts Spot with
//!                             it after a click on a spot:// link)
//!           --install         install without showing the window
//!           --migrate-from <folder>  (used by Install) copy that data
//!                             folder into a new install's data folder
//!           --wait-port <port>  (used by Install) wait until the copy
//!                             listening on that wake port has quit
//!           --apply-update    (used by the updater) this file is a
//!                             downloaded update: put it in place of the
//!                             installed program, then start that
//!           --no-start        (with --apply-update) do not start it
//!           --after-update    (set by --apply-update) do not try to
//!                             install an update again while starting

#![cfg_attr(windows, windows_subsystem = "windows")]

mod updater;

use ma_core::internet::{self, Dialer};
use ma_core::{App, Config};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tao::dpi::LogicalSize;
use tao::event::{Event, StartCause, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy, EventLoopWindowTarget};
use tao::window::{Icon, ResizeDirection, Window, WindowBuilder};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tray_icon::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tray_icon::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use wry::http::{header::CONTENT_TYPE, Request, Response};
use wry::{NewWindowResponse, PageLoadEvent, PermissionKind, PermissionResponse, WebContext, WebView, WebViewBuilder};

/// The program's name: install folder, window, tray and shortcuts.
const APP_NAME: &str = "Spot";
const TITLE: &str = "Spot";
const EXE_NAME: &str = "Spot.exe";
/// Earlier names of the program file and of its install folder. An old
/// install's data is carried over and its program file and shortcuts removed.
const OLD_EXE_NAMES: [&str; 2] = ["Mawa Ahenawada.exe", "MA Servers.exe"];
const LEGACY_DIR: &str = "MA Servers";
const LAUNCHER: &str = include_str!("../../web/launcher.html");
const WORDMARK: &[u8] = include_bytes!("../../assets/wordmark.png");
/// Title bar with close, minimise and zoom buttons, drawn inside the page.
const CHROME: &str = include_str!("chrome.js");
const ICON32: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/icon32.rgba"));
const ICON64: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/icon64.rgba"));

/// The launcher is served from memory through a private scheme. WebView2
/// shows such pages under http://<scheme>.localhost/.
const HOME_FIRST: &str = "ma://localhost/";
#[cfg(windows)]
const HOME: &str = "http://ma.localhost/";
#[cfg(not(windows))]
const HOME: &str = "ma://localhost/";

fn is_launcher(url: &str) -> bool {
    url.starts_with("http://ma.localhost/") || url.starts_with("ma://localhost")
}

enum Ev {
    Ipc { uri: String, body: String },
    Menu(String),
    Show,
    Hosted(Result<Arc<App>, String>),
    /// Internet joining finished connecting (or gave up waiting).
    Online(bool),
    Joined(Result<Joined, String>),
    Installed(Result<PathBuf, String>),
    /// A page finished loading in the window.
    Loaded,
    /// A joined server was given a new local port: save it.
    PortsChanged,
    /// A file download started, finished or failed (see `Download`).
    Download { id: u64, name: String, state: &'static str, page: String },
    /// A joined server's page wants to save a file that can run programs:
    /// ask the person first (see `Shell::ask_download`).
    AskDownload { url: String, name: String, page: String },
    /// The updater's state changed.
    Update,
    /// An invite link was opened while Spot was already running.
    JoinLink(String),
}

struct Joined {
    addr: String,
    name: String,
    url: String,
}

#[derive(Serialize, Deserialize, Clone)]
struct Recent {
    addr: String,
    name: String,
}

#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct Settings {
    recent: Vec<Recent>,
    autohost: bool,
    port: u16,
    /// Hosting for the local network only, with no invite code.
    lan_only: bool,
    /// The local port each joined server (invite code or address) is shown
    /// on. Sign-ins are stored per port, so a port is never given to a
    /// different server, and entries are never removed.
    ports: HashMap<String, u16>,
    /// Download updates without asking, and install them when Spot next
    /// starts or is quit.
    auto_update: bool,
    /// The joined server that was open last (invite code or address). Spot
    /// opens it again when it starts, so friends do not paste the code
    /// every time. Cleared by going back to the start screen.
    reopen: Option<String>,
}

impl Settings {
    fn load(path: &Path) -> Self {
        let mut s: Settings = std::fs::read(path)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        s.rename_old_codes();
        s
    }
    /// Invite codes saved before the rename start with "ma-". The same
    /// server keeps its port (and with it the sign-in stored there), and
    /// shows once in Recent.
    fn rename_old_codes(&mut self) {
        let renamed = |a: &str| match a.strip_prefix("ma-") {
            Some(hex) if hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit()) => Some(format!("spot-{hex}")),
            _ => None,
        };
        let old: Vec<(String, u16)> = self.ports.iter().filter(|(k, _)| k.starts_with("ma-")).map(|(k, v)| (k.clone(), *v)).collect();
        for (k, port) in old {
            if let Some(new) = renamed(&k) {
                self.ports.remove(&k);
                self.ports.insert(new, port);
            }
        }
        let mut seen = std::collections::HashSet::new();
        for r in &mut self.recent {
            if let Some(new) = renamed(&r.addr) {
                r.addr = new;
            }
        }
        self.recent.retain(|r| seen.insert(r.addr.clone()));
    }
    fn save(&self, path: &Path) {
        if let Ok(b) = serde_json::to_vec_pretty(self) {
            let _ = std::fs::write(path, b);
        }
    }
    fn port(&self) -> u16 {
        if self.port == 0 {
            7777
        } else {
            self.port
        }
    }
}

/// What the web view callbacks need to know. They run outside `Shell`.
#[derive(Default)]
struct Shared {
    /// Address of the page currently shown: set only once a page has
    /// finished loading, and empty while a navigation is under way. A page
    /// can start (and cancel) a navigation to any allowed address, so the
    /// target of a navigation must never count as the page shown.
    current: String,
    /// Places the window may navigate to. Anything else opens in the
    /// user's normal browser instead.
    allowed: Vec<String>,
    /// The server hosted by this program. Only it gets the microphone
    /// without a prompt; other servers make the web view ask first.
    trusted: Option<String>,
    /// A navigation that has started and not yet shown anything: its
    /// address, and the page that was (and still is) shown. A click on a
    /// download link is such a navigation, and it never loads a page.
    pending_nav: Option<(String, String)>,
    /// Files saved by the web view in this run.
    downloads: Vec<Download>,
    next_download: u64,
    /// The person is being asked about a download (one question at a time).
    asking: bool,
    /// The download the person just said yes to: its address and name.
    /// Used once.
    approved: Option<(String, String)>,
    /// The server (page origin) whose download the person last refused,
    /// and when: it may not ask again straight away.
    declined: Option<(String, Instant)>,
}

/// A file a page asked to save. Pages only ever hear its number and name;
/// the path stays here.
struct Download {
    id: u64,
    url: String,
    path: PathBuf,
    /// The page that started it. Only that server's pages hear about it
    /// and may ask to show it in Explorer.
    page: String,
    /// Started by the start screen or the server hosted here, not by a
    /// server that was joined.
    own: bool,
    done: bool,
    /// "Open" was already asked about once (joined servers only).
    asked_open: bool,
}

/// The web view's options. The first two are wry's own defaults. The rest
/// keep calls and screen sharing at full speed while Spot is minimised, in
/// the tray or behind a game: otherwise the browser treats the window as
/// "in the background" and slows its work down.
#[cfg(windows)]
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection \
    --autoplay-policy=no-user-gesture-required \
    --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows";

/// At most this many files are saved at the same time.
const MAX_DOWNLOADS: usize = 8;
/// After "No", a joined server cannot ask about a download for this long.
const ASK_GAP: Duration = Duration::from_secs(60);
/// Pages of joined servers can make Spot look for an update this often.
const PAGE_CHECK_GAP: Duration = Duration::from_secs(15 * 60);
/// The release page is opened in the browser at most this often.
const RELEASE_PAGE_GAP: Duration = Duration::from_secs(30);

/// "http://127.0.0.1:7777" of "http://127.0.0.1:7777/x#y".
fn origin_of(url: &str) -> &str {
    let after = url.find("://").map(|i| i + 3).unwrap_or(0);
    let end = url[after..].find(['/', '?', '#']).map(|i| after + i).unwrap_or(url.len());
    &url[..end]
}

// A joined page can ask the desktop to show its own question. Ignore
// requests from a page we left, and repeated requests after "No".
fn can_ask_restart(uri: &str, current: &str, declined: Option<Instant>) -> bool {
    !current.is_empty()
        && origin_of(uri) == origin_of(current)
        && !declined.is_some_and(|at| at.elapsed() < ASK_GAP)
}

/// The folder downloads are saved in: the user's Downloads folder, or the
/// next best place when that cannot be used (a drive that is not there).
fn downloads_dir() -> Option<PathBuf> {
    [dirs::download_dir(), dirs::home_dir().map(|h| h.join("Downloads")), dirs::desktop_dir()]
        .into_iter()
        .flatten()
        .find(|d| std::fs::create_dir_all(d).is_ok())
}

/// True for kinds of file that Windows runs (or opens as a disk or a
/// shortcut) when they are double-clicked.
fn runnable(name: &str) -> bool {
    const KINDS: &[&str] = &[
        "exe", "msi", "msix", "msp", "appx", "appinstaller", "bat", "cmd", "com", "scr", "pif", "cpl", "lnk", "url", "js", "jse", "vbs",
        "vbe", "wsf", "wsh", "ps1", "psm1", "hta", "iso", "img", "vhd", "vhdx", "jar", "reg", "dll", "msc", "chm", "scf", "application",
        "gadget", "inf",
    ];
    match name.rsplit_once('.') {
        Some((_, ext)) => KINDS.iter().any(|k| ext.trim().eq_ignore_ascii_case(k)),
        None => false,
    }
}

/// Mark a saved file as coming from the internet, the way a browser does,
/// so Windows warns before running it. Left alone when the web view has
/// marked it already.
#[cfg(windows)]
fn mark_from_internet(path: &Path) {
    let mut stream = path.as_os_str().to_os_string();
    stream.push(":Zone.Identifier");
    if std::fs::metadata(&stream).is_err() {
        let _ = std::fs::write(&stream, "[ZoneTransfer]\r\nZoneId=3\r\n");
    }
}

#[cfg(not(windows))]
fn mark_from_internet(_path: &Path) {}

/// A yes/no question in a window of the system's own, which no page can
/// draw over or answer. "No" is the button chosen by Enter.
#[cfg(windows)]
fn confirm(owner: isize, text: &str) -> bool {
    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(hwnd: isize, text: *const u16, caption: *const u16, kind: u32) -> i32;
    }
    let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let (text, title) = (wide(text), wide(TITLE));
    // MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON2; IDYES is 6.
    // SAFETY: both strings end with a zero and live until the call returns;
    // the owner is this program's own window, or 0 for none.
    unsafe { MessageBoxW(owner, text.as_ptr(), title.as_ptr(), 0x4 | 0x30 | 0x100) == 6 }
}

/// A native message with only an OK button.
#[cfg(windows)]
fn confirm_ok(owner: isize, text: &str) {
    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(hwnd: isize, text: *const u16, caption: *const u16, kind: u32) -> i32;
    }
    let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let (text, title) = (wide(text), wide(TITLE));
    // MB_OK | MB_ICONINFORMATION.
    unsafe { MessageBoxW(owner, text.as_ptr(), title.as_ptr(), 0x40) };
}
#[cfg(not(windows))]
fn confirm_ok(_owner: isize, _text: &str) {}

#[cfg(not(windows))]
fn confirm(_owner: isize, _text: &str) -> bool {
    true
}

/// A file name that is safe to create in the Downloads folder, from the
/// name a server suggested.
fn safe_name(suggested: &Path) -> String {
    let raw = suggested.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let mut name: String = raw
        .chars()
        // Also characters that do not show or that turn the text around,
        // which can make a program file read as a document.
        .map(|c| if c.is_control() || ma_core::util::invisible(c) || "<>:\"/\\|?*".contains(c) { '_' } else { c })
        .collect();
    name = name.trim().trim_end_matches(['.', ' ']).to_string();
    if name.chars().count() > 120 {
        // Keep the ending: it says what kind of file this is.
        let ext: String = match name.rfind('.') {
            Some(i) if name.len() - i <= 16 => name[i..].to_string(),
            _ => String::new(),
        };
        let keep = 120 - ext.chars().count();
        name = name.chars().take(keep).collect::<String>() + &ext;
    }
    // Names Windows keeps for devices ("CON", "NUL.txt", "COM1" ...).
    let stem = name.split('.').next().unwrap_or("").to_ascii_uppercase();
    let device = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.as_bytes()[3].is_ascii_digit());
    if name.is_empty() || name.starts_with('.') || device {
        name = format!("download{}{name}", if name.is_empty() || name.starts_with('.') { "" } else { "-" });
    }
    name
}

/// "name.ext", or "name (1).ext" and so on when that is taken, also by a
/// download still under way.
fn free_path(dir: &Path, name: &str, busy: &[Download]) -> Option<PathBuf> {
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    (0..1000)
        .map(|n| if n == 0 { dir.join(name) } else { dir.join(format!("{stem} ({n}){ext}")) })
        .find(|p| !p.exists() && !busy.iter().any(|d| d.path.as_os_str().eq_ignore_ascii_case(p.as_os_str())))
}

/// Open the folder of a downloaded file with the file selected.
fn reveal(path: &Path) {
    if !path.is_file() {
        return;
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // Explorer reads its own command line: the path goes in quotes
        // (a file name cannot contain a quote).
        let _ = std::process::Command::new("explorer.exe").raw_arg(format!("/select,\"{}\"", path.display())).spawn();
    }
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open").arg("-R").arg(path).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    if let Some(dir) = path.parent() {
        let _ = std::process::Command::new("xdg-open").arg(dir).spawn();
    }
}

/// Files that only hold data (pictures, sound, video, documents). Anything
/// else, such as a program or a script, is shown in its folder instead of
/// being opened, so a download can never start a program by one click.
fn safe_to_open(path: &Path) -> bool {
    const DATA: &[&str] = &[
        "png", "jpg", "jpeg", "gif", "webp", "bmp", "heic", "avif", "mp4", "webm", "mov", "mkv", "avi", "m4v", "mp3", "wav", "ogg",
        "m4a", "flac", "aac", "opus", "pdf", "txt", "md", "csv", "log", "rtf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt",
        "ods", "odp",
    ];
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    path.is_file() && DATA.contains(&ext.as_str())
}

/// Makes spot:// links (invite links) open this program. Only the installed
/// copy registers itself, and test installs (MA_INSTALL_DIR) never do.
fn register_link_type() {
    #[cfg(windows)]
    {
        if !is_installed() || std::env::var_os("MA_INSTALL_DIR").is_some() {
            return;
        }
        let Ok(exe) = std::env::current_exe() else { return };
        #[link(name = "advapi32")]
        unsafe extern "system" {
            fn RegSetKeyValueW(key: isize, sub: *const u16, name: *const u16, kind: u32, data: *const u8, len: u32) -> i32;
        }
        const HKEY_CURRENT_USER: isize = 0x8000_0001_u32 as i32 as isize;
        let wide = |s: &str| s.encode_utf16().chain(Some(0)).collect::<Vec<u16>>();
        let set = |sub: &str, name: Option<&str>, value: &str| {
            let (sub, value) = (wide(sub), wide(value));
            let name = name.map(wide);
            let name_ptr = name.as_ref().map_or(std::ptr::null(), |n| n.as_ptr());
            // REG_SZ, the length in bytes with the closing zero.
            unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, sub.as_ptr(), name_ptr, 1, value.as_ptr().cast(), (value.len() * 2) as u32) };
        };
        let exe = exe.display().to_string();
        let root = r"Software\Classes\spot";
        set(root, None, "URL:Spot invite link");
        set(root, Some("URL Protocol"), "");
        set(&format!(r"{root}\DefaultIcon"), None, &format!("\"{exe}\",0"));
        set(&format!(r"{root}\shell\open\command"), None, &format!("\"{exe}\" --link \"%1\""));
        // Updates do not run Install: keep the uninstaller current (it also
        // removes this link type).
        if let Some(dir) = std::env::current_exe().ok().and_then(|e| e.parent().map(Path::to_path_buf)) {
            let script = UNINSTALL_CMD.replace("\r\n", "\n").replace('\n', "\r\n");
            if std::fs::read_to_string(dir.join("Uninstall.cmd")).ok().as_deref() != Some(script.as_str()) {
                let _ = std::fs::write(dir.join("Uninstall.cmd"), script);
            }
        }
    }
}

/// The text on the clipboard, if any (at most 8,000 characters).
fn clipboard_text() -> Option<String> {
    #[cfg(windows)]
    {
        #[link(name = "user32")]
        unsafe extern "system" {
            fn OpenClipboard(owner: isize) -> i32;
            fn CloseClipboard() -> i32;
            fn GetClipboardData(format: u32) -> isize;
        }
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn GlobalLock(mem: isize) -> *const u16;
            fn GlobalUnlock(mem: isize) -> i32;
            fn GlobalSize(mem: isize) -> usize;
        }
        const CF_UNICODETEXT: u32 = 13;
        unsafe {
            if OpenClipboard(0) == 0 {
                return None;
            }
            let mut out = None;
            let mem = GetClipboardData(CF_UNICODETEXT);
            if mem != 0 {
                let p = GlobalLock(mem);
                if !p.is_null() {
                    let max = (GlobalSize(mem) / 2).min(8000);
                    let units = std::slice::from_raw_parts(p, max);
                    let end = units.iter().position(|&u| u == 0).unwrap_or(max);
                    out = Some(String::from_utf16_lossy(&units[..end]));
                    GlobalUnlock(mem);
                }
            }
            CloseClipboard();
            out
        }
    }
    #[cfg(not(windows))]
    None
}

/// Saves "notifications allowed" for one origin in the web view's profile.
#[cfg(windows)]
fn set_notifications_allowed(webview: &WebView, origin: &str) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Profile4, ICoreWebView2_13, COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS, COREWEBVIEW2_PERMISSION_STATE_ALLOW,
    };
    use windows_core::{Interface, HSTRING};
    use wry::WebViewExtWindows;
    let done = webview2_com::SetPermissionStateCompletedHandler::create(Box::new(|_| Ok(())));
    // Older WebView2 runtimes lack these interfaces: then nothing changes.
    unsafe {
        let Ok(view) = webview.webview().cast::<ICoreWebView2_13>() else { return };
        let Ok(profile) = view.Profile() else { return };
        let Ok(profile) = profile.cast::<ICoreWebView2Profile4>() else { return };
        let _ = profile.SetPermissionState(COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS, &HSTRING::from(origin), COREWEBVIEW2_PERMISSION_STATE_ALLOW, &done);
    }
}

/// Opens a file with the program Windows uses for its type.
fn open_file(path: &Path) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // explorer.exe opens a file with its default program; the path goes
        // in quotes (a file name cannot contain a quote).
        let _ = std::process::Command::new("explorer.exe").raw_arg(format!("\"{}\"", path.display())).spawn();
    }
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open").arg(path).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let _ = std::process::Command::new("xdg-open").arg(path).spawn();
}

struct Shell {
    data: PathBuf,
    settings: Settings,
    rt: tokio::runtime::Runtime,
    proxy: EventLoopProxy<Ev>,
    ctx: WebContext,
    // The web view must be dropped before its window: keep this order.
    win: Option<(WebView, Window)>,
    tray: Option<TrayIcon>,
    host: Option<Arc<App>>,
    busy: Option<&'static str>,
    error: Option<String>,
    shared: Arc<Mutex<Shared>>,
    relays: Arc<Mutex<HashMap<String, u16>>>,
    /// The remembered ports (`Settings::ports`), shared with joining tasks.
    ports: Arc<Mutex<HashMap<String, u16>>>,
    dialer: Arc<Dialer>,
    /// None while internet joining is still connecting.
    online: Option<bool>,
    /// Where this copy listens for "show your window" (see `listen_for_wake`).
    wake_port: Option<u16>,
    updater: updater::Updater,
    /// A native question is open (the window stays usable behind it).
    prompting: bool,
    /// Failed tries to open the window in a row (see show).
    open_tries: u32,
    /// Started for an invite link while hosting is on: host once joined.
    host_after_join: bool,
    /// Host without showing the own server's page (the joined one stays).
    host_quiet: bool,
    /// "No" to notifications: that server's origin and when. It cannot ask
    /// again for a while, so a page cannot keep the question on screen.
    notify_declined: Option<(String, Instant)>,
    restart_declined: Option<Instant>,
    /// Joined servers shown in this run: page origin -> what was typed to
    /// join (invite code or address). An update's restart returns there.
    joined: HashMap<String, String>,
    /// "Later" clicked on a joined server's page: page origin -> the
    /// version it was said about. Hides the update bar there only.
    page_later: HashMap<String, Option<String>>,
    /// The last update check a joined server's page asked for.
    page_check: Option<Instant>,
    /// When the release page was last opened in the browser.
    release_opened: Option<Instant>,
}

impl Shell {
    fn settings_path(&self) -> PathBuf {
        self.data.join("desktop.json")
    }

    /// The only place desktop.json is written. Joining tasks add ports to
    /// the shared map, so it is copied in first.
    fn save_settings(&mut self) {
        self.settings.ports = self.ports.lock().unwrap().clone();
        self.settings.save(&self.settings_path());
    }

    /// The program has no console, so problems go to a small log file.
    fn log(&self, line: &str) {
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(self.data.join("desktop.log")) {
            let _ = writeln!(f, "{} {line}", ma_core::util::now_ms());
        }
    }

    fn at_launcher(&self) -> bool {
        is_launcher(&self.shared.lock().unwrap().current)
    }

    fn create_window(&mut self, target: &EventLoopWindowTarget<Ev>, url: &str) -> Result<(), String> {
        let window = WindowBuilder::new()
            .with_title(TITLE)
            .with_inner_size(LogicalSize::new(980.0, 640.0))
            .with_min_inner_size(LogicalSize::new(440.0, 520.0))
            // No operating-system frame: the page draws its own title bar.
            .with_decorations(false)
            .with_window_icon(Icon::from_rgba(ICON64.to_vec(), 64, 64).ok());
        #[cfg(windows)]
        let window = {
            use tao::platform::windows::WindowBuilderExtWindows;
            window.with_undecorated_shadow(true)
        };
        let window = window
            .build(target)
            .map_err(|e| e.to_string())?;

        let proxy = self.proxy.clone();
        let loaded_proxy = self.proxy.clone();
        let nav = self.shared.clone();
        let loaded = self.shared.clone();
        let perm = self.shared.clone();
        let started = self.shared.clone();
        let finished = self.shared.clone();
        let started_proxy = self.proxy.clone();
        let finished_proxy = self.proxy.clone();
        let first = if is_launcher(url) { HOME_FIRST } else { url };
        // Nothing is shown until the first page has loaded.
        {
            let mut s = self.shared.lock().unwrap();
            s.current.clear();
            s.pending_nav = None;
            // Downloads of an earlier window ended with it.
            s.downloads.retain(|d| d.done);
            s.approved = None;
        }
        // A context remembers the private scheme it served, so every new
        // window gets a fresh one (same folder: sign-ins are kept).
        self.ctx = WebContext::new(Some(self.data.join("webview")));

        let builder = WebViewBuilder::new_with_web_context(&mut self.ctx)
            .with_custom_protocol("ma".into(), |_id, req| {
                let (mime, body): (&str, &'static [u8]) = if req.uri().path() == "/wordmark.png" {
                    ("image/png", WORDMARK)
                } else {
                    ("text/html; charset=utf-8", LAUNCHER.as_bytes())
                };
                Response::builder().header(CONTENT_TYPE, mime).body(Cow::Borrowed(body)).expect("static response")
            })
            .with_url(first)
            .with_initialization_script(CHROME)
            .with_background_color((17, 17, 19, 255))
            .with_devtools(cfg!(debug_assertions))
            .with_ipc_handler(move |req: Request<String>| {
                let _ = proxy.send_event(Ev::Ipc { uri: req.uri().to_string(), body: req.body().clone() });
            })
            .with_navigation_handler(move |url: String| {
                let mut s = nav.lock().unwrap();
                let ok = is_launcher(&url) || url == "about:blank" || s.allowed.iter().any(|o| url.starts_with(o.as_str()));
                if ok {
                    // Only the start of a navigation: the old page is still
                    // shown and may yet cancel it. Trust nothing until the
                    // page-load handler below reports what actually loaded.
                    // The page shown is remembered in case this turns out
                    // to be a download (see the download handler).
                    let shown = match s.pending_nav.take() {
                        Some((_, shown)) if s.current.is_empty() => shown,
                        _ => std::mem::take(&mut s.current),
                    };
                    s.current.clear();
                    s.pending_nav = (!shown.is_empty()).then_some((url.clone(), shown));
                } else {
                    drop(s);
                    open_external(&url);
                }
                ok
            })
            .with_on_page_load_handler(move |event, url| {
                // wry reports the web view's committed document address
                // here (WebView2: Source() on NavigationCompleted).
                // From the moment a new page starts to load, the old one
                // is gone and can no longer be given its trust back.
                let mut s = loaded.lock().unwrap();
                s.pending_nav = None;
                if let PageLoadEvent::Finished = event {
                    s.current = url;
                    drop(s);
                    // The start screen asks for its state while still
                    // loading, before it counts as shown: send it now.
                    let _ = loaded_proxy.send_event(Ev::Loaded);
                }
            })
            .with_download_started_handler(move |url: String, path: &mut PathBuf| {
                let mut s = started.lock().unwrap();
                // A click on a download link started a navigation, which
                // emptied `current`, but no page will load: the page that
                // was shown still is. Only for that very navigation, and
                // only while nothing else has begun to load.
                if let Some((nav, shown)) = s.pending_nav.take() {
                    if s.current.is_empty() && nav.split('#').next() == url.split('#').next() {
                        s.current = shown;
                    } else {
                        s.pending_nav = Some((nav, shown));
                    }
                }
                // Only files from the servers this window may show.
                let from = url.strip_prefix("blob:").unwrap_or(&url);
                let allowed = is_launcher(from) || s.allowed.iter().any(|o| from.starts_with(o.as_str()));
                if !allowed {
                    return false;
                }
                // The page that asked: the one shown (still shown, if a
                // navigation is under way that has loaded nothing yet).
                let page = match &s.pending_nav {
                    Some((_, shown)) if s.current.is_empty() => shown.clone(),
                    _ => s.current.clone(),
                };
                let own = is_launcher(&page) || s.trusted.as_deref().is_some_and(|t| page.starts_with(t));
                let wanted = safe_name(path);
                // A joined server's page can start a download by itself,
                // and the only notice of it is drawn by that same page. So
                // a file that can run programs is not saved until the
                // person has said yes in a window of the system's own.
                // That is asked outside this callback (the web view must
                // not be kept waiting); "yes" starts the download again.
                if !own && runnable(&wanted) {
                    let key = url.split('#').next().unwrap_or("").to_string();
                    let agreed = s.approved.take().is_some_and(|(u, n)| u == key && n == wanted);
                    if !agreed {
                        let refused = s.declined.as_ref().is_some_and(|(o, t)| o == origin_of(&page) && t.elapsed() < ASK_GAP);
                        if !s.asking && !refused && !page.is_empty() {
                            s.asking = true;
                            drop(s);
                            let _ = started_proxy.send_event(Ev::AskDownload { url, name: wanted, page });
                        } else {
                            // Not asked (again) just now: say that it was
                            // not saved, so the click does not end in nothing.
                            s.next_download += 1;
                            let id = s.next_download;
                            drop(s);
                            let _ = started_proxy.send_event(Ev::Download { id, name: wanted, state: "failed", page });
                        }
                        return false;
                    }
                }
                // From here on a refusal is told to the page, so a click
                // never ends in nothing at all.
                let target = if s.downloads.iter().filter(|d| !d.done).count() >= MAX_DOWNLOADS {
                    None
                } else {
                    downloads_dir().and_then(|dir| free_path(&dir, &wanted, &s.downloads))
                };
                s.next_download += 1;
                let id = s.next_download;
                let Some(target) = target else {
                    drop(s);
                    let _ = started_proxy.send_event(Ev::Download { id, name: wanted, state: "failed", page });
                    return false;
                };
                let name = target.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                s.downloads.push(Download { id, url, path: target.clone(), page: page.clone(), own, done: false, asked_open: false });
                drop(s);
                *path = target;
                let _ = started_proxy.send_event(Ev::Download { id, name, state: "started", page });
                true
            })
            .with_download_completed_handler(move |url: String, path: Option<PathBuf>, ok: bool| {
                let mut s = finished.lock().unwrap();
                // The web view reports the path only on success; a failed
                // one is found by its address.
                let at = match &path {
                    Some(p) => s.downloads.iter().position(|d| !d.done && d.path.as_os_str().eq_ignore_ascii_case(p.as_os_str())),
                    None => None,
                }
                .or_else(|| s.downloads.iter().position(|d| !d.done && d.url == url));
                let Some(at) = at else { return };
                let (id, page) = (s.downloads[at].id, s.downloads[at].page.clone());
                let name = s.downloads[at].path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                // A file from a joined server came through the relay on
                // this PC, which Windows may not count as the internet.
                let mark = (ok && !s.downloads[at].own).then(|| s.downloads[at].path.clone());
                if ok {
                    s.downloads[at].done = true;
                    // Remember the last couple of hundred, not every file ever saved.
                    if s.downloads.len() > 200 {
                        if let Some(old) = s.downloads.iter().position(|d| d.done) {
                            s.downloads.remove(old);
                        }
                    }
                } else {
                    s.downloads.remove(at);
                }
                drop(s);
                if let Some(saved) = mark {
                    mark_from_internet(&saved);
                }
                let _ = finished_proxy.send_event(Ev::Download { id, name, state: if ok { "done" } else { "failed" }, page });
            })
            .with_new_window_req_handler(|url, _features| {
                // Links in messages open in the user's own browser.
                open_external(&url);
                NewWindowResponse::Deny
            })
            .with_permission_handler(move |kind| {
                let s = perm.lock().unwrap();
                let own = s.trusted.as_deref().map(|t| s.current.starts_with(t)).unwrap_or(false);
                match kind {
                    PermissionKind::Microphone | PermissionKind::Camera | PermissionKind::Notifications if own => PermissionResponse::Allow,
                    _ => PermissionResponse::Default,
                }
            })
            ;
        #[cfg(windows)]
        let builder = {
            use wry::WebViewBuilderExtWindows;
            builder.with_additional_browser_args(BROWSER_ARGS)
        };
        let webview = builder.build(&window).map_err(|e| e.to_string())?;

        self.win = Some((webview, window));
        Ok(())
    }

    /// Bring the window to the front, creating it if it was closed to the tray.
    fn show(&mut self, target: &EventLoopWindowTarget<Ev>) {
        if let Some((_, window)) = &self.win {
            window.set_minimized(false);
            window.set_visible(true);
            window.set_focus();
            return;
        }
        let url = match &self.host {
            Some(app) => format!("{}/", app.local_url()),
            None => HOME.to_string(),
        };
        // Right after an update the old copy's web view may still be closing,
        // and it was started with other options: try again for a few seconds.
        // The next try comes as a new Show, so the program keeps responding.
        match self.create_window(target, &url) {
            Ok(()) => self.open_tries = 0,
            Err(e) if self.open_tries < 12 => {
                self.open_tries += 1;
                self.log(&format!("could not open the window yet: {e}"));
                let proxy = self.proxy.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(500));
                    let _ = proxy.send_event(Ev::Show);
                });
            }
            Err(e) => {
                self.open_tries = 0;
                self.log(&format!("could not open the window: {e}"));
            }
        }
    }

    fn navigate(&mut self, url: &str) {
        {
            let mut s = self.shared.lock().unwrap();
            let page = url.split('#').next().unwrap_or(url);
            if !is_launcher(url) && !s.allowed.iter().any(|o| o == page) {
                s.allowed.push(page.to_string());
            }
            // The old page stays until the new one loads (see `Shared::current`).
            s.current.clear();
            s.pending_nav = None;
        }
        if let Some((webview, _)) = &self.win {
            let _ = webview.load_url(url);
        }
    }

    /// The window handle that native questions belong to.
    fn owner(&self) -> isize {
        #[cfg(windows)]
        if let Some((_, window)) = &self.win {
            use tao::platform::windows::WindowExtWindows;
            return window.hwnd();
        }
        0
    }

    /// A joined server's page asks to show notifications (its Settings
    /// switch). The web view refuses those by itself, and remembers it, so
    /// Spot asks the person here and saves their answer for that server.
    /// The page hears the result as a 'spot-notify' event.
    fn ask_notifications(&mut self) {
        let current = self.shared.lock().unwrap().current.clone();
        if !current.starts_with("http://127.0.0.1:") || self.prompting {
            return;
        }
        let recent_no = self
            .notify_declined
            .as_ref()
            .is_some_and(|(o, at)| o == origin_of(&current) && at.elapsed() < ASK_GAP);
        if recent_no {
            if let Some((webview, _)) = &self.win {
                let _ = webview.evaluate_script("window.dispatchEvent(new CustomEvent('spot-notify',{detail:{ok:false}}))");
            }
            return;
        }
        self.prompting = true;
        let yes = confirm(
            self.owner(),
            "Allow notifications from this server?\n\nSpot will show its new messages in the corner of the screen \
            while the Spot window is not in front. You can turn them off again in Settings.",
        );
        self.prompting = false;
        if !yes {
            self.notify_declined = Some((origin_of(&current).to_string(), Instant::now()));
        }
        // The page may have changed while the question was open.
        let still = origin_of(&self.shared.lock().unwrap().current) == origin_of(&current);
        if let (true, Some((webview, _))) = (still, &self.win) {
            #[cfg(windows)]
            if yes {
                set_notifications_allowed(webview, origin_of(&current));
            }
            let _ = webview.evaluate_script(&format!("window.dispatchEvent(new CustomEvent('spot-notify',{{detail:{{ok:{yes}}}}}))"));
        }
    }

    /// Send the launcher page what it should display.
    fn push_state(&self) {
        if !self.at_launcher() {
            return;
        }
        let state = json!({
            "version": ma_core::VERSION,
            "installed": is_installed(),
            "hosting": self.host.is_some(),
            "port": self.settings.port(),
            "lan": self.host.as_ref().and_then(|a| a.lan_url()),
            "invite": self.host.as_ref().and_then(|a| a.invite()),
            "online": self.online,
            "internet": !self.settings.lan_only,
            "recent": self.settings.recent,
            "autohost": self.settings.autohost,
            "busy": self.busy,
            "error": self.error,
        });
        if let Some((webview, _)) = &self.win {
            let _ = webview.evaluate_script(&format!("window.maState && window.maState({state})"));
        }
    }

    fn fail(&mut self, message: String) {
        self.busy = None;
        self.error = Some(message);
        self.push_state();
    }

    /// Starts the own server in the background, keeping the page shown.
    fn start_host_quietly(&mut self) {
        if self.host.is_some() {
            return;
        }
        self.host_quiet = true;
        self.start_host();
    }

    fn start_host(&mut self) {
        if let Some(app) = &self.host {
            let url = format!("{}/", app.local_url());
            return self.navigate(&url);
        }
        if self.busy.is_some() {
            return;
        }
        self.busy = Some("host");
        self.error = None;
        self.push_state();
        let cfg = Config {
            port: self.settings.port(),
            data_dir: self.data.clone(),
            internet: !self.settings.lan_only,
            ..Config::default()
        };
        let proxy = self.proxy.clone();
        self.rt.spawn(async move {
            let result = ma_core::start(cfg).await.map_err(|e| e.to_string());
            let app = result.as_ref().ok().cloned();
            let _ = proxy.send_event(Ev::Hosted(result));
            if let Some(host) = app.as_ref().and_then(|a| a.internet.as_ref()) {
                let ok = host.wait_online(Duration::from_secs(30)).await;
                let _ = proxy.send_event(Ev::Online(ok));
                if !ok {
                    // Say "not ready" for now, but keep waiting: the network
                    // may come up later (Wi-Fi joined, relay reachable again).
                    host.online().await;
                    let _ = proxy.send_event(Ev::Online(true));
                }
            }
        });
    }

    fn start_join(&mut self, input: &str) {
        if self.busy.is_some() {
            return;
        }
        let (target, key) = match parse_addr(input) {
            Ok(v) => v,
            Err(e) => return self.fail(e),
        };
        self.busy = Some("join");
        self.error = None;
        self.push_state();
        let relays = self.relays.clone();
        let ports = self.ports.clone();
        let dialer = self.dialer.clone();
        let proxy = self.proxy.clone();
        self.rt.spawn(async move {
            let result = join(target, key, relays, ports, dialer, proxy.clone()).await;
            let _ = proxy.send_event(Ev::Joined(result));
        });
    }

    fn start_install(&mut self) {
        if self.busy.is_some() {
            return;
        }
        self.busy = Some("install");
        self.error = None;
        self.push_state();
        let proxy = self.proxy.clone();
        std::thread::spawn(move || {
            let _ = proxy.send_event(Ev::Installed(install()));
        });
    }

    /// Close the window. Returns true when the whole program should end.
    fn close_window(&mut self) -> bool {
        if self.host.is_none() {
            return true;
        }
        // Keep serving from the tray; dropping the window also ends the
        // web view and returns its memory.
        self.win = None;
        {
            let mut s = self.shared.lock().unwrap();
            s.current.clear();
            s.pending_nav = None;
            // The web view is gone, and with it the downloads it had not
            // finished: nothing will report them any more.
            s.downloads.retain(|d| d.done);
            s.approved = None;
        }
        false
    }

    // ---- downloads and updates ------------------------------------------------

    /// True when `url` is a page that may change settings of this program:
    /// the start screen or the server hosted here.
    fn is_own_page(&self, url: &str) -> bool {
        is_launcher(url) || self.shared.lock().unwrap().trusted.as_deref().is_some_and(|t| url.starts_with(t))
    }

    /// Tell the page that started a download how it is going.
    fn push_download(&self, id: u64, name: &str, state: &str, page: &str) {
        let same = origin_of(&self.shared.lock().unwrap().current) == origin_of(page);
        if let (true, Some((webview, _))) = (same, &self.win) {
            let openable = state == "done"
                && self.shared.lock().unwrap().downloads.iter().any(|d| d.id == id && safe_to_open(&d.path));
            let detail = json!({ "id": id, "name": name, "state": state, "openable": openable });
            let _ = webview.evaluate_script(&format!("window.dispatchEvent(new CustomEvent('spot-download',{{detail:{detail}}}))"));
        }
    }

    /// A joined server's page wants to save a file that can run programs
    /// (see the download handler). Ask, and on "yes" start that download
    /// again: this time it is let through.
    fn ask_download(&mut self, url: String, name: String, page: String) {
        // Only while that server is still the one shown.
        let still = origin_of(&self.shared.lock().unwrap().current) == origin_of(&page);
        let yes = still
            && self.win.as_ref().is_some_and(|(_, window)| {
                #[cfg(windows)]
                let owner = {
                    use tao::platform::windows::WindowExtWindows;
                    window.hwnd()
                };
                #[cfg(not(windows))]
                let owner = {
                    let _ = window;
                    0
                };
                confirm(
                    owner,
                    &format!(
                        "Save \"{name}\"?\n\nThis server wants to save it to your Downloads folder. \
                        It is a kind of file that can run programs on this PC.\n\nOnly save it if you trust the person who sent it."
                    ),
                )
            });
        let mut s = self.shared.lock().unwrap();
        s.asking = false;
        if !yes {
            if still {
                s.declined = Some((origin_of(&page).to_string(), Instant::now()));
            }
            return;
        }
        // The window was open for a while: the server must still be shown.
        if origin_of(&s.current) != origin_of(&page) {
            return;
        }
        s.approved = Some((url.split('#').next().unwrap_or("").to_string(), name));
        drop(s);
        if let Some((webview, _)) = &self.win {
            let link = Value::String(url);
            let _ = webview.evaluate_script(&format!(
                "(()=>{{const a=document.createElement('a');a.href={link};a.download='';a.style.display='none';document.documentElement.append(a);a.click();a.remove()}})()"
            ));
        }
    }

    /// Send the page shown the updater's state.
    fn push_update(&self) {
        let current = self.shared.lock().unwrap().current.clone();
        if current.is_empty() {
            return;
        }
        let own = self.is_own_page(&current);
        let mut state = self.updater.json(own);
        // "Later" clicked on a joined server's page counts there only.
        if !own {
            state["canAskRestart"] = json!(cfg!(windows) && self.updater.can_install()
                && can_ask_restart(&current, &current, self.restart_declined));
            let latest = state["latest"].as_str().map(str::to_string);
            if self.page_later.get(origin_of(&current)).is_some_and(|v| *v == latest) {
                state["later"] = json!(true);
            }
        }
        if let Some((webview, _)) = &self.win {
            let _ = webview.evaluate_script(&format!("window.__spotUpdate={state};window.dispatchEvent(new CustomEvent('spot-update'))"));
        }
    }

    /// Hand over to the downloaded update: it waits for this copy to quit,
    /// takes the place of the installed program and, with `restart`, starts
    /// it again (hosting if this copy is). True when this copy should quit.
    fn apply_update(&mut self, update: &updater::Ready, restart: bool) -> bool {
        let mut cmd = std::process::Command::new(&update.path);
        cmd.arg("--apply-update");
        if let Some(port) = self.wake_port {
            cmd.arg("--wait-port").arg(port.to_string());
        }
        if restart {
            cmd.arg("--data").arg(&self.data);
            if self.host.is_some() {
                cmd.arg("--host");
            } else {
                // Not hosting, and a joined server is shown: go back there.
                let current = self.shared.lock().unwrap().current.clone();
                if let Some(addr) = self.joined.get(origin_of(&current)) {
                    cmd.arg("--join").arg(addr);
                }
            }
        } else {
            cmd.arg("--no-start");
        }
        match cmd.spawn() {
            Ok(_) => {
                self.log(&format!("installing update {}", update.version));
                true
            }
            Err(e) => {
                self.log(&format!("could not start the update {}: {e}", update.path.display()));
                if restart {
                    self.updater.fail(format!("The update could not be started. ({e})"));
                }
                false
            }
        }
    }

    /// The program is about to quit. With automatic updates on, a
    /// downloaded update is installed now, without starting Spot again.
    fn before_quit(&mut self) {
        if !self.settings.auto_update {
            return;
        }
        if let Some(update) = self.updater.ready() {
            // Once per download: if it does not work, the next start shows
            // "Update ready" and leaves it to the person.
            if updater::mark_tried(&self.data.join("update")) {
                self.apply_update(&update, false);
            }
        }
    }

    /// Messages that start with "app:". Any page may send them: the update
    /// bar is part of every page. But the page of a joined server is not
    /// trusted: a restart needs separate native confirmation. It cannot
    /// change what other pages show or hammer the update server.
    /// Returns true when the program should quit.
    fn app_command(&mut self, uri: &str, cmd: &str) -> bool {
        let own = self.is_own_page(uri);
        match cmd {
            "update:state" => self.push_update(),
            "update:check" if own => self.updater.check(true),
            // Quietly (a failure is not shown), and not often.
            "update:check" => {
                if self.page_check.is_some_and(|t| t.elapsed() < PAGE_CHECK_GAP) {
                    self.push_update();
                } else {
                    self.page_check = Some(Instant::now());
                    self.updater.check(false);
                }
            }
            "update:later" if own => self.updater.later(),
            // Hides the bar on that server's pages only.
            "update:later" => {
                let latest = self.updater.json(false)["latest"].as_str().map(str::to_string);
                if self.page_later.len() >= 64 {
                    self.page_later.clear();
                }
                self.page_later.insert(origin_of(uri).to_string(), latest);
                self.push_update();
            }
            "update:install" => {
                if self.updater.can_install() {
                    // Even older joined pages send this command for both
                    // Download and Restart. Never grant a future restart.
                    if !own && cfg!(windows) {
                        if let Some(update) = self.updater.ready() {
                            let current = self.shared.lock().unwrap().current.clone();
                            if self.prompting || self.win.is_none() || !can_ask_restart(uri, &current, self.restart_declined) {
                                return false;
                            }
                            self.prompting = true;
                            let yes = confirm(self.owner(), &format!(
                                "Restart Spot to install version {}?\n\nThis will disconnect your call and briefly stop any server you host.",
                                update.version
                            ));
                            self.prompting = false;
                            if yes {
                                return self.apply_update(&update, true);
                            }
                            self.restart_declined = Some(Instant::now());
                            self.push_update();
                            return false;
                        }
                    }
                    self.updater.install(own);
                } else if self.updater.has_update() && !self.release_opened.is_some_and(|t| t.elapsed() < RELEASE_PAGE_GAP) {
                    // A copy that is not installed: the person gets the new
                    // version by hand.
                    self.release_opened = Some(Instant::now());
                    open_external(updater::RELEASES_PAGE);
                }
            }
            // Only this program's own pages may change the setting.
            "notify:allow" => self.ask_notifications(),
            "update:auto:on" | "update:auto:off" => {
                if own {
                    let on = cmd.ends_with(":on");
                    self.settings.auto_update = on;
                    self.save_settings();
                    self.updater.set_auto(on);
                } else {
                    self.push_update();
                }
            }
            _ => {
                let (open, rest) = match cmd.strip_prefix("open:") {
                    Some(r) => (true, Some(r)),
                    None => (false, cmd.strip_prefix("reveal:")),
                };
                if let Some(id) = rest.and_then(|n| n.parse::<u64>().ok()) {
                    // Only a file saved in this run, for the server that sent it.
                    let mut s = self.shared.lock().unwrap();
                    let found = s
                        .downloads
                        .iter_mut()
                        .find(|d| d.id == id && d.done && origin_of(&d.page) == origin_of(uri))
                        .map(|d| {
                            let first = !d.asked_open;
                            if open && !d.own {
                                d.asked_open = true;
                            }
                            (d.path.clone(), d.own, first)
                        });
                    drop(s);
                    if let Some((path, own, first)) = found {
                        if !open || !safe_to_open(&path) {
                            reveal(&path);
                        } else if own {
                            open_file(&path);
                        } else if first && !self.prompting {
                            // A joined server's page could post "open" without
                            // any click, so the person confirms it here, once.
                            let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                            self.prompting = true;
                            let yes = confirm(
                                self.owner(),
                                &format!("Open \"{name}\"?\n\nIt came from a server you joined. Only open it if you trust the person who sent it."),
                            );
                            self.prompting = false;
                            if yes {
                                open_file(&path);
                            }
                        }
                    }
                }
            }
        }
        false
    }

    /// The updater reported a change: show it, and install at once when
    /// "Update now" was what started the download.
    fn on_update(&mut self) -> bool {
        self.push_update();
        match self.updater.take_install() {
            Some(update) => self.apply_update(&update, true),
            None => false,
        }
    }

    /// Title bar buttons, moving and resizing. Any page may ask for these.
    fn window_command(&mut self, cmd: &str) -> bool {
        if cmd == "close" {
            return self.close_window();
        }
        let Some((_, window)) = &self.win else { return false };
        match cmd {
            "min" => window.set_minimized(true),
            "max" => window.set_maximized(!window.is_maximized()),
            "drag" => {
                let _ = window.drag_window();
            }
            _ => {
                let dir = match cmd.strip_prefix("resize:") {
                    Some("North") => ResizeDirection::North,
                    Some("South") => ResizeDirection::South,
                    Some("East") => ResizeDirection::East,
                    Some("West") => ResizeDirection::West,
                    Some("NorthEast") => ResizeDirection::NorthEast,
                    Some("NorthWest") => ResizeDirection::NorthWest,
                    Some("SouthEast") => ResizeDirection::SouthEast,
                    Some("SouthWest") => ResizeDirection::SouthWest,
                    _ => return false,
                };
                if !window.is_maximized() {
                    let _ = window.drag_resize_window(dir);
                }
            }
        }
        false
    }

    fn on_ipc(&mut self, uri: &str, body: &str) {
        // Any page may ask to go back to the start screen.
        if body == "home" {
            self.busy = None;
            self.error = None;
            if self.settings.reopen.take().is_some() {
                self.save_settings();
            }
            return self.navigate(HOME);
        }
        // Everything else is only accepted from the built-in start screen,
        // never from a page served by a server.
        if !is_launcher(uri) {
            return;
        }
        let Ok(v) = serde_json::from_str::<Value>(body) else { return };
        match v["cmd"].as_str().unwrap_or("") {
            "boot" => self.push_state(),
            "host" | "open" => self.start_host(),
            "join" => self.start_join(v["addr"].as_str().unwrap_or("")),
            "install" => self.start_install(),
            "forget" => {
                let addr = v["addr"].as_str().unwrap_or("");
                self.settings.recent.retain(|r| r.addr != addr);
                self.save_settings();
                self.push_state();
            }
            "internet" => {
                self.settings.lan_only = !v["on"].as_bool().unwrap_or(true);
                self.save_settings();
            }
            "autohost" => {
                self.settings.autohost = v["on"].as_bool().unwrap_or(false);
                self.save_settings();
            }
            _ => {}
        }
    }
}

// ---- joining ----------------------------------------------------------------

/// Where a server is: an invite code (any network) or a plain address on
/// the local network.
enum Target {
    Invite(internet::InviteId),
    Http(String),
}

/// Accepts an invite code ("spot-3f9a…"), "192.168.1.50", "192.168.1.50:7777"
/// or "http://host:7777/#join". Also returns the changeable part of an
/// invite link, which the server's page needs for a new account ("" if none).
fn parse_addr(input: &str) -> Result<(Target, String), String> {
    let s = input.trim();
    if let Some(id) = internet::parse_code(s) {
        return Ok((Target::Invite(id), String::new()));
    }
    let invited = |code: String| {
        let (host, key) = internet::split_key(&code);
        internet::parse_code(host).map(|id| (Target::Invite(id), key.to_string()))
    };
    // An invite link: https://…/join/#spot-… or spot://join/spot-…
    let lower = s.to_ascii_lowercase();
    if lower.starts_with("spot://") || (lower.starts_with("https://") && lower.contains("/join")) {
        return invite_in(s)
            .and_then(invited)
            .ok_or_else(|| "That invite link is not complete. Copy the whole link.".to_string());
    }
    if lower.starts_with("spot-") || lower.starts_with("ma-") {
        if let Some(found) = invite_in(s).and_then(invited) {
            return Ok(found);
        }
    }
    // Only a cut-off code; "spot-laptop" is a fine computer name.
    if let Some(rest) = lower.strip_prefix("spot-").or_else(|| lower.strip_prefix("ma-")) {
        if !rest.is_empty() && rest.len() < 64 && rest.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("That invite code is not complete. Copy the whole code: \"spot-\" followed by 64 letters and digits.".into());
        }
    }
    // An https address would be saved and opened without checking that it
    // is a Spot server at all. The local relay already gives a secure page.
    if lower.starts_with("https://") {
        return Err("Use the invite code, or the http:// address shown on the host's screen.".into());
    }
    let rest = if lower.starts_with("http://") { &s[7..] } else { s };
    let hostport = rest.split(['/', '#', '?']).next().unwrap_or("");
    let valid = !hostport.is_empty()
        && hostport.len() <= 120
        && hostport.chars().all(|c| c.is_ascii_alphanumeric() || ".-:".contains(c))
        && hostport.matches(':').count() <= 1;
    if !valid {
        return Err("That does not look like an invite code or a server address.".into());
    }
    let key = lower.split_once("#join=").map(|(_, k)| k.to_string()).filter(|k| key_ok(k)).unwrap_or_default();
    let hostport = if hostport.contains(':') { hostport.to_string() } else { format!("{hostport}:7777") };
    Ok((Target::Http(hostport), key))
}

/// Ask the address whether it is an MA server and what it is called.
async fn probe(hostport: &str, shown: &str) -> Result<String, String> {
    let unreachable = || format!("Could not reach a server at {shown}. Check it, and that the host has Spot running.");
    let work = async {
        let mut s = tokio::net::TcpStream::connect(hostport).await.ok()?;
        let req = format!("GET /api/info HTTP/1.1\r\nHost: {hostport}\r\nConnection: close\r\n\r\n");
        s.write_all(req.as_bytes()).await.ok()?;
        let mut buf = Vec::new();
        s.take(16 * 1024).read_to_end(&mut buf).await.ok()?;
        Some(buf)
    };
    let buf = tokio::time::timeout(Duration::from_secs(20), work)
        .await
        .ok()
        .flatten()
        .ok_or_else(unreachable)?;
    let text = String::from_utf8_lossy(&buf);
    let info = text
        .find('{')
        .zip(text.rfind('}'))
        .and_then(|(a, b)| serde_json::from_str::<Value>(text.get(a..=b)?).ok())
        .filter(|v| v["app"] == "ma-servers")
        .ok_or_else(|| format!("{shown} answered, but it is not a Spot server."))?;
    Ok(info["name"].as_str().unwrap_or("Spot").chars().take(60).collect())
}

/// The first port tried for a server: derived from its code or address.
fn relay_base(key: &str) -> u16 {
    let hash = key.bytes().fold(2166136261u32, |h, b| (h ^ b as u32).wrapping_mul(16777619));
    20000 + (hash % 20000) as u16
}

/// Servers are shown through a small relay on this PC. A page on
/// 127.0.0.1 counts as secure, so the microphone works for voice even
/// though the host has no certificate.
///
/// Sign-ins are kept per page address, so each server keeps its own port
/// for good (`Settings::ports`): a port once used by one server is never
/// handed to another, which would let that server read the sign-in. A new
/// server starts looking at `relay_base`.
/// Returns true as the last value when a new port was remembered.
fn relay_listener(
    key: &str,
    relays: &Mutex<HashMap<String, u16>>,
    ports: &Mutex<HashMap<String, u16>>,
) -> Result<(u16, tokio::net::TcpListener, bool), String> {
    let bind = |port: u16| -> std::io::Result<tokio::net::TcpListener> {
        // Bound without awaiting, so the lock below is never held across an await.
        let l = std::net::TcpListener::bind(("127.0.0.1", port))?;
        l.set_nonblocking(true)?;
        tokio::net::TcpListener::from_std(l)
    };
    let mut ports = ports.lock().unwrap();
    let (port, listener, new) = match ports.get(key) {
        Some(&port) => {
            let listener = bind(port).map_err(|_| format!("Port {port} is busy. Close the program using it and try again."))?;
            (port, listener, false)
        }
        None => {
            let base = relay_base(key);
            let taken: HashSet<u16> = ports.values().copied().collect();
            let (port, listener) = (base..base + 50)
                .filter(|p| !taken.contains(p))
                .find_map(|p| bind(p).ok().map(|l| (p, l)))
                .ok_or("Could not open a local port to connect through.")?;
            ports.insert(key.to_string(), port);
            (port, listener, true)
        }
    };
    relays.lock().unwrap().insert(key.to_string(), port);
    Ok((port, listener, new))
}

async fn join(
    target: Target,
    invite_key: String,
    relays: Arc<Mutex<HashMap<String, u16>>>,
    ports: Arc<Mutex<HashMap<String, u16>>>,
    dialer: Arc<Dialer>,
    proxy: EventLoopProxy<Ev>,
) -> Result<Joined, String> {
    let (key, shown) = match &target {
        Target::Http(hostport) => (hostport.clone(), hostport.clone()),
        Target::Invite(id) => (internet::code_of(*id), "that invite code".to_string()),
    };
    if let Target::Invite(id) = &target {
        dialer.check(*id).await.map_err(|e| e.to_string())?;
    }
    let existing = relays.lock().unwrap().get(&key).copied();
    let port = match existing {
        Some(port) => port,
        None => {
            let (port, listener, new) = relay_listener(&key, &relays, &ports)?;
            if new {
                // Saved at once, even if this join fails below.
                let _ = proxy.send_event(Ev::PortsChanged);
            }
            match target {
                Target::Invite(id) => {
                    tokio::spawn(dialer.forward(id, listener));
                }
                Target::Http(hostport) => {
                    tokio::spawn(async move {
                        loop {
                            // An accept error is temporary: keep the relay
                            // alive, since its port stays reserved for it.
                            let Ok((mut inbound, _)) = listener.accept().await else {
                                tokio::time::sleep(Duration::from_millis(50)).await;
                                continue;
                            };
                            let hostport = hostport.clone();
                            tokio::spawn(async move {
                                if let Ok(mut outbound) = tokio::net::TcpStream::connect(&hostport).await {
                                    let _ = tokio::io::copy_bidirectional(&mut inbound, &mut outbound).await;
                                }
                            });
                        }
                    });
                }
            }
            port
        }
    };
    let name = probe(&format!("127.0.0.1:{port}"), &shown).await?;
    let hash = if invite_key.is_empty() { String::new() } else { format!("#join={invite_key}") };
    Ok(Joined { addr: key, name, url: format!("http://127.0.0.1:{port}/{hash}") })
}

fn open_external(url: &str) {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return;
    }
    #[cfg(windows)]
    let _ = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", url]).spawn();
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open").arg(url).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let _ = std::process::Command::new("xdg-open").arg(url).spawn();
}

// ---- install ------------------------------------------------------------------

fn install_dir() -> Option<PathBuf> {
    if let Some(d) = std::env::var_os("MA_INSTALL_DIR") {
        return Some(PathBuf::from(d));
    }
    Some(PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("Programs").join(APP_NAME))
}

/// Where the program was installed under its old name, if anywhere.
fn legacy_dir() -> Option<PathBuf> {
    if let Some(d) = std::env::var_os("MA_LEGACY_DIR") {
        return Some(PathBuf::from(d));
    }
    if std::env::var_os("MA_INSTALL_DIR").is_some() {
        return None;
    }
    let d = PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("Programs").join(LEGACY_DIR);
    d.is_dir().then_some(d)
}

/// The data to carry into a new install: an old install's server (the
/// one friends know) wins over the data of the copy doing the installing.
fn migration_source(current: &Path) -> PathBuf {
    let fresh = install_dir().is_some_and(|d| !d.join("data").exists());
    match legacy_dir().map(|d| d.join("data")) {
        Some(old) if fresh && old.is_dir() => old,
        _ => current.to_path_buf(),
    }
}

/// True when this .exe is the installed copy (or installing does not apply):
/// it is in the install folder under the program's name, new or old.
fn is_installed() -> bool {
    if !cfg!(windows) {
        return true;
    }
    let Ok(me) = std::env::current_exe() else { return false };
    let named = me
        .file_name()
        .map(|n| n.to_string_lossy())
        .is_some_and(|n| n.eq_ignore_ascii_case(EXE_NAME) || OLD_EXE_NAMES.iter().any(|o| n.eq_ignore_ascii_case(o)));
    let here = me.parent().map(Path::to_path_buf);
    match (here.and_then(|p| p.canonicalize().ok()), install_dir().and_then(|p| p.canonicalize().ok())) {
        (Some(a), Some(b)) => named && a.to_string_lossy().eq_ignore_ascii_case(&b.to_string_lossy()),
        _ => false,
    }
}

#[cfg(windows)]
const UNINSTALL_CMD: &str = include_str!("uninstall.cmd");

/// Copy this .exe into the user's Programs folder and add Desktop and
/// Start Menu shortcuts. Needs no administrator rights. The data folder is
/// copied afterwards by the installed copy itself (see `migrate`).
#[cfg(windows)]
fn install() -> Result<PathBuf, String> {
    use std::os::windows::process::CommandExt;
    let running = "Spot (or MA Servers) is already running from its install folder. \
        Quit it from the tray icon (right-click, Quit), then click Install again.";
    let dir = install_dir().ok_or("Could not find your user folder.")?;
    let me = std::env::current_exe().map_err(|e| e.to_string())?;
    let target = dir.join(EXE_NAME);
    let same_file = |a: &Path, b: &Path| matches!((a.canonicalize(), b.canonicalize()), (Ok(a), Ok(b)) if a == b);
    let is_me = same_file(&me, &target);
    // A running installed copy keeps its program file locked, and starting
    // the new one next to it would only wake the old one.
    if !is_me && wake_port(&dir.join("data")).is_some_and(answers) {
        return Err(running.into());
    }
    let legacy = legacy_dir();
    if legacy.as_ref().is_some_and(|d| wake_port(&d.join("data")).is_some_and(answers)) {
        return Err(running.into());
    }
    std::fs::create_dir_all(&dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    if !is_me {
        std::fs::copy(&me, &target).map_err(|e| match e.raw_os_error() {
            // Access denied or sharing violation: the file is in use.
            Some(5) | Some(32) => running.to_string(),
            _ => format!("Could not copy the program. ({e})"),
        })?;
    }
    // Batch files want Windows line endings, whatever the source file has.
    let uninstall = UNINSTALL_CMD.replace("\r\n", "\n").replace('\n', "\r\n");
    let _ = std::fs::write(dir.join("Uninstall.cmd"), uninstall);

    // Paths are handed over as environment variables, never pasted into
    // the script text. Shortcuts under the old name are replaced.
    let script = "$ErrorActionPreference='Stop'; $s=New-Object -ComObject WScript.Shell; \
        $dirs=if($env:MA_SHORTCUT_DIR){@($env:MA_SHORTCUT_DIR)}else{@([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('Programs'))}; \
        foreach($d in $dirs){ foreach($o in @('Mawa Ahenawada.lnk','MA Servers.lnk')){ Remove-Item -LiteralPath (Join-Path $d $o) -ErrorAction SilentlyContinue }; \
        $l=$s.CreateShortcut((Join-Path $d 'Spot.lnk')); $l.TargetPath=$env:MA_EXE; \
        $l.WorkingDirectory=$env:MA_DIR; $l.IconLocation=$env:MA_EXE+',0'; \
        $l.Description='Spot: host or join a community'; $l.Save() }";
    let status = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .env("MA_EXE", &target)
        .env("MA_DIR", &dir)
        .creation_flags(0x0800_0000) // no console window
        .status()
        .map_err(|e| format!("The program was copied, but shortcuts could not be created: {e}"))?;
    if !status.success() {
        return Err("The program was copied, but the shortcuts could not be created.".into());
    }
    // The program file under its old names, here and in the old install
    // folder (whose data is kept, as a backup). Windows refuses to delete a
    // running program file, and then it is simply left.
    for folder in std::iter::once(dir.clone()).chain(legacy) {
        for name in OLD_EXE_NAMES {
            let old = folder.join(name);
            if !same_file(&me, &old) {
                let _ = std::fs::remove_file(&old);
            }
        }
        if folder != dir {
            let _ = std::fs::remove_file(folder.join("Uninstall.cmd"));
        }
    }
    Ok(target)
}

#[cfg(not(windows))]
fn install() -> Result<PathBuf, String> {
    Err("Installing is only needed on Windows.".into())
}

// ---- one copy at a time -------------------------------------------------------

/// The wake port last written into a data folder (see `listen_for_wake`).
fn wake_port(data: &Path) -> Option<u16> {
    std::fs::read_to_string(data.join("desktop.port")).ok()?.trim().parse().ok()
}

/// True while something listens on that local port.
fn answers(port: u16) -> bool {
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    std::net::TcpStream::connect_timeout(&addr, Duration::from_millis(400)).is_ok()
}

/// If Spot is already running with this data folder (for example
/// in the tray), ask that copy to show its window instead of starting twice.
/// With an invite code, that copy joins the server (Spot 0.3 and older only
/// show their window).
fn wake_existing(data: &Path, join: Option<&str>) -> bool {
    let Some(port) = wake_port(data) else { return false };
    let ask = |msg: &str| {
        let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
        let Ok(mut c) = std::net::TcpStream::connect_timeout(&addr, Duration::from_millis(400)) else { return false };
        let _ = c.set_read_timeout(Some(Duration::from_millis(800)));
        if c.write_all(format!("{msg}\n").as_bytes()).is_err() {
            return false;
        }
        let mut line = String::new();
        BufReader::new(c).read_line(&mut line).is_ok() && line.trim() == "ma-ok"
    };
    join.is_some_and(|code| ask(&format!("ma-join {code}"))) || ask("ma-show")
}

/// What decides whether Spot looks on the clipboard for an invite.
struct FirstStart {
    /// Started by Install (not by an update).
    just_installed: bool,
    /// This data folder was asked about before.
    asked_before: bool,
    /// Started to join or host something already.
    told_what_to_do: bool,
    /// Already has servers in Recent, or hosts.
    knows_servers: bool,
}

/// Only right after Install, once, and only for a Spot with nothing to do yet.
fn ask_clipboard_invite(f: FirstStart) -> bool {
    f.just_installed && !f.asked_before && !f.told_what_to_do && !f.knows_servers
}

/// The changeable part of an invite link.
fn key_ok(k: &str) -> bool {
    k.len() == internet::INVITE_KEY && k.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Finds a whole invite code ("spot-" and 64 hex digits, or the older
/// "ma-", and the changeable part when there is one) in a code, an invite
/// link or any text, in lower case.
fn invite_in(text: &str) -> Option<String> {
    let lower = text.to_ascii_lowercase();
    let b = lower.as_bytes();
    for prefix in ["spot-", "ma-"] {
        let mut from = 0;
        while let Some(i) = lower[from..].find(prefix).map(|i| from + i) {
            let start = i + prefix.len();
            let hex = b[start..].iter().take_while(|c| c.is_ascii_hexdigit()).count();
            // Not part of a longer word, and exactly 64 digits.
            let clean_start = i == 0 || !b[i - 1].is_ascii_alphanumeric();
            if hex == 64 && clean_start {
                let end = start + 64;
                let key = b[end..].strip_prefix(b"-").map_or(0, |r| r.iter().take_while(|c| c.is_ascii_alphanumeric()).count());
                let key = lower[end..].get(1..1 + key).filter(|k| key_ok(k)).map(|k| format!("-{k}")).unwrap_or_default();
                return Some(format!("spot-{}{key}", &lower[start..end]));
            }
            from = start;
        }
    }
    None
}

/// Returns the port, which Install also uses to tell when this copy has quit.
fn listen_for_wake(data: &Path, proxy: EventLoopProxy<Ev>) -> Option<u16> {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").ok()?;
    let port = listener.local_addr().ok()?.port();
    let _ = std::fs::write(data.join("desktop.port"), port.to_string());
    std::thread::spawn(move || {
        for conn in listener.incoming().flatten() {
            let _ = conn.set_read_timeout(Some(Duration::from_millis(800)));
            let mut line = String::new();
            let mut reader = BufReader::new(conn);
            if reader.read_line(&mut line).is_err() {
                continue;
            }
            let line = line.trim();
            if line == "ma-show" {
                let _ = reader.get_mut().write_all(b"ma-ok\n");
                let _ = proxy.send_event(Ev::Show);
            } else if let Some(code) = line.strip_prefix("ma-join ").and_then(invite_in) {
                let _ = reader.get_mut().write_all(b"ma-ok\n");
                let _ = proxy.send_event(Ev::JoinLink(code));
            }
        }
    });
    Some(port)
}

// ---- moving the data on install -------------------------------------------------

/// Wait (at most 15 s) until the copy that started this one has quit, so
/// its files are closed and its server port is free.
fn wait_for_exit(port: u16) {
    let until = std::time::Instant::now() + Duration::from_secs(15);
    while std::time::Instant::now() < until && answers(port) {
        std::thread::sleep(Duration::from_millis(200));
    }
}

/// After Install: bring the data of the copy that installed this one into
/// this copy's data folder. A folder that already exists is never merged
/// into or overwritten; it is used as it is.
fn migrate(from: &Path, to: &Path) {
    if to.exists() || !from.is_dir() {
        return;
    }
    // Never copy a folder into itself (only possible with unusual --data).
    if let (Ok(f), Some(Ok(p))) = (from.canonicalize(), to.parent().map(Path::canonicalize)) {
        if p.starts_with(&f) {
            return;
        }
    }
    let Some(name) = to.file_name() else { return };
    // Copy beside the target and rename at the end, so an interrupted copy
    // never leaves a half-filled data folder that would then be kept.
    let staging = to.with_file_name(format!("{}.copying", name.to_string_lossy()));
    let _ = std::fs::remove_dir_all(&staging);
    let mut failed = Vec::new();
    // One time budget for files still locked, however many there are.
    let deadline = std::time::Instant::now() + Duration::from_secs(10);
    copy_tree(from, &staging, true, deadline, &mut failed);
    // A virus scanner may briefly hold the fresh files. Giving up here
    // would start with an empty folder and never copy again.
    let renamed = (0..20).any(|i| {
        if i > 0 {
            std::thread::sleep(Duration::from_millis(250));
        }
        std::fs::rename(&staging, to).is_ok()
    });
    if !renamed {
        return;
    }
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(to.join("desktop.log")) {
        let _ = writeln!(f, "{} copied the data from {}", ma_core::util::now_ms(), from.display());
        for path in failed {
            let _ = writeln!(f, "{} could not copy {}", ma_core::util::now_ms(), path.display());
        }
    }
}

fn copy_tree(from: &Path, to: &Path, top: bool, deadline: std::time::Instant, failed: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(from).and_then(|e| std::fs::create_dir_all(to).map(|_| e)) else {
        failed.push(from.to_path_buf());
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        // The old copy's wake port: copied, it would make this copy try to
        // wake a program that has quit. The invite question is the
        // installed copy's own (see main).
        if top && (name == "desktop.port" || name == "invite-checked") {
            continue;
        }
        let (src, dst) = (entry.path(), to.join(&name));
        match entry.file_type() {
            Ok(t) if t.is_dir() => copy_tree(&src, &dst, false, deadline, failed),
            Ok(t) if t.is_file() => {
                // The web view's helper processes can keep files open for a
                // moment after the old copy itself has quit.
                let mut copied = std::fs::copy(&src, &dst).is_ok();
                while !copied && std::time::Instant::now() < deadline {
                    std::thread::sleep(Duration::from_millis(250));
                    copied = std::fs::copy(&src, &dst).is_ok();
                }
                if !copied {
                    failed.push(src);
                }
            }
            _ => {}
        }
    }
}

// ---- installing an update -------------------------------------------------------

/// Run by a downloaded update (`--apply-update`), once the copy that
/// started it has quit: replace the installed program with this file and
/// start it with the same options. If replacing fails, the program that is
/// installed is started as it is, so a host is not left with nothing running.
fn finish_update(data: Option<PathBuf>, host: bool, join: Option<String>, no_start: bool) {
    let Some(target) = install_dir().map(|d| d.join(EXE_NAME)) else { return };
    let result = updater::replace_program(&target);
    if let Some(dir) = &data {
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("desktop.log")) {
            let _ = match &result {
                Ok(()) => writeln!(f, "{} updated to {}", ma_core::util::now_ms(), ma_core::VERSION),
                Err(e) => writeln!(f, "{} the update to {} was not installed: {e}", ma_core::util::now_ms(), ma_core::VERSION),
            };
        }
    }
    if no_start || !target.is_file() {
        return;
    }
    let mut cmd = std::process::Command::new(&target);
    cmd.arg("--after-update");
    if let Some(dir) = &data {
        cmd.arg("--data").arg(dir);
    }
    if host {
        cmd.arg("--host");
    }
    if let Some(addr) = &join {
        cmd.arg("--join").arg(addr);
    }
    let _ = cmd.spawn();
}

// ---- main ---------------------------------------------------------------------

/// The data folder beside the program file, used unless --data is given.
fn default_data_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.join("data")))
        .unwrap_or_else(|| PathBuf::from("data"))
}

fn data_dir(arg: Option<PathBuf>) -> PathBuf {
    let dir = arg.unwrap_or_else(default_data_dir);
    if std::fs::create_dir_all(&dir).is_ok() {
        return dir;
    }
    // The program folder is read-only: fall back to the user's own folder.
    let fallback = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join(APP_NAME)
        .join("data");
    let _ = std::fs::create_dir_all(&fallback);
    fallback
}

fn main() {
    let mut data_arg = None;
    let mut host_now = false;
    let mut join_now: Option<String> = None;
    let mut migrate_from: Option<PathBuf> = None;
    let mut wait_port: Option<u16> = None;
    let (mut apply, mut no_start, mut after_update) = (false, false, false);
    // Started for an invite link (Windows runs "Spot.exe --link <link>").
    // Only the code is taken from it: no other option counts then, so a
    // crafted link cannot add any.
    let all: Vec<String> = std::env::args().skip(1).collect();
    let link_start = all.iter().any(|a| a == "--link" || a.to_ascii_lowercase().starts_with("spot://"));
    let mut args = if link_start {
        join_now = all.iter().find_map(|a| a.to_ascii_lowercase().starts_with("spot://").then(|| invite_in(a)).flatten());
        Vec::new().into_iter()
    } else {
        all.into_iter()
    };
    while let Some(a) = args.next() {
        match a.as_str() {
            "--data" => data_arg = args.next().map(PathBuf::from),
            "--host" => host_now = true,
            "--join" => join_now = args.next(),
            "--install" => std::process::exit(if install().is_ok() { 0 } else { 1 }),
            "--migrate-from" => migrate_from = args.next().map(PathBuf::from),
            "--wait-port" => wait_port = args.next().and_then(|p| p.parse().ok()),
            "--apply-update" => apply = true,
            "--no-start" => no_start = true,
            "--after-update" => after_update = true,
            _ => {}
        }
    }
    // This file is a downloaded update: take the place of the installed
    // program. Nothing else is done from here (its folder is not a place
    // to keep data in).
    if apply {
        if let Some(port) = wait_port {
            wait_for_exit(port);
        }
        return finish_update(data_arg, host_now, join_now, no_start);
    }
    // Started by Install: let the old copy quit (it may still be serving),
    // then take over its data. Before `data_dir`, which creates the folder.
    if let Some(port) = wait_port {
        wait_for_exit(port);
    }
    if let Some(from) = &migrate_from {
        migrate(from, &data_arg.clone().unwrap_or_else(default_data_dir));
    }
    let data = data_dir(data_arg);
    if wake_existing(&data, join_now.as_deref()) {
        return;
    }
    // The installed Spot's first start: the invite link page copied its
    // code before Spot was downloaded (see docs/join). Asked about once per
    // data folder, and only by the installed copy, after "Install" (the
    // downloaded file does not ask, and does not mark it as asked).
    let marker = data.join("invite-checked");
    let mut clipboard_invite = None;
    let installed = is_installed();
    if installed {
        let fresh = Settings::load(&data.join("desktop.json"));
        let ask = ask_clipboard_invite(FirstStart {
            just_installed: migrate_from.is_some() && !after_update,
            asked_before: marker.exists(),
            told_what_to_do: join_now.is_some() || host_now,
            knows_servers: !fresh.recent.is_empty() || fresh.autohost,
        });
        if ask {
            clipboard_invite = clipboard_text().as_deref().and_then(invite_in);
        }
        // Only the installed copy marks it; the downloaded file never does,
        // so Install's copy of its data does not count as asked.
        let _ = std::fs::write(&marker, "");
    }
    register_link_type();

    let mut settings = Settings::load(&data.join("desktop.json"));
    // An update downloaded by an earlier run. With automatic updates on it
    // is installed now, before any window opens: the downloaded copy
    // replaces this program file and starts it again with the same options.
    let can_update = cfg!(windows) && is_installed();
    let update_dir = data.join("update");
    let ready = if can_update { updater::ready_file(&update_dir) } else { None };
    updater::clean(&update_dir, ready.as_ref().map(|r| r.path.as_path()));
    // Tried once per download (`mark_tried`): if the update cannot take
    // over, or is stopped before it starts Spot again, the next start
    // opens Spot as it is and shows "Update ready" instead.
    let apply_now = ready.is_some() && settings.auto_update && !after_update && updater::mark_tried(&update_dir);
    if let (Some(update), true) = (&ready, apply_now) {
        let mut cmd = std::process::Command::new(&update.path);
        cmd.arg("--apply-update").arg("--data").arg(&data);
        if host_now {
            cmd.arg("--host");
        }
        if let Some(addr) = &join_now {
            cmd.arg("--join").arg(addr);
        }
        if cmd.spawn().is_ok() {
            return;
        }
    }

    let rt = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()
        .expect("start runtime");
    let event_loop = EventLoopBuilder::<Ev>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    let wake_port = listen_for_wake(&data, proxy.clone());

    let p = proxy.clone();
    TrayIconEvent::set_event_handler(Some(move |e: TrayIconEvent| {
        let open = matches!(
            e,
            TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. }
                | TrayIconEvent::DoubleClick { button: MouseButton::Left, .. }
        );
        if open {
            let _ = p.send_event(Ev::Show);
        }
    }));
    let p = proxy.clone();
    MenuEvent::set_event_handler(Some(Arc::new(move |e: MenuEvent| {
        let _ = p.send_event(Ev::Menu(e.id.0));
    })));

    // Servers joined before ports were remembered: reserve the port each
    // most likely used (its first choice), so no other server is given it
    // together with that server's saved sign-in.
    let before = settings.ports.len();
    for r in &settings.recent {
        let port = relay_base(&r.addr);
        if !r.addr.starts_with("https://")
            && !settings.ports.contains_key(&r.addr)
            && !settings.ports.values().any(|&p| p == port)
        {
            settings.ports.insert(r.addr.clone(), port);
        }
    }
    if settings.ports.len() != before {
        settings.save(&data.join("desktop.json"));
    }
    let ports = Arc::new(Mutex::new(settings.ports.clone()));
    let ctx = WebContext::new(Some(data.join("webview")));
    let update_proxy = Mutex::new(proxy.clone());
    let updater = updater::Updater::new(update_dir, rt.handle().clone(), can_update, settings.auto_update, ready, move || {
        let _ = update_proxy.lock().unwrap().send_event(Ev::Update);
    });
    updater.start_timer();
    let mut shell = Shell {
        data,
        settings,
        rt,
        proxy,
        ctx,
        win: None,
        tray: None,
        host: None,
        busy: None,
        error: None,
        shared: Arc::new(Mutex::new(Shared::default())),
        relays: Arc::new(Mutex::new(HashMap::new())),
        ports,
        dialer: Arc::new(Dialer::new()),
        online: None,
        wake_port,
        updater,
        prompting: false,
        open_tries: 0,
        host_after_join: false,
        host_quiet: false,
        notify_declined: None,
        restart_declined: None,
        joined: HashMap::new(),
        page_later: HashMap::new(),
        page_check: None,
        release_opened: None,
    };

    event_loop.run(move |event, target, flow| {
        *flow = ControlFlow::Wait;
        match event {
            Event::NewEvents(StartCause::Init) => {
                let menu = Menu::new();
                let _ = menu.append_items(&[
                    &MenuItem::with_id("open", "Open Spot", true, None),
                    &PredefinedMenuItem::separator(),
                    &MenuItem::with_id("quit", "Quit Spot", true, None),
                ]);
                let mut tray = TrayIconBuilder::new()
                    .with_menu(Box::new(menu))
                    .with_menu_on_left_click(false)
                    .with_tooltip(TITLE);
                if let Ok(icon) = tray_icon::Icon::from_rgba(ICON32.to_vec(), 32, 32) {
                    tray = tray.with_icon(icon);
                }
                shell.tray = tray.build().ok();

                shell.show(target);
                if let Some(code) = clipboard_invite.take() {
                    let owner = shell.owner();
                    if confirm(owner, "Join the server from your invite link?\n\nYou opened a Spot invite link before installing Spot. Spot can join that server now.") {
                        join_now = Some(code);
                    }
                }
                let host_too = host_now || shell.settings.autohost;
                if let Some(addr) = join_now.take() {
                    // Your own server starts once the join is done.
                    if host_too {
                        shell.host_after_join = true;
                    }
                    shell.start_join(&addr);
                } else if host_too {
                    shell.start_host();
                } else if let Some(addr) = shell.settings.reopen.clone() {
                    // The server that was open when Spot was last used.
                    shell.start_join(&addr);
                }
            }
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => {
                if shell.close_window() {
                    shell.before_quit();
                    *flow = ControlFlow::Exit;
                }
            }
            Event::UserEvent(ev) => match ev {
                Ev::Show => shell.show(target),
                Ev::JoinLink(code) => {
                    shell.show(target);
                    let at = shell.shared.lock().unwrap().current.clone();
                    let (server, key) = internet::split_key(&code);
                    if let Some(app) = shell.host.clone().filter(|a| a.internet.as_ref().is_some_and(|h| h.code() == server)) {
                        // The link of the server hosted here.
                        let own = app.local_url();
                        if origin_of(&at) != origin_of(&own) {
                            shell.navigate(&format!("{own}/"));
                        }
                    } else if shell.joined.get(origin_of(&at)).is_some_and(|c| *c == server) {
                        // That server is open already; a call in it goes on.
                        // Someone still without an account needs the new link.
                        if let (true, Some((webview, _))) = (key_ok(key), &shell.win) {
                            let _ = webview.evaluate_script(&format!("location.hash='join={key}'"));
                        }
                    } else if shell.busy.is_some() {
                        confirm_ok(shell.owner(), "Spot is busy right now. Open the invite link again in a moment.");
                    } else {
                        // Via the start screen, so "Joining…" and any error show there.
                        shell.navigate(HOME);
                        shell.start_join(&code);
                    }
                }
                Ev::Menu(id) => match id.as_str() {
                    "open" => shell.show(target),
                    "quit" => {
                        shell.before_quit();
                        *flow = ControlFlow::Exit;
                    }
                    _ => {}
                },
                Ev::Ipc { uri, body } => {
                    if let Some(cmd) = body.strip_prefix("win:") {
                        if shell.window_command(cmd) {
                            shell.before_quit();
                            *flow = ControlFlow::Exit;
                        }
                    } else if let Some(cmd) = body.strip_prefix("app:") {
                        if shell.app_command(&uri, cmd) {
                            *flow = ControlFlow::Exit;
                        }
                    } else {
                        shell.on_ipc(&uri, &body);
                    }
                }
                Ev::Hosted(Ok(app)) => {
                    shell.busy = None;
                    let url = format!("{}/", app.local_url());
                    shell.shared.lock().unwrap().trusted = Some(url.clone());
                    if let Some(tray) = &shell.tray {
                        let _ = tray.set_tooltip(Some(format!("{TITLE}: your server is running")));
                    }
                    shell.online = if app.internet.is_some() { None } else { Some(false) };
                    shell.host = Some(app);
                    if !std::mem::take(&mut shell.host_quiet) {
                        shell.navigate(&url);
                    }
                }
                Ev::Hosted(Err(e)) => {
                    shell.host_quiet = false;
                    shell.fail(e);
                }
                Ev::Online(ok) => {
                    shell.online = Some(ok);
                    shell.push_state();
                }
                Ev::Joined(Ok(j)) => {
                    shell.busy = None;
                    if std::mem::take(&mut shell.host_after_join) {
                        shell.start_host_quietly();
                    }
                    shell.joined.insert(origin_of(&j.url).to_string(), j.addr.clone());
                    shell.settings.recent.retain(|r| r.addr != j.addr);
                    shell.settings.recent.insert(0, Recent { addr: j.addr.clone(), name: j.name });
                    shell.settings.recent.truncate(8);
                    shell.settings.reopen = Some(j.addr.clone());
                    shell.save_settings();
                    shell.navigate(&j.url);
                }
                Ev::Joined(Err(e)) => shell.fail(e),
                Ev::Installed(Ok(exe)) => {
                    // Continue in the installed copy. Once this copy has
                    // quit, it takes over this data folder (and the hosting).
                    let mut cmd = std::process::Command::new(&exe);
                    cmd.arg("--migrate-from").arg(migration_source(&shell.data));
                    if let Some(port) = shell.wake_port {
                        cmd.arg("--wait-port").arg(port.to_string());
                    }
                    if shell.host.is_some() {
                        cmd.arg("--host");
                    }
                    match cmd.spawn() {
                        Ok(_) => *flow = ControlFlow::Exit,
                        Err(e) => shell.fail(format!("Installed, but the installed copy could not be started: {e}")),
                    }
                }
                Ev::Installed(Err(e)) => shell.fail(e),
                Ev::Loaded => {
                    shell.push_state();
                    shell.push_update();
                }
                Ev::PortsChanged => shell.save_settings(),
                Ev::Download { id, name, state, page } => shell.push_download(id, &name, state, &page),
                Ev::AskDownload { url, name, page } => shell.ask_download(url, name, page),
                Ev::Update => {
                    // "Update now": the downloaded copy takes over, and
                    // this one quits the same way as Quit in the tray.
                    if shell.on_update() {
                        *flow = ControlFlow::Exit;
                    }
                }
            },
            _ => {}
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{ask_clipboard_invite, can_ask_restart, invite_in, parse_addr, FirstStart, Instant, Target, ASK_GAP};
    use ma_core::internet::split_key;

    #[test]
    fn restart_questions_only_on_the_current_page_and_respect_no() {
        let server = "http://127.0.0.1:22775";
        assert!(can_ask_restart(server, &format!("{server}/chat"), None));
        assert!(!can_ask_restart(server, "", None));
        assert!(!can_ask_restart(server, "http://127.0.0.1:7777/", None));
        assert!(!can_ask_restart(server, server, Some(Instant::now())));
        assert!(can_ask_restart(server, server, Some(Instant::now() - ASK_GAP)));
    }

    #[test]
    fn clipboard_invite_only_right_after_install() {
        let base = FirstStart { just_installed: true, asked_before: false, told_what_to_do: false, knows_servers: false };
        assert!(ask_clipboard_invite(FirstStart { ..base }));
        assert!(!ask_clipboard_invite(FirstStart { just_installed: false, ..base }));
        assert!(!ask_clipboard_invite(FirstStart { asked_before: true, ..base }));
        assert!(!ask_clipboard_invite(FirstStart { told_what_to_do: true, ..base }));
        assert!(!ask_clipboard_invite(FirstStart { knows_servers: true, ..base }));
    }
    const HEX: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    #[test]
    fn finds_codes_in_links_and_text() {
        let code = format!("spot-{HEX}");
        assert_eq!(invite_in(&code), Some(code.clone()));
        assert_eq!(invite_in(&format!("spot://join/{code}")), Some(code.clone()));
        assert_eq!(invite_in(&format!("spot://join/{code}/")), Some(code.clone()));
        assert_eq!(invite_in(&format!("https://kumarjayaranga.github.io/Spot-Call/join/#{code}")), Some(code.clone()));
        assert_eq!(invite_in(&format!("Join me: SPOT-{} !", HEX.to_uppercase())), Some(code.clone()));
        assert_eq!(invite_in(&format!("ma-{HEX}")), Some(code.clone()));
    }

    #[test]
    fn links_with_a_changeable_part() {
        let key = &HEX[..24];
        let code = format!("spot-{HEX}-{key}");
        assert_eq!(invite_in(&format!("https://kumarjayaranga.github.io/Spot-Call/join/#{code}")), Some(code.clone()));
        assert_eq!(invite_in(&format!("spot://join/{}/", code.to_uppercase())), Some(code.clone()));
        // Not whole, or something else after it: the server is still found.
        for text in [format!("spot-{HEX}-{}", &key[..23]), format!("spot-{HEX}-{key}0"), format!("spot-{HEX}-é"), format!("spot-{HEX}-")] {
            assert_eq!(invite_in(&text), Some(format!("spot-{HEX}")), "{text}");
        }
        // The way in from a link that opens Spot, and a pasted link or code.
        let host = format!("spot-{}", "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a");
        for text in [format!("{host}-{key}"), format!("https://kumarjayaranga.github.io/Spot-Call/join/#{host}-{key}"), format!("spot://join/{host}-{key}")] {
            assert!(matches!(parse_addr(&text), Ok((Target::Invite(id), k)) if ma_core::internet::code_of(id) == host && k == key), "{text}");
        }
        assert_eq!(split_key(&code), (&code[..69], key));
        assert_eq!(split_key(&code[..69]), (&code[..69], ""));
        for (text, want) in [(format!("http://192.168.1.5:7777/#join={key}"), key), ("http://192.168.1.5:7777/#join".into(), ""), ("192.168.1.5".into(), ""), ("http://192.168.1.5/#join='x".into(), "")] {
            assert!(matches!(parse_addr(&text), Ok((Target::Http(h), k)) if h == "192.168.1.5:7777" && k == want), "{text}");
        }
    }

    #[test]
    fn rejects_partial_or_glued_codes() {
        assert_eq!(invite_in(&format!("spot-{}", &HEX[..63])), None);
        assert_eq!(invite_in(&format!("spot-{HEX}0")), None);
        assert_eq!(invite_in(&format!("myspot-{HEX}")), None);
        assert_eq!(invite_in("spot-laptop"), None);
        assert_eq!(invite_in(""), None);
    }
}
