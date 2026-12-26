//! Szyfrowanie zapisanych tokenów, zgodne z Electron safeStorage na Windowsie.
//!
//! Electron trzyma klucz AES w pliku „Local State” (zaszyfrowany DPAPI), a tokeny jako „v10” + nonce + AES-256-GCM.
//! Używamy tego samego klucza i formatu, więc zapisane konta działają po przejściu z wersji Electron – i z powrotem.
//! Na Linuksie klucz leży w pęku kluczy systemu (Secret Service). Tokenów Electrona z Linuksa nie odczytujemy.
use crate::util::*;
use aes_gcm::{aead::{Aead, KeyInit}, Aes256Gcm, Nonce};
use std::path::{Path, PathBuf};

const PREFIX: &[u8] = b"v10";

pub struct Vault {
    dir: PathBuf,
}

fn random<const N: usize>() -> [u8; N] {
    use aes_gcm::aead::{rand_core::RngCore, OsRng};
    let mut b = [0u8; N];
    OsRng.fill_bytes(&mut b);
    b
}

pub fn seal(key: &[u8], text: &str) -> Option<String> {
    let nonce: [u8; 12] = random();
    let ct = Aes256Gcm::new_from_slice(key).ok()?.encrypt(Nonce::from_slice(&nonce), text.as_bytes()).ok()?;
    Some(b64(&[PREFIX, &nonce, &ct].concat()))
}
pub fn open(key: &[u8], data: &str) -> Option<String> {
    let raw = unb64(data).ok()?;
    let body = raw.strip_prefix(PREFIX)?;
    if body.len() < 12 {
        return None;
    }
    let pt = Aes256Gcm::new_from_slice(key).ok()?.decrypt(Nonce::from_slice(&body[..12]), &body[12..]).ok()?;
    String::from_utf8(pt).ok()
}

impl Vault {
    pub fn new(dir: &Path) -> Self {
        Vault { dir: dir.into() }
    }
    /// (zaszyfrowany tekst, czy zaszyfrowany) – bez dostępnego klucza zapis jawny, tak jak robił Electron.
    pub fn encrypt(&self, text: &str) -> (String, bool) {
        match self.key(true).and_then(|k| seal(&k, text)) {
            Some(s) => (s, true),
            None => (text.into(), false),
        }
    }
    pub fn decrypt(&self, data: &str) -> Option<String> {
        open(&self.key(false)?, data)
    }

    #[cfg(windows)]
    fn key(&self, create: bool) -> Option<Vec<u8>> {
        let file = self.dir.join("Local State");
        let mut state = read_json(&file).filter(|v| v.is_object()).unwrap_or_else(|| serde_json::json!({}));
        if let Some(k) = state["os_crypt"]["encrypted_key"].as_str() {
            let raw = unb64(k).ok()?;
            if let Some(key) = raw.strip_prefix(b"DPAPI").and_then(|b| dpapi(b, false)) {
                return Some(key);
            }
        }
        if !create {
            return None;
        }
        let key: [u8; 32] = random();
        let blob = dpapi(&key, true)?;
        if !state["os_crypt"].is_object() {
            state["os_crypt"] = serde_json::json!({});
        }
        state["os_crypt"]["encrypted_key"] = b64(&[b"DPAPI", blob.as_slice()].concat()).into();
        write_atomic(&file, state.to_string().as_bytes()).ok()?;
        Some(key.to_vec())
    }

    #[cfg(target_os = "linux")]
    fn key(&self, create: bool) -> Option<Vec<u8>> {
        let _ = &self.dir;
        // osobny wątek: biblioteka pęku kluczy sama czeka na D-Bus
        std::thread::spawn(move || {
            let e = keyring::Entry::new("pl.glonft.launcher", "token-key").ok()?;
            match e.get_secret() {
                Ok(k) if k.len() == 32 => Some(k),
                Err(keyring::Error::NoEntry) if create => {
                    let key: [u8; 32] = random();
                    e.set_secret(&key).ok()?;
                    Some(key.to_vec())
                }
                _ => None,
            }
        })
        .join()
        .ok()?
    }

    #[cfg(not(any(windows, target_os = "linux")))]
    fn key(&self, _create: bool) -> Option<Vec<u8>> {
        let _ = &self.dir;
        None
    }
}

#[cfg(windows)]
fn dpapi(data: &[u8], protect: bool) -> Option<Vec<u8>> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB};
    let input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
    let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
    let (n, z) = (std::ptr::null_mut(), std::ptr::null());
    // SAFETY: `input` wskazuje na żywy bufor, a `out` wypełnia system; zwalniamy go zaraz po skopiowaniu.
    unsafe {
        let ok = if protect {
            CryptProtectData(&input, std::ptr::null(), z, z.cast(), z.cast(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
        } else {
            CryptUnprotectData(&input, n, z, z.cast(), z.cast(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
        };
        if ok == 0 || out.pbData.is_null() {
            return None;
        }
        let v = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        LocalFree(out.pbData.cast());
        Some(v)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tam_i_z_powrotem() {
        let k: [u8; 32] = random();
        let s = seal(&k, "żeton").unwrap();
        assert_eq!(open(&k, &s).as_deref(), Some("żeton"));
        assert_eq!(open(&random::<32>(), &s), None);
        assert_eq!(open(&k, "djEw"), None);
    }
    /// CI (Windows): token zaszyfrowany przez prawdziwy Electron safeStorage da się odczytać.
    #[test]
    #[ignore = "wymaga folderu przygotowanego przez scripts/ci/electron-token.js"]
    fn token_z_electrona() {
        let dir = PathBuf::from(std::env::var_os("ELECTRON_USERDATA").expect("ELECTRON_USERDATA"));
        let a = read_json(&dir.join("accounts.json")).unwrap();
        let v = Vault::new(&dir);
        assert_eq!(v.decrypt(a["list"][0]["token"].as_str().unwrap()).as_deref(), Some("token-z-electrona"));
        // i odwrotnie: zapisany przez nas ma odczytać Electron (sprawdza to skrypt CI)
        let (enc, ok) = v.encrypt("token-z-rusta");
        assert!(ok);
        std::fs::write(dir.join("z-rusta.txt"), enc).unwrap();
    }
}
