use super::*;
use resvg::{tiny_skia, usvg};
fn size(s: &str) -> Result<(usize, usize)> {
    match s {
        "small" => Ok((170, 170)),
        "medium" => Ok((364, 170)),
        "large" => Ok((364, 382)),
        _ => fail(400, "Unknown size"),
    }
}
fn valid(id: &str) -> bool {
    id != "constructor" && matches_re("^[a-z0-9][a-z0-9-]{0,39}$", id)
}
fn board(d: &V) -> V {
    let list = vals(&d["widgets"])
        .cloned()
        .map(|mut w| {
            remove(&mut w, "html");
            w
        })
        .collect::<Vec<_>>();
    json!({
        "widgets": list,
        "home": arr(&d["layout"]),
        "sizes": ["small","medium","large"],
        "background": {"dark":"#1c1c1e","light":"#ffffff"},
    })
}
struct Block {
    tag: String,
    text: String,
    color: String,
}
fn blocks(html: &str) -> Result<Vec<Block>> {
    ensure!(!html.trim().is_empty() && html.len() <= 64000 && html.chars().count() <= 16000);
    if !matches_re("<[a-zA-Z]", html) {
        return Ok(html
            .lines()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .take(32)
            .map(|s| Block {
                tag: "p".into(),
                text: cut(s, 320),
                color: String::new(),
            })
            .collect());
    }
    fn walk(node: &tl::Node, parser: &tl::Parser, out: &mut Vec<Block>, depth: usize) {
        if depth > 32 || out.len() >= 32 {
            return;
        }
        match node {
            tl::Node::Raw(raw) => {
                let s = raw.as_utf8_str();
                let t = html_escape::decode_html_entities(&s)
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ");
                if !t.is_empty() {
                    out.push(Block {
                        tag: "p".into(),
                        text: cut(&t, 320),
                        color: String::new(),
                    })
                }
            }
            tl::Node::Tag(tag) => {
                let name = tag.name().as_utf8_str().to_lowercase();
                if !matches!(
                    name.as_str(),
                    "div"
                        | "article"
                        | "section"
                        | "p"
                        | "h1"
                        | "h2"
                        | "h3"
                        | "strong"
                        | "b"
                        | "span"
                        | "small"
                        | "li"
                        | "ol"
                        | "ul"
                        | "body"
                        | "html"
                        | "header"
                        | "main"
                ) {
                    return;
                }
                let start = out.len();
                for child in tag.children().top().iter() {
                    if let Some(n) = child.get(parser) {
                        walk(n, parser, out, depth + 1)
                    }
                }
                for b in &mut out[start..] {
                    if matches!(
                        name.as_str(),
                        "strong" | "b" | "h1" | "h2" | "h3" | "small" | "li"
                    ) {
                        b.tag = name.clone()
                    }
                    if let Some(Some(c)) = tag.attributes().get("data-color")
                        && matches_re("^#[a-fA-F0-9]{6}$", &c.as_utf8_str())
                    {
                        b.color = c.as_utf8_str().to_string()
                    }
                }
            }
            _ => {}
        }
    }
    let dom = tl::parse(html, tl::ParserOptions::default())
        .map_err(|_| Problem(400, "Invalid text".into()))?;
    let mut out = vec![];
    for node in dom.children() {
        if let Some(n) = node.get(dom.parser()) {
            walk(n, dom.parser(), &mut out, 0)
        }
    }
    ensure!(!out.is_empty());
    Ok(out)
}
fn drawing(html: &str, family: &str, scheme: &str) -> Result<String> {
    let (w, h) = size(family)?;
    let light = scheme == "light";
    let bg = if light { "#ffffff" } else { "#1c1c1e" };
    let mut svg = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}"><rect width="100%" height="100%" fill="{bg}"/>"#
    );
    let mut y = 14;
    for b in blocks(html)? {
        let big = b.tag == "h1";
        let bold = big || matches!(b.tag.as_str(), "h2" | "h3" | "strong" | "b");
        let weight = if bold { 700 } else { 400 };
        let font = if big {
            if w == 170 { 21 } else { 28 }
        } else if bold {
            17
        } else if b.tag == "small" {
            11
        } else {
            14
        };
        let color = if !b.color.is_empty() {
            &b.color
        } else {
            match (b.tag.as_str(), light) {
                ("small", true) => "#666666",
                ("small", false) => "#bbbbbb",
                (_, true) => "#181818",
                _ => "#f5f5f5",
            }
        };
        let count = (w - 32) * 100 / (font * if bold { 67 } else { 60 });
        let line = if b.tag == "li" {
            "• ".to_owned() + &b.text
        } else {
            b.text
        };
        let mut rest = line.as_str();
        while !rest.is_empty() && y + font < h - 8 {
            let mut end = rest.char_indices().nth(count).map_or(rest.len(), |x| x.0);
            if end < rest.len()
                && let Some(i) = rest[..end].rfind(' ')
                && i > 0
            {
                end = i
            }
            y += font;
            let text = html_escape::encode_text(&rest[..end]);
            svg.push_str(&format!(r#"<text x="16" y="{y}" font-family="DejaVu Sans" font-weight="{weight}" font-size="{font}" fill="{color}">{text}</text>"#));
            y += 4;
            rest = rest[end..].trim_start();
        }
        y += 5
    }
    Ok(svg + "</svg>")
}
fn render(svg: String) -> Result<Vec<u8>> {
    static OPT: LazyLock<usvg::Options> = LazyLock::new(|| {
        let mut opt = usvg::Options::default();
        for font in [
            include_bytes!("../../node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf").as_slice(),
            include_bytes!("../../node_modules/dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf")
                .as_slice(),
        ] {
            opt.fontdb_mut().load_font_data(font.to_vec())
        }
        opt
    });
    let tree = usvg::Tree::from_str(&svg, &OPT)?;
    let s = tree.size().to_int_size();
    let mut map = tiny_skia::Pixmap::new(3 * s.width(), 3 * s.height()).context("size")?;
    resvg::render(
        &tree,
        tiny_skia::Transform::from_scale(3., 3.),
        &mut map.as_mut(),
    );
    Ok(map.encode_png()?)
}
async fn png(a: &App, svg: String) -> Result<Response> {
    let _permit = a.images.acquire().await?;
    let data = tokio::task::spawn_blocking(move || render(svg)).await??;
    Ok(([(hdr::CONTENT_TYPE, "image/png")], data).into_response())
}
fn put(d: &mut V, id: &str, title: &str, html: &str, family: &str) -> Result<()> {
    ensure!(valid(id));
    size(family)?;
    blocks(html)?;
    let prior = &d["widgets"][id];
    ensure!(!prior.is_null() || vals(&d["widgets"]).count() < 40);
    let at = now();
    let title = if title.is_empty() { id } else { title };
    let created = prior["createdAt"].as_i64().unwrap_or(at);
    d["widgets"][id] = json!({
        "id": id,
        "title": cut(title.trim(),60),
        "html": html,
        "size": family,
        "ready": true,
        "version": uid(),
        "createdAt": created,
        "updatedAt": at,
    });
    let mut items = arr(&d["layout"]).to_vec();
    if let Some(w) = items.iter_mut().find(|w| w["id"] == id) {
        w["size"] = json!(family)
    } else {
        items.push(json!({"id":id,"size":family}))
    }
    d["layout"] = json!(items);
    Ok(())
}
pub async fn api(a: &App, i: &Input, p: &[&str]) -> Result<Response> {
    let v = &i.data;
    let family = field(v, "size", "medium");
    let html = st(&v["html"]);
    match (i.method.as_str(), p) {
        ("GET", ["widgets"]) => return reply(board(&a.data())),
        ("POST", ["widgets", "preview"]) => {
            return png(a, drawing(html, st(&v["size"]), st(&v["scheme"]))?).await;
        }
        ("GET", ["widgets", id, format]) => {
            let d = a.data();
            let w = &d["widgets"][*id];
            if !valid(id) || w.is_null() {
                return missing();
            }
            if *format == "source" {
                return reply(w.clone());
            }
            let family = if i.q("family").is_empty() {
                "medium"
            } else {
                i.q("family")
            };
            let svg = drawing(st(&w["html"]), family, i.q("scheme"))?;
            return match *format{"image"=>png(a,svg).await,
 "page"=>Ok(([(hdr::CONTENT_SECURITY_POLICY,"default-src 'none'; style-src 'unsafe-inline'; sandbox"),(hdr::CONTENT_TYPE,"text/html; charset=utf-8")],
 format!(r#"<!doctype html><meta name="viewport" content="width=device-width"><style>body{{margin:0}}svg{{display:block;width:100%;height:auto}}</style>{svg}"#)).into_response()),_=>missing()};
        }
        ("PUT", ["widgets", id]) => a.edit(|d| put(d, id, st(&v["title"]), html, family))?,
        ("DELETE", ["widgets", id]) => a.edit(|d| {
            if !valid(id) || d["widgets"][*id].is_null() {
                return missing();
            }
            remove(&mut d["widgets"], id);
            if let Some(l) = d["layout"].as_array_mut() {
                l.retain(|w| w["id"] != *id)
            }
            Ok(())
        })?,
        ("PUT", ["home", "widgets"]) => a.edit(|d| {
            let items = v["items"].as_array().context("items")?;
            let mut set = HashSet::new();
            ensure!(items.len() <= 40);
            let mut layout = vec![];
            for w in items {
                let id = st(&w["id"]);
                let family = st(&w["size"]);
                size(family)?;
                ensure!(valid(id) && set.insert(id) && d["widgets"][id].is_object());
                layout.push(json!({"id":id,"size":family}))
            }
            d["layout"] = json!(layout);
            Ok(())
        })?,
        ("POST", ["widgets", "ask"]) => {
            size(family)?;
            let text = st(&v["text"]);
            ensure!(!text.trim().is_empty());
            let id = st(&v["widget"]);
            let prior = a.data()["widgets"][id].clone();
            ensure!(id.is_empty() || valid(id) && prior.is_object());
            let prompt = format!(
                "Create a compact static widget. Return only simple HTML, using h1, small and p. No code fences, scripts, links or CSS. Up to 40 words. Never invent live data. Existing content: {}\nRequest: {text}",
                st(&prior["html"])
            );
            let id = if id.is_empty() { uid() } else { id.to_owned() };
            let family = family.to_owned();
            let app = a.clone();
            chat::run(a, st(&v["id"]), false, move |_| async move {
                let raw = chat::complete(
                    &app,
                    &prompt,
                    Some(&format!("widget-{}", uid())),
                    &[],
                    None,
                    None,
                )
                .await?;
                let html = raw
                    .trim()
                    .trim_start_matches("\x60\x60\x60html")
                    .trim_matches('\x60')
                    .trim();
                let title = blocks(html)?.remove(0).text;
                app.edit(|d| {
                    ensure!(d["widgets"][&id] == prior);
                    put(d, &id, &title, html, &family)
                })?;
                push::widgets(app);
                Ok("Widget saved to Home.".into())
            })?;
            return ok();
        }
        _ => return missing(),
    }
    push::widgets(a.clone());
    reply(board(&a.data()))
}
