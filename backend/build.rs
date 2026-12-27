use flate2::{Compression, write::GzEncoder};
use std::{env, fs, io::Write, path::Path};
fn embed(root: &Path, dir: &Path, file: &mut fs::File, out: &Path) {
    for path in fs::read_dir(dir).expect("Run npm ci and npm run build in the project root first") {
        let path = path.unwrap().path();
        assert!(!path.is_symlink());
        if path.is_dir() {
            embed(root, &path, file, out);
            continue;
        }
        let name = path.strip_prefix(root).unwrap().to_str().unwrap();
        let mime = match path
            .extension()
            .and_then(|v| v.to_str())
            .unwrap_or_default()
        {
            "html" => "text/html; charset=utf-8",
            "css" => "text/css; charset=utf-8",
            "js" => "text/javascript; charset=utf-8",
            "png" => "image/png",
            "svg" => "image/svg+xml",
            "webmanifest" => "application/manifest+json",
            "txt" => "text/plain; charset=utf-8",
            _ => panic!("Unexpected asset {name}"),
        };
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
        root.join("index.html").is_file(),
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
