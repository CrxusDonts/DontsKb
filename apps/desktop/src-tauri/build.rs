fn main() {
    println!("cargo:rerun-if-env-changed=DONTSKB_DESKTOP_API_ORIGIN");
    println!("cargo:rerun-if-env-changed=DONTSKB_DESKTOP_UPDATE_URL");
    println!("cargo:rerun-if-env-changed=DONTSKB_DESKTOP_UPDATE_PUBLIC_KEY");
    tauri_build::build()
}
