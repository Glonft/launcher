//! CHANGELOG.md (wkompilowany) → [{ version, date, items }], najnowsze pierwsze.
use crate::ctx::cfg_str;
use crate::re;
use crate::util::newer;
use serde_json::{json, Value};

/// Starsze wpisy wymieniają serwer dawną nazwą.
const LEGACY_NAME: &str = "MelinaSMP";

pub fn entries() -> Vec<Value> {
    parse(&include_str!("../../CHANGELOG.md").replace(LEGACY_NAME, cfg_str("appName")))
}
fn parse(t: &str) -> Vec<Value> {
    let t = t.replace("\r\n", "\n");
    let t = re!(r"(?s)<!--.*?-->").replace_all(&t, "");
    re!(r"(?m)^## +").split(&t).skip(1).filter_map(|c| {
        let (head, rest) = c.split_once('\n').unwrap_or((c, ""));
        let m = re!(r"^v?(\d+\.\d+\.\d+)\s*(?:[-–—]\s*(.*))?$").captures(head)?;
        let items: Vec<&str> = rest.lines().filter_map(|l| l.trim().strip_prefix("- ")).map(str::trim).collect();
        Some(json!({ "version": &m[1], "date": m.get(2).map_or("", |d| d.as_str().trim()), "items": items }))
    }).collect()
}
/// Wpisy nowsze niż `since` i nie nowsze niż `current`.
pub fn between(since: &str, current: &str) -> Vec<Value> {
    entries().into_iter().filter(|e| {
        let v = e["version"].as_str().unwrap_or("");
        newer(v, since) && !newer(v, current)
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parsuje() {
        let e = parse("# x\n<!--\n## 9.9.9\n- nie\n-->\n## 0.2.0 – 01.02.2026\n- a\n- b\n## 0.1.0\n- c\n## bez wersji\n");
        assert_eq!(e, vec![json!({"version":"0.2.0","date":"01.02.2026","items":["a","b"]}), json!({"version":"0.1.0","date":"","items":["c"]})]);
        assert!(entries().len() > 5);
    }
}
