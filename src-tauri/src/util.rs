//! Drobne pomocniki: wartości JSON traktowane tak jak w JavaScripcie (pliki graczy pisał Electron), ścieżki, sumy.
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{Map, Value};
use sha1::Digest;
use std::io::Read;
use std::path::{Component, Path, PathBuf};

pub type Res<T> = Result<T, String>;
pub type Obj = Map<String, Value>;

/// Błąd z dowolnego typu, który da się wypisać.
pub fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

/// `Number(v)` z JS (undefined / obiekt → NaN).
pub fn num(v: &Value) -> f64 {
    match v {
        Value::Number(n) => n.as_f64().unwrap_or(f64::NAN),
        Value::Bool(b) => f64::from(u8::from(*b)),
        Value::String(s) if s.trim().is_empty() => 0.0,
        Value::String(s) => s.trim().parse().unwrap_or(f64::NAN),
        _ => f64::NAN,
    }
}
/// `Number(v) || d`
pub fn num_or(v: &Value, d: f64) -> f64 {
    let n = num(v);
    if n.is_nan() || n == 0.0 { d } else { n }
}
pub fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}
/// `String(v)`, a dla braku wartości pusty napis.
pub fn text(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }
}
/// Liczba bez „.0”, gdy jest całkowita (tak zapisuje ją JS).
pub fn jnum(n: f64) -> Value {
    if n.fract() == 0.0 && n.abs() < 9e15 { Value::from(n as i64) } else { Value::from(n) }
}
pub fn take(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}
pub fn arr(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or(&[])
}

pub fn read_json(p: &Path) -> Option<Value> {
    serde_json::from_slice(&std::fs::read(p).ok()?).ok()
}
/// Zapis przez plik tymczasowy – zabity w połowie launcher nie zostawi uciętego pliku.
pub fn write_atomic(p: &Path, data: &[u8]) -> Res<()> {
    if let Some(d) = p.parent() {
        std::fs::create_dir_all(d).map_err(es)?;
    }
    let mut tmp = p.as_os_str().to_owned();
    tmp.push(".tmp");
    let tmp = PathBuf::from(tmp);
    std::fs::write(&tmp, data).map_err(es)?;
    std::fs::rename(&tmp, p).map_err(es)
}

pub fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}
pub fn sha1_hex(b: &[u8]) -> String {
    hex(&sha1::Sha1::digest(b))
}
fn hash_file<D: Digest>(p: &Path) -> std::io::Result<String> {
    let mut f = std::fs::File::open(p)?;
    let mut h = D::new();
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            return Ok(hex(&h.finalize()));
        }
        h.update(&buf[..n]);
    }
}
pub fn sha1_file(p: &Path) -> Res<String> {
    hash_file::<sha1::Sha1>(p).map_err(es)
}
pub fn sha256_hex(b: &[u8]) -> String {
    use sha2::Digest;
    sha2::Sha256::digest(b).iter().map(|x| format!("{x:02x}")).collect()
}
pub fn sha256_file(p: &Path) -> Res<String> {
    hash_file::<sha2::Sha256>(p).map_err(es)
}
pub fn sha512_file(p: &Path) -> Res<String> {
    hash_file::<sha2::Sha512>(p).map_err(es)
}
pub fn is_sha1(s: &str) -> bool {
    s.len() == 40 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

pub fn b64(b: &[u8]) -> String {
    STANDARD.encode(b)
}
pub fn unb64(s: &str) -> Res<Vec<u8>> {
    STANDARD.decode(s.trim()).map_err(es)
}
pub fn data_url(mime: &str, b: &[u8]) -> String {
    format!("data:{mime};base64,{}", b64(b))
}

/// `path.resolve`: ścieżka bezwzględna bez `.` i `..`, bez sprawdzania dysku.
pub fn resolve(p: &Path) -> PathBuf {
    let abs = if p.is_absolute() { p.to_path_buf() } else { std::env::current_dir().unwrap_or_default().join(p) };
    let mut out = PathBuf::new();
    for c in abs.components() {
        match c {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            c => out.push(c),
        }
    }
    out
}
fn norm(p: &Path) -> PathBuf {
    let r = resolve(p);
    // Windows nie rozróżnia wielkości liter w ścieżkach
    if cfg!(windows) { PathBuf::from(r.to_string_lossy().to_lowercase()) } else { r }
}
pub fn same_path(a: &Path, b: &Path) -> bool {
    norm(a) == norm(b)
}
/// Czy `child` leży wewnątrz `parent` (lub jest nim).
pub fn is_inside(child: &Path, parent: &Path) -> bool {
    norm(child).starts_with(norm(parent))
}
/// Ścieżka z manifestu względem folderu gry; nie może z niego wyjść.
pub fn safe_join(base: &Path, rel: &str) -> Res<PathBuf> {
    let base = resolve(base);
    let abs = resolve(&base.join(rel));
    if rel.is_empty() || abs == base || !abs.starts_with(&base) || (cfg!(windows) && rel.contains(':')) {
        return Err(format!("Niedozwolona ścieżka w manifeście: {rel}"));
    }
    Ok(abs)
}
pub fn base_name(p: &str) -> &str {
    p.rsplit(['/', '\\']).next().unwrap_or(p)
}
pub fn file_name(p: &Path) -> String {
    p.file_name().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default()
}
pub fn is_empty_dir(d: &Path) -> bool {
    std::fs::read_dir(d).map(|mut i| i.next().is_none()).unwrap_or(true)
}
pub fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// "0.10.2" > "0.9.9" (z opcjonalnym „v”)
pub fn cmp_version(a: &str, b: &str) -> std::cmp::Ordering {
    let p = |s: &str| {
        let mut v: Vec<u64> = s.trim_start_matches('v').split('.')
            .map(|x| x.chars().take_while(char::is_ascii_digit).collect::<String>().parse().unwrap_or(0)).collect();
        v.resize(v.len().max(4), 0);
        v
    };
    p(a).cmp(&p(b))
}
pub fn newer(a: &str, b: &str) -> bool {
    cmp_version(a, b).is_gt()
}

/// Praca na dysku poza wątkami sieci i okna.
pub async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Res<T> {
    tokio::task::spawn_blocking(f).await.map_err(es)
}

#[macro_export]
macro_rules! re {
    ($s:expr) => {{
        static R: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
        R.get_or_init(|| regex::Regex::new($s).unwrap())
    }};
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn wersje() {
        assert!(newer("0.10.2", "0.9.9"));
        assert!(!newer("0.13.0", "0.13.0"));
        assert!(newer("v1.0.0", "0.99.0"));
    }
    #[test]
    fn sciezki() {
        let b = std::env::temp_dir().join("gra");
        assert!(safe_join(&b, "mods/a.jar").unwrap().ends_with("a.jar"));
        for bad in ["../x", "mods/../../x", "", "."] {
            assert!(safe_join(&b, bad).is_err(), "{bad}");
        }
        #[cfg(unix)]
        assert!(safe_join(&b, "/etc/passwd").is_err());
        assert!(is_inside(&b.join("a"), &b) && is_inside(&b, &b) && !is_inside(&std::env::temp_dir().join("gra2"), &b));
    }
}
