//! servers.dat (lista serwerów w Minecrafcie, nieskompresowany NBT): launcher dopisuje / poprawia wpis serwera.
//! Ważne m.in. dla Distant Horizons, który nazywa folder z terenem według nazwy serwera.
use crate::manifest::Server;
use crate::util::*;
use std::path::Path;

#[derive(Clone, Debug, PartialEq)]
enum Nbt {
    /// Typy, których nie zmieniamy – przepisywane bajt w bajt.
    Raw(u8, Vec<u8>),
    Str(Vec<u8>),
    List(u8, Vec<Nbt>),
    Comp(Vec<(Vec<u8>, Nbt)>),
}
impl Nbt {
    fn tag(&self) -> u8 {
        match self {
            Nbt::Raw(t, _) => *t,
            Nbt::Str(_) => 8,
            Nbt::List(..) => 9,
            Nbt::Comp(_) => 10,
        }
    }
}
struct Rd<'a>(&'a [u8]);
impl<'a> Rd<'a> {
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        let r = self.0.get(..n)?;
        self.0 = &self.0[n..];
        Some(r)
    }
    fn str(&mut self) -> Option<Vec<u8>> {
        let n = u16::from_be_bytes(self.take(2)?.try_into().ok()?);
        Some(self.take(n.into())?.to_vec())
    }
    fn payload(&mut self, t: u8, depth: u8) -> Option<Nbt> {
        if depth > 64 {
            return None;
        }
        let arr = |s: &mut Self, w: usize| {
            let n = i32::from_be_bytes(s.0.get(..4)?.try_into().ok()?);
            s.take(4 + usize::try_from(n).ok()?.checked_mul(w)?)
        };
        Some(match t {
            1..=6 => Nbt::Raw(t, self.take([1, 2, 4, 8, 4, 8][usize::from(t) - 1])?.to_vec()),
            7 => Nbt::Raw(t, arr(self, 1)?.to_vec()),
            11 => Nbt::Raw(t, arr(self, 4)?.to_vec()),
            12 => Nbt::Raw(t, arr(self, 8)?.to_vec()),
            8 => Nbt::Str(self.str()?),
            9 => {
                let et = self.take(1)?[0];
                let n = i32::from_be_bytes(self.take(4)?.try_into().ok()?);
                let mut v = vec![];
                for _ in 0..n {
                    v.push(self.payload(et, depth + 1)?);
                }
                Nbt::List(et, v)
            }
            10 => {
                let mut v = vec![];
                loop {
                    let t = self.take(1)?[0];
                    if t == 0 {
                        return Some(Nbt::Comp(v));
                    }
                    v.push((self.str()?, self.payload(t, depth + 1)?));
                }
            }
            _ => return None,
        })
    }
}
fn write(v: &Nbt, o: &mut Vec<u8>) {
    let str = |s: &[u8], o: &mut Vec<u8>| {
        o.extend((s.len() as u16).to_be_bytes());
        o.extend_from_slice(s);
    };
    match v {
        Nbt::Raw(_, b) => o.extend_from_slice(b),
        Nbt::Str(s) => str(s, o),
        Nbt::List(t, l) => {
            o.push(*t);
            o.extend((l.len() as i32).to_be_bytes());
            l.iter().for_each(|x| write(x, o));
        }
        Nbt::Comp(c) => {
            for (n, x) in c {
                o.push(x.tag());
                str(n, o);
                write(x, o);
            }
            o.push(0);
        }
    }
}

