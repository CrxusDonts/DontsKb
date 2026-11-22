fn main() {
    println!("cargo:rerun-if-env-changed=DONTSKB_DESKTOP_API_ORIGIN");
    println!("cargo:rerun-if-env-changed=DONTSKB_DESKTOP_UPDATE_URL");
    println!("cargo:rerun-if-env-changed=DONTSKB_DESKTOP_RELEASE_REPOSITORY");
    println!("cargo:rerun-if-env-changed=DONTSKB_DESKTOP_UPDATE_PUBLIC_KEY");
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "desktop_config",
            "read_session",
            "write_session",
            "desktop_ready",
            "complete_close",
            "complete_restart",
            "save_file",
            "open_external",
            "check_update",
            "load_workspace",
            "shell_status",
        ]),
    ))
    .expect("Unable to build desktop permissions");
}
