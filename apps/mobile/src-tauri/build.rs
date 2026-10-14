fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("android") {
        // NDK 27 defaults to 4 KiB; Android 17 devices can use 16 KiB pages.
        println!("cargo:rustc-link-arg=-Wl,-z,max-page-size=16384");
    }
    println!("cargo:rerun-if-env-changed=DONTSKB_MOBILE_API_ORIGIN");
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "mobile_config",
            "mobile_read_refresh",
            "mobile_write_refresh",
            "mobile_ready",
            "mobile_background",
            "mobile_open_external",
            "mobile_save_file",
            "mobile_list_shares",
            "mobile_read_share_file",
            "mobile_update_share",
            "mobile_complete_share",
            "mobile_update_status",
            "mobile_check_update",
            "mobile_download_update",
            "mobile_cancel_update",
            "mobile_install_update",
        ]),
    ))
    .expect("Unable to build mobile permissions");
}
