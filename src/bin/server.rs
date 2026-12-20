//! Console server. No window, smallest memory use.
//!
//!   spot-server [--port 7777] [--https-port 7443 | --no-https]
//!             [--data ./data] [--max-upload-mb 25] [--ice url,url | --no-ice]
//!             [--internet]   people on other networks can join with an invite link
//!             [--no-browsers]   ...but only in the Spot program, not in a web browser

use ma_core::Config;
use std::path::PathBuf;

fn parse_args() -> Result<Config, String> {
    let mut cfg = Config::default();
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        let mut value = |what: &str| args.next().ok_or(format!("{a} needs {what}"));
        match a.as_str() {
            "--port" => cfg.port = value("a port number")?.parse().map_err(|_| "bad --port")?,
            "--https-port" => {
                cfg.https_port = Some(value("a port number")?.parse().map_err(|_| "bad --https-port")?)
            }
            "--no-https" => cfg.https_port = None,
            "--internet" => cfg.internet = true,
            "--no-browsers" => cfg.browsers = false,
            "--data" => cfg.data_dir = PathBuf::from(value("a folder")?),
            "--max-upload-mb" => {
                cfg.max_upload_mb = value("a number")?.parse().map_err(|_| "bad --max-upload-mb")?
            }
            "--ice" => {
                cfg.ice = value("a list of URLs")?.split(',').map(|s| s.trim().to_string()).collect()
            }
            "--no-ice" => cfg.ice.clear(),
            "--web" => cfg.web_dir = Some(PathBuf::from(value("a folder")?)),
            "--help" | "-h" => {
                println!(
                    "Spot {}\n\nUsage: spot-server [--port 7777] [--https-port 7443 | --no-https]\n                 [--data ./data] [--max-upload-mb 25] [--ice url,url | --no-ice]\n                 [--internet [--no-browsers]]\n\n--internet lets people on other networks join with an invite link, in Spot\nor in a web browser (through Cloudflare). --no-browsers turns the latter off.",
                    ma_core::VERSION
                );
                std::process::exit(0);
            }
            other => return Err(format!("unknown option {other} (try --help)")),
        }
    }
    Ok(cfg)
}

// Two worker threads are plenty for a community server and keep memory low.
#[tokio::main(flavor = "multi_thread", worker_threads = 2)]
async fn main() {
    let cfg = match parse_args() {
        Ok(c) => c,
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(2);
        }
    };
    let app = match ma_core::start(cfg).await {
        Ok(a) => a,
        Err(e) => {
            eprintln!("Could not start: {e}");
            std::process::exit(1);
        }
    };

    println!();
    println!("  Spot {}", ma_core::VERSION);
    println!("  ------------------------------------------------");
    println!("  On this PC        {}", app.local_url());
    if let Some(url) = app.lan_url() {
        println!("  On your network   {url}");
        if app.https_on {
            if let (Some(ip), Some(p)) = (ma_core::util::lan_ip(), app.cfg.https_port) {
                println!("  With voice (HTTPS) https://{ip}:{p}{}", app.join_part());
            }
        }
    }
    if let Some(code) = app.invite() {
        println!("  From anywhere     https://kumarjayaranga.github.io/Spot-Call/join/#{code}");
    }
    println!("  Data folder       {}", app.cfg.data_dir.display());
    println!();
    if app.users.read().unwrap().is_empty() {
        // Only this PC may create the first (owner) account.
        println!("  No accounts yet. Create the owner account on this PC at {}", app.local_url());
        println!("  first; until then nobody else can sign up.");
    }
    if app.join_part().is_empty() {
        println!("  Anyone who can open the address can create an account.");
    } else {
        println!("  New people need the whole address or link above to create an account.");
    }
    println!("  The first account, made on this PC, becomes the owner.");
    println!("  Press Ctrl+C to stop.");
    println!();

    let _ = tokio::signal::ctrl_c().await;
    println!("Stopping.");
}
