use serde_json::{json, Value};
use tauri::{Manager, State};

pub struct MobileBridge {
    #[cfg(target_os = "android")]
    handle: tauri::plugin::PluginHandle<tauri::Wry>,
}

impl MobileBridge {
    async fn call(&self, command: &str, payload: Value) -> Result<Value, String> {
        #[cfg(target_os = "android")]
        return self
            .handle
            .run_mobile_plugin_async(command, payload)
            .await
            .map_err(|_| "Android 操作未完成，请重试。".to_owned());
        #[cfg(not(target_os = "android"))]
        {
            let _ = (command, payload);
            Err("此功能仅支持 Android。".to_owned())
        }
    }
}

pub fn init() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("mobile")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let handle =
                api.register_android_plugin("com.ddonts.dontskb.mobile", "MobilePlugin")?;
            #[cfg(not(target_os = "android"))]
            let _ = api;
            app.manage(MobileBridge {
                #[cfg(target_os = "android")]
                handle,
            });
            Ok(())
        })
        .build()
}

fn origin() -> Result<String, String> {
    super::configured_origin()
}

#[tauri::command]
pub async fn mobile_read_refresh(
    bridge: State<'_, MobileBridge>,
) -> Result<Option<String>, String> {
    let result = bridge
        .call("readRefresh", json!({"origin": origin()?}))
        .await?;
    match result.get("value") {
        Some(Value::String(value)) => {
            super::validate_session(value, &origin()?)?;
            Ok(Some(value.clone()))
        }
        Some(Value::Null) => Ok(None),
        _ => Err("登录信息读取失败。".to_owned()),
    }
}

#[tauri::command]
pub async fn mobile_write_refresh(
    bridge: State<'_, MobileBridge>,
    value: Option<String>,
) -> Result<(), String> {
    if let Some(ref value) = value {
        super::validate_session(value, &origin()?)?;
    }
    bridge
        .call("writeRefresh", json!({"origin": origin()?, "value": value}))
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn mobile_ready(bridge: State<'_, MobileBridge>) -> Result<(), String> {
    bridge.call("ready", json!({})).await?;
    Ok(())
}

#[tauri::command]
pub async fn mobile_background(bridge: State<'_, MobileBridge>) -> Result<(), String> {
    bridge.call("background", json!({})).await?;
    Ok(())
}

#[tauri::command]
pub async fn mobile_open_external(
    bridge: State<'_, MobileBridge>,
    url: String,
) -> Result<(), String> {
    let parsed = url::Url::parse(&url).map_err(|_| "链接无效。")?;
    if !matches!(parsed.scheme(), "https" | "http")
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Err("链接无效。".to_owned());
    }
    bridge.call("openExternal", json!({"url": url})).await?;
    Ok(())
}

#[tauri::command]
pub async fn mobile_save_file(
    bridge: State<'_, MobileBridge>,
    name: String,
    mime_type: String,
    base64: String,
) -> Result<bool, String> {
    if name.is_empty()
        || name.len() > 255
        || name.contains(['/', '\\', '\0'])
        || base64.len() > 100 * 1024 * 1024
    {
        return Err("文件名称或大小无效。".to_owned());
    }
    let result = bridge
        .call(
            "saveFile",
            json!({"name": name, "mimeType": mime_type, "base64": base64}),
        )
        .await?;
    result
        .get("saved")
        .and_then(Value::as_bool)
        .ok_or("文件保存结果无效。".to_owned())
}

#[tauri::command]
pub async fn mobile_list_shares(
    bridge: State<'_, MobileBridge>,
    owner: String,
) -> Result<Value, String> {
    bridge
        .call("listShares", json!({"origin": origin()?, "owner": owner}))
        .await
}

#[tauri::command]
pub async fn mobile_read_share_file(
    bridge: State<'_, MobileBridge>,
    id: String,
    file_id: String,
    owner: String,
) -> Result<Value, String> {
    bridge
        .call(
            "readShareFile",
            json!({"id": id, "fileId": file_id, "owner": owner, "origin": origin()?}),
        )
        .await
}

#[tauri::command]
pub async fn mobile_update_share(
    bridge: State<'_, MobileBridge>,
    id: String,
    owner: String,
    submission: Option<Value>,
) -> Result<(), String> {
    bridge
        .call(
            "updateShare",
            json!({"id": id, "owner": owner, "origin": origin()?, "submission": submission}),
        )
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn mobile_complete_share(
    bridge: State<'_, MobileBridge>,
    id: String,
    owner: String,
) -> Result<(), String> {
    bridge
        .call(
            "completeShare",
            json!({"id": id, "owner": owner, "origin": origin()?}),
        )
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn mobile_update_status(bridge: State<'_, MobileBridge>) -> Result<Value, String> {
    bridge.call("updateStatus", json!({})).await
}

#[tauri::command]
pub async fn mobile_check_update(bridge: State<'_, MobileBridge>) -> Result<Value, String> {
    bridge.call("checkUpdate", json!({})).await
}

#[tauri::command]
pub async fn mobile_download_update(bridge: State<'_, MobileBridge>) -> Result<Value, String> {
    bridge.call("downloadUpdate", json!({})).await
}

#[tauri::command]
pub async fn mobile_cancel_update(bridge: State<'_, MobileBridge>) -> Result<Value, String> {
    bridge.call("cancelUpdate", json!({})).await
}

#[tauri::command]
pub async fn mobile_install_update(bridge: State<'_, MobileBridge>) -> Result<Value, String> {
    bridge.call("installUpdate", json!({})).await
}
