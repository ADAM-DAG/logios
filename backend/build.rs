use flate2::{Compression, write::GzEncoder};
use std::{env, fs, io::Write, path::Path};
// A stale local dist/ must not turn a private document into a public URL.
fn asset_type(name: &str) -> &'static str {
    match name {
        "index.html" => "text/html; charset=utf-8",
        "push-worker.js" => "text/javascript; charset=utf-8",
        "logios-180.png" | "logios-192.png" | "logios-512.png" => "image/png",
        "icon.svg" => "image/svg+xml",
        "manifest.webmanifest" => "application/manifest+json",
        "license.txt" | "notice.txt" | "third-party.txt" | "dependencies.txt" => {
            "text/plain; charset=utf-8"
        }
        _ => {
            let (stem, ext) = name
                .strip_prefix("assets/")
                .and_then(|n| n.rsplit_once('.'))
                .expect("Unexpected dashboard file");
            let valid = |b: u8| b.is_ascii_alphanumeric() || b == b'_' || b == b'-';
            // Vite uses an eight-character URL-safe suffix, which may contain a hyphen.
            assert!(
                stem.len() >= 10
                    && stem.as_bytes()[stem.len() - 9] == b'-'
                    && !stem.starts_with('.')
                    && stem.bytes().all(|b| valid(b) || b == b'.')
                    && stem.bytes().rev().take(8).all(valid),
                "Unexpected dashboard asset"
            );
            match ext {
                "js" => "text/javascript; charset=utf-8",
                "css" => "text/css; charset=utf-8",
                _ => panic!("Unexpected dashboard file type"),
            }
        }
    }
}

fn embed(root: &Path, dir: &Path, file: &mut fs::File, out: &Path) {
    for path in fs::read_dir(dir).expect("Run npm ci and npm run build in the project root first") {
        let path = path.unwrap().path();
        assert!(!path.is_symlink(), "Unexpected dashboard symlink");
        if path.is_dir() {
            assert_eq!(path, root.join("assets"), "Unexpected dashboard directory");
            embed(root, &path, file, out);
            continue;
        }
        let name = path.strip_prefix(root).unwrap().to_str().unwrap();
        assert!(path.is_file(), "Expected a regular dashboard file");
        let mime = asset_type(name);
        let dest = out.join(format!("{name}.gz"));
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        let data = fs::read(&path).unwrap();
        let mut enc = GzEncoder::new(fs::File::create(&dest).unwrap(), Compression::best());
        enc.write_all(&data).unwrap();
        enc.finish().unwrap();
        let url = format!("/{name}");
        writeln!(
            file,
            "{url:?} => Some(({mime:?},include_bytes!({dest:?}))),"
        )
        .unwrap();
    }
}
fn main() {
    println!("cargo:rerun-if-env-changed=LOGIOS_WEB_DIR");
    let dir = env::var("LOGIOS_WEB_DIR").unwrap_or_else(|_| "../dist".into());
    let root = Path::new(&dir);
    assert!(
        !root.is_symlink() && root.join("index.html").is_file(),
        "Build the frontend with npm run build"
    );
    println!("cargo:rerun-if-changed={dir}");
    let out = env::var("OUT_DIR").unwrap();
    let out = Path::new(&out);
    let mut file = fs::File::create(out.join("assets.rs")).unwrap();
    writeln!(
        file,
        "fn asset(path:&str)->Option<(&'static str,&'static [u8])>{{ match path {{"
    )
    .unwrap();
    embed(root, root, &mut file, out);
    writeln!(file, "_=> None }} }}").unwrap();
}
