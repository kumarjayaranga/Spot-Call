//! Build step for the Spot program icon, made from assets/icon.png:
//!   - icon.ico        embedded in the Windows .exe (Explorer, shortcuts)
//!   - icon32/64.rgba  used at run time for the tray and the window
//! The files in assets/ are made from the logo artwork; this only copies them.

use std::{env, fs, path::Path};

fn main() {
    let out = env::var("OUT_DIR").expect("OUT_DIR");
    let out = Path::new(&out);
    for name in ["icon32.rgba", "icon64.rgba", "icon.ico"] {
        println!("cargo:rerun-if-changed=assets/{name}");
        fs::copy(Path::new("assets").join(name), out.join(name)).expect("copy icon");
    }
    println!("cargo:rerun-if-changed=build.rs");

    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut res = winresource::WindowsResource::new();
        res.set_icon(&out.join("icon.ico").to_string_lossy());
        res.set("ProductName", "Spot");
        res.set("FileDescription", "Spot");
        res.set("LegalCopyright", "MIT License");
        // The icon is cosmetic: a machine without the Windows SDK still builds.
        if let Err(e) = res.compile() {
            println!("cargo:warning=the program icon was not embedded: {e}");
        }
    }
}
