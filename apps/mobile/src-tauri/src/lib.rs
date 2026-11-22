use serde::Serialize;
mod bridge;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MobileConfig {
    bridge_version: u32,
    api_origin: String,
    version: String,
    allow_local_http: bool,
}

#[tauri::command]
fn mobile_config(app: tauri::AppHandle) -> Result<MobileConfig, String> {
    Ok(MobileConfig {
        bridge_version: 1,
        api_origin: configured_origin()?,
        version: app
            .config()
            .version
            .clone()
            .unwrap_or_else(|| env!("CARGO_PKG_VERSION").to_owned()),
        allow_local_http: cfg!(debug_assertions),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_credentials_paths_and_remote_cleartext_in_server_config() {
        assert!(validate_origin("https://kb.example.test").is_ok());
        for value in [
            "https://owner:secret@kb.test",
            "https://kb.test/path",
            "https://kb.test?token=bad",
            "http://kb.test",
            "http://127.0.0.1:8081",
        ] {
            assert!(validate_origin(value).is_err());
        }
    }

    #[test]
    fn session_payload_is_bounded_origin_scoped_and_rejects_legacy_credentials() {
        let valid = r#"{"protocol":"opaque-bearer-v1","origin":"https://kb.test","token":"synthetic","expiresAt":"2099-01-01T00:00:00Z","sessionId":"boundary","user":{"id":"alice","username":"alice"}}"#;
        assert!(validate_session(valid, "https://kb.test").is_ok());
        assert!(validate_session(valid, "https://other.test").is_err());
        assert!(validate_session(r#"{"refreshToken":"old","refreshExpiresAt":"2099"}"#, "https://kb.test").is_err());
        assert!(validate_session(&"x".repeat(16385), "https://kb.test").is_err());
    }

}

fn configured_origin() -> Result<String, String> {
    validate_origin(option_env!("DONTSKB_MOBILE_API_ORIGIN").unwrap_or("https://kb.ddonts.com"))
}

fn validate_origin(value: &str) -> Result<String, String> {
    let url = url::Url::parse(value).map_err(|_| "服务地址无效。")?;
    let local = cfg!(debug_assertions)
        && url.scheme() == "http"
        && matches!(url.host_str(), Some("127.0.0.1" | "localhost"))
        && url.port() == Some(8080);
    if (!local && url.scheme() != "https")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.origin().ascii_serialization() != value
    {
        return Err("服务地址必须是 HTTPS origin。".to_owned());
    }
    Ok(value.to_owned())
}

fn validate_session(value: &str, origin: &str) -> Result<(), String> {
    if value.len() > 16384 { return Err("登录信息无效。".to_owned()); }
    let record: serde_json::Value = serde_json::from_str(value).map_err(|_| "登录信息无效。")?;
    if record.get("protocol").and_then(|v| v.as_str()) != Some("opaque-bearer-v1")
        || record.get("origin").and_then(|v| v.as_str()) != Some(origin)
        || ["token", "expiresAt", "sessionId"].iter().any(|key| record.get(key).and_then(|v| v.as_str()).is_none_or(str::is_empty))
        || ["id", "username"].iter().any(|key| record.get("user").and_then(|v| v.get(key)).and_then(|v| v.as_str()).is_none_or(str::is_empty)) {
        return Err("登录信息无效。".to_owned());
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(bridge::init())
        .invoke_handler(tauri::generate_handler![
            mobile_config,
            bridge::mobile_read_session,
            bridge::mobile_write_session,
            bridge::mobile_ready,
            bridge::mobile_background,
            bridge::mobile_open_external,
            bridge::mobile_save_file,
            bridge::mobile_list_shares,
            bridge::mobile_read_share_file,
            bridge::mobile_update_share,
            bridge::mobile_complete_share,
            bridge::mobile_update_status,
            bridge::mobile_check_update,
            bridge::mobile_download_update,
            bridge::mobile_cancel_update,
            bridge::mobile_install_update
        ])
        .run(tauri::generate_context!())
        .expect("Unable to run DontsKb mobile");
}
