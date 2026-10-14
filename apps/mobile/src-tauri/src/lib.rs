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
            "http://127.0.0.1:30381",
        ] {
            assert!(validate_origin(value).is_err());
        }
    }

    #[test]
    fn refresh_payload_is_bounded_and_requires_opaque_refresh_fields() {
        assert!(validate_refresh(
            r#"{"refreshToken":"synthetic","refreshExpiresAt":"2099-01-01T00:00:00Z"}"#
        )
        .is_ok());
        for value in [
            "{}",
            r#"{"refreshToken":""}"#,
            r#"{"refreshToken":123,"refreshExpiresAt":"2099"}"#,
        ] {
            assert!(validate_refresh(value).is_err());
        }
        assert!(validate_refresh(&"x".repeat(16385)).is_err());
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
        && url.port() == Some(30380);
    if (!local && url.scheme() != "https")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.origin().ascii_serialization() != value
    {
        return Err("服务地址必须是 HTTPS origin。".to_owned());
    }
    Ok(value.to_owned())
}

fn validate_refresh(value: &str) -> Result<(), String> {
    if value.len() > 16384 {
        return Err("登录信息无效。".to_owned());
    }
    let parsed: serde_json::Value = serde_json::from_str(value).map_err(|_| "登录信息无效。")?;
    if parsed
        .get("refreshToken")
        .and_then(serde_json::Value::as_str)
        .filter(|v| !v.is_empty())
        .is_none()
        || parsed
            .get("refreshExpiresAt")
            .and_then(serde_json::Value::as_str)
            .is_none()
    {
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
            bridge::mobile_read_refresh,
            bridge::mobile_write_refresh,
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