/// Dba o to, żeby serwer był na liście pod właściwą nazwą. Zwraca true, jeśli plik został zmieniony.
pub fn ensure_entry(dir: &Path, s: &Server) -> Res<bool> {
    let file = dir.join("servers.dat");
    let ip = format!("{}:{}", s.host, s.port); // dokładnie tak, jak łączy launcher (quickPlay)
    let mut root = vec![];
    if let Ok(b) = std::fs::read(&file) {
        let mut r = Rd(&b);
        let parsed = (|| (r.take(1)? == [10]).then_some(())
            .and_then(|()| r.str())
            .and_then(|_| r.payload(10, 0)))();
        match parsed {
            Some(Nbt::Comp(c)) => root = c,
            _ => return Ok(false), // nieznany format – nie ruszamy listy gracza
        }
    }
    let i = match root.iter().position(|(n, v)| n == b"servers" && matches!(v, Nbt::List(..))) {
        Some(i) => i,
        None => {
            root.retain(|(n, _)| n != b"servers");
            root.push((b"servers".to_vec(), Nbt::List(10, vec![])));
            root.len() - 1
        }
    };
    let Nbt::List(et, items) = &mut root[i].1 else { unreachable!() };
    if *et != 10 {
        *et = 10; // pusta lista bywa zapisana z typem END
        items.clear();
    }
    let same = |a: &[u8]| {
        let a = String::from_utf8_lossy(a).trim().to_lowercase();
        a == ip.to_lowercase() || (s.port == 25565 && a == s.host.to_lowercase())
    };
    let pos = items.iter().position(|e| matches!(e, Nbt::Comp(c) if c.iter().any(|(n, v)| n == b"ip" && matches!(v, Nbt::Str(a) if same(a)))));
    let name = Nbt::Str(s.name.as_bytes().to_vec());
    let entry = match pos {
        Some(p) => {
            let Nbt::Comp(c) = &mut items[p] else { unreachable!() };
            // przy „szybkim dołączeniu” Minecraft zapisuje serwer jako ukryty – wtedy nie ma go na liście
            let hidden = c.iter().any(|(n, _)| n == b"hidden");
            c.retain(|(n, _)| n != b"hidden");
            match c.iter_mut().find(|(n, _)| n == b"name") {
                Some((_, v)) if *v == name && !hidden => return Ok(false),
                Some((_, v)) => *v = name,
                None => c.insert(0, (b"name".to_vec(), name)),
            }
            items.remove(p)
        }
        None => Nbt::Comp(vec![(b"name".to_vec(), name), (b"ip".to_vec(), Nbt::Str(ip.into_bytes()))]),
    };
    items.insert(0, entry); // na górę listy
    let mut out = vec![10, 0, 0];
    write(&Nbt::Comp(root), &mut out);
    write_atomic(&file, &out)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dopisuje_i_odkrywa() {
        let d = std::env::temp_dir().join(format!("melina-nbt-{}", uuid::Uuid::new_v4()));
        let s = |n: &str| Server { name: n.into(), host: "play.x.pl".into(), port: 50094 };
        assert!(ensure_entry(&d, &s("Melina")).unwrap());
        assert!(!ensure_entry(&d, &s("Melina")).unwrap());
        // wpis gracza + ukryty wpis serwera
        let str = |x: &str| Nbt::Str(x.as_bytes().to_vec());
        let own = Nbt::Comp(vec![(b"ip".to_vec(), str("inny")), (b"acceptTextures".to_vec(), Nbt::Raw(1, vec![1]))]);
        let hid = Nbt::Comp(vec![(b"hidden".to_vec(), Nbt::Raw(1, vec![1])), (b"ip".to_vec(), str("PLAY.x.pl:50094")), (b"name".to_vec(), str("Melina"))]);
        let mut b = vec![10, 0, 0];
        write(&Nbt::Comp(vec![(b"servers".to_vec(), Nbt::List(10, vec![own.clone(), hid]))]), &mut b);
        std::fs::write(d.join("servers.dat"), &b).unwrap();
        assert!(ensure_entry(&d, &s("Melina")).unwrap());
        let b = std::fs::read(d.join("servers.dat")).unwrap();
        let Some(Nbt::Comp(r)) = Rd(&b[3..]).payload(10, 0) else { panic!() };
        let Nbt::List(10, l) = &r[0].1 else { panic!() };
        assert_eq!(l.len(), 2);
        assert_eq!(l[1], own);
        assert_eq!(l[0], Nbt::Comp(vec![(b"ip".to_vec(), str("PLAY.x.pl:50094")), (b"name".to_vec(), str("Melina"))]));
        std::fs::write(d.join("servers.dat"), b"smieci").unwrap();
        assert!(!ensure_entry(&d, &s("Melina")).unwrap());
        std::fs::remove_dir_all(d).unwrap();
    }
}
