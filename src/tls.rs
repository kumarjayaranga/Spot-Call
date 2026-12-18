//! Self-signed HTTPS. Browsers only allow the microphone on a secure page,
//! so people who join from a browser on another device need this for voice.
//! The certificate is made on first run and kept in the data folder.

use crate::store::Res;
use crate::util;
use axum_server::tls_rustls::RustlsConfig;
use std::net::{Ipv4Addr, SocketAddr};
use std::path::Path;
use std::time::{Duration, SystemTime};

fn names() -> Vec<String> {
    let mut n = vec!["localhost".to_string(), "127.0.0.1".to_string()];
    if let Some(ip) = util::lan_ip() {
        n.push(ip.to_string());
    }
    n
}

fn generate(names: &[String]) -> Res<(String, String)> {
    let mut params = rcgen::CertificateParams::new(names.to_vec())?;
    params
        .distinguished_name
        .push(rcgen::DnType::CommonName, "Spot (self-signed)");
    // Some browsers refuse very long-lived certificates: use 13 months.
    let today = (util::now_ms() / 86_400_000) as i64;
    let (y, m, d) = util::civil_from_days(today - 1);
    params.not_before = rcgen::date_time_ymd(y, m, d);
    let (y, m, d) = util::civil_from_days(today + 396);
    params.not_after = rcgen::date_time_ymd(y, m, d);
    let key = rcgen::KeyPair::generate()?;
    let cert = params.self_signed(&key)?;
    Ok((cert.pem(), key.serialize_pem()))
}

fn load_or_create(dir: &Path) -> Res<(String, String)> {
    let cert_path = dir.join("tls-cert.pem");
    let key_path = dir.join("tls-key.pem");
    let names_path = dir.join("tls-names.txt");
    let wanted = names();

    let fresh = std::fs::metadata(&cert_path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| SystemTime::now().duration_since(t).ok())
        .map(|age| age < Duration::from_secs(300 * 86_400))
        .unwrap_or(false);
    let same_names = std::fs::read_to_string(&names_path)
        .map(|s| s.trim() == wanted.join(","))
        .unwrap_or(false);

    if fresh && same_names {
        if let (Ok(c), Ok(k)) = (std::fs::read_to_string(&cert_path), std::fs::read_to_string(&key_path)) {
            return Ok((c, k));
        }
    }
    let (cert, key) = generate(&wanted)?;
    std::fs::write(&cert_path, &cert)?;
    std::fs::write(&key_path, &key)?;
    std::fs::write(&names_path, wanted.join(","))?;
    Ok((cert, key))
}

pub async fn listener(data_dir: &Path, port: u16) -> Res<(std::net::TcpListener, RustlsConfig)> {
    let (cert, key) = load_or_create(data_dir)?;
    let config = RustlsConfig::from_pem(cert.into_bytes(), key.into_bytes()).await?;
    let l = std::net::TcpListener::bind(SocketAddr::new(Ipv4Addr::UNSPECIFIED.into(), port))
        .map_err(|e| format!("port {port} is not available: {e}"))?;
    l.set_nonblocking(true)?;
    Ok((l, config))
}
