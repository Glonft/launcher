fn main() {
    // jedna wersja dla całego projektu: package.json
    let pkg: serde_json::Value = serde_json::from_str(&std::fs::read_to_string("../package.json").expect("package.json")).expect("package.json");
    println!("cargo:rustc-env=LAUNCHER_VERSION={}", pkg["version"].as_str().expect("version"));
    for f in ["../package.json", "../config.json", "../CHANGELOG.md", "src/bridge.js"] {
        println!("cargo:rerun-if-changed={f}");
    }
    // klucz MineSkin z sekretu repo (wkompilowany tak samo, jak wcześniej secrets.json w paczce Electrona)
    println!("cargo:rerun-if-env-changed=MINESKIN_KEY");
    tauri_build::build()
}
