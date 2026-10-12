mod credentials;
mod policy;
mod remote_web;

use remote_web::{LoadSession, RemoteWebConfig, ShellStatus};
use serde::Serialize;
use std::sync::{
    atomic::{AtomicBool, AtomicU8, Ordering},
    Mutex,
};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
    Emitter, Manager, RunEvent, State, WebviewWindow,
};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_opener::OpenerExt;

struct DesktopState {
    origin: String,
    remote: RemoteWebConfig,
    load: Mutex<LoadSession>,
    shell_url: Mutex<Option<url::Url>>,
    ready: AtomicBool,
    activity: AtomicU8, // 0 idle, 1 installing, 2 exiting
    update_installed: AtomicBool,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopConfig {
    api_origin: String,
    bridge_version: u32,
    updates_enabled: bool,
    allow_local_http: bool,
}

fn main_window(window: &WebviewWindow) -> Result<(), &'static str> {
    let state = window.state::<DesktopState>();
    if window.label() != "main"
        || !remote_web::trusted_page(&window.url().map_err(|_| "页面来源无效")?, &state.remote)
    {
        return Err("页面无权执行此操作");
    }
    Ok(())
}

fn shell_window(window: &WebviewWindow) -> Result<(), &'static str> {
    if window.label() != "main"
        || !remote_web::shell_page(
            &window.url().map_err(|_| "页面来源无效")?,
            cfg!(debug_assertions),
        )
    {
        return Err("页面无权执行此操作");
    }
    Ok(())
}
fn update_window(window: &WebviewWindow) -> Result<(), &'static str> {
    main_window(window).or_else(|_| shell_window(window))
}

// WKWebView's Started callback happens only after navigation commits. Arm an
// initial deadline before navigate too, so DNS/TLS/connection failures can retry.
fn arm_load_timeout(window: WebviewWindow, app: tauri::AppHandle, generation: u64) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(30));
        let timer_app = app.clone();
        let _ =
            app.run_on_main_thread(move || {
                let state = timer_app.state::<DesktopState>();
                if !state.load.lock().unwrap().fail(generation) {
                    return;
                }
                // A provisional connection failure leaves the shell visible: update
                // its status directly instead of a same-document navigation.
                if window
                    .url()
                    .is_ok_and(|url| remote_web::shell_page(&url, cfg!(debug_assertions)))
                {
                    let _ = window.emit("desktop:load-failed", ());
                    return;
                }
                let shell =
                    state.shell_url.lock().unwrap().clone().unwrap_or_else(|| {
                        url::Url::parse("tauri://localhost/index.html").unwrap()
                    });
                let _ = window.navigate(shell);
            });
    });
}

#[tauri::command]
fn load_workspace(window: WebviewWindow, state: State<DesktopState>) -> Result<(), String> {
    shell_window(&window)?;
    *state.shell_url.lock().map_err(|_| "启动状态无效")? =
        Some(window.url().map_err(|_| "页面来源无效")?);
    let generation = state.load.lock().map_err(|_| "启动状态无效")?.begin();
    state.ready.store(false, Ordering::SeqCst);
    arm_load_timeout(window.clone(), window.app_handle().clone(), generation);
    window
        .navigate(url::Url::parse(&state.remote.page_origin).map_err(|_| "页面地址无效")?)
        .map_err(|_| "无法加载工作区，请重试".to_string())
}
#[tauri::command]
fn shell_status(window: WebviewWindow, state: State<DesktopState>) -> Result<ShellStatus, String> {
    shell_window(&window)?;
    let failed = state.load.lock().map_err(|_| "启动状态无效")?.failed;
    Ok(ShellStatus {
        phase: if failed { "failed" } else { "starting" },
        message: if failed {
            "工作区暂时无法连接，请检查网络后重试。"
        } else {
            "正在连接工作区…"
        },
    })
}

#[tauri::command]
fn desktop_config(
    window: WebviewWindow,
    state: State<DesktopState>,
) -> Result<DesktopConfig, &'static str> {
    main_window(&window)?;
    {
        let mut load = state.load.lock().map_err(|_| "启动状态无效")?;
        let generation = load.generation;
        if !load.attached(generation) {
            return Err("连接已超时，请从启动页重试");
        }
    }
    Ok(DesktopConfig {
        bridge_version: state.remote.bridge_version,
        api_origin: state.origin.clone(),
        updates_enabled: update_config().is_some(),
        allow_local_http: cfg!(debug_assertions) && state.origin.starts_with("http://"),
    })
}
#[tauri::command]
async fn read_refresh(
    window: WebviewWindow,
    state: State<'_, DesktopState>,
) -> Result<Option<String>, String> {
    main_window(&window)?;
    let origin = state.origin.clone();
    tauri::async_runtime::spawn_blocking(move || credentials::read(&origin))
        .await
        .map_err(|_| "无法读取登录信息".to_string())?
        .map_err(String::from)
}
#[tauri::command]
async fn write_refresh(
    window: WebviewWindow,
    state: State<'_, DesktopState>,
    value: Option<String>,
) -> Result<(), String> {
    main_window(&window)?;
    let origin = state.origin.clone();
    tauri::async_runtime::spawn_blocking(move || credentials::write(&origin, value.as_deref()))
        .await
        .map_err(|_| "无法保存登录信息".to_string())?
        .map_err(String::from)
}
#[tauri::command]
fn desktop_ready(window: WebviewWindow, state: State<DesktopState>) -> Result<(), &'static str> {
    main_window(&window)?;
    let mut load = state.load.lock().map_err(|_| "启动状态无效")?;
    let generation = load.generation;
    load.ready(generation);
    state.ready.store(load.is_ready(), Ordering::SeqCst);
    Ok(())
}
#[tauri::command]
fn complete_close(
    window: WebviewWindow,
    app: tauri::AppHandle,
    state: State<DesktopState>,
) -> Result<(), &'static str> {
    main_window(&window)?;
    if state
        .activity
        .compare_exchange(0, 2, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("正在安装更新或退出，请稍后再试");
    }
    app.exit(0);
    Ok(())
}
#[tauri::command]
fn complete_restart(
    window: WebviewWindow,
    app: tauri::AppHandle,
    state: State<DesktopState>,
) -> Result<(), &'static str> {
    update_window(&window)?;
    if !state.update_installed.load(Ordering::SeqCst) {
        return Err("没有待生效的更新");
    }
    if state
        .activity
        .compare_exchange(0, 2, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("正在安装更新或退出，请稍后再试");
    }
    app.restart();
}
#[tauri::command]
async fn save_file(
    window: WebviewWindow,
    app: tauri::AppHandle,
    name: String,
    bytes: Vec<u8>,
) -> Result<bool, String> {
    main_window(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let filename = std::path::Path::new(&name)
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("download");
        let Some(path) = app
            .dialog()
            .file()
            .set_file_name(filename)
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = path.into_path().map_err(|_| "保存位置无效".to_string())?;
        std::fs::write(path, bytes)
            .map_err(|_| "无法保存文件，请检查空间与目录权限".to_string())?;
        Ok(true)
    })
    .await
    .map_err(|_| "保存文件失败".to_string())?
}
#[tauri::command]
fn open_external(window: WebviewWindow, app: tauri::AppHandle, url: String) -> Result<(), String> {
    main_window(&window)?;
    let url = policy::external_url(&url)?;
    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|_| "无法打开浏览器".to_string())
}

fn update_config() -> Option<(&'static str, &'static str)> {
    match (
        option_env!("DONTSKB_DESKTOP_UPDATE_URL"),
        option_env!("DONTSKB_DESKTOP_UPDATE_PUBLIC_KEY"),
    ) {
        (Some(url), Some(key)) if !url.trim().is_empty() && !key.trim().is_empty() => {
            Some((url.trim(), key.trim()))
        }
        _ => None,
    }
}
#[tauri::command]
async fn check_update(
    window: WebviewWindow,
    app: tauri::AppHandle,
    silent: bool,
) -> Result<String, String> {
    use tauri_plugin_updater::UpdaterExt;
    update_window(&window)?;
    let Some((endpoint, key)) = update_config() else {
        return Ok("当前为本地构建，请从发布页获取新版本。".into());
    };
    let endpoint = policy::external_url(endpoint)?;
    if endpoint.scheme() != "https" {
        return Err("更新地址必须使用 HTTPS".into());
    }
    let updater = app
        .updater_builder()
        .pubkey(key)
        .endpoints(vec![endpoint])
        .map_err(|_| "更新配置无效")?
        .build()
        .map_err(|_| "更新配置无效")?;
    let update = updater
        .check()
        .await
        .map_err(|_| "无法检查更新，请稍后重试")?;
    if let Some(update) = update {
        if silent {
            return Ok(format!(
                "发现新版本 {}，可从 DontsKb 菜单选择“检查更新”安装。",
                update.version
            ));
        }
        let accepted = app
            .dialog()
            .message(format!(
                "发现新版本 {}。现在下载并安装？\n\n{}",
                update.version,
                update.body.as_deref().unwrap_or("")
            ))
            .title("DontsKb 更新")
            .buttons(tauri_plugin_dialog::MessageDialogButtons::OkCancelCustom(
                "下载更新".into(),
                "稍后".into(),
            ))
            .blocking_show();
        if !accepted {
            return Ok("已取消更新。".into());
        }
        let state = app.state::<DesktopState>();
        if state
            .activity
            .compare_exchange(0, 1, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return Err("应用正在更新或退出".into());
        }
        struct UpdateLock<'a>(&'a AtomicU8);
        impl Drop for UpdateLock<'_> {
            fn drop(&mut self) {
                self.0.store(0, Ordering::SeqCst);
            }
        }
        let lock = UpdateLock(&state.activity);
        let mut downloaded = 0_u64;
        let mut last_percent = None;
        let _ = window.emit("desktop:update-progress", "正在下载更新…");
        update
            .download_and_install(
                |chunk, total| {
                    downloaded += chunk as u64;
                    if let Some(total) = total.filter(|total| *total > 0) {
                        let percent = (downloaded.saturating_mul(100) / total).min(100);
                        if last_percent != Some(percent) {
                            last_percent = Some(percent);
                            let _ = window.emit(
                                "desktop:update-progress",
                                format!("正在下载更新：{}%", percent),
                            );
                        }
                    }
                },
                || {
                    let _ = window.emit("desktop:update-progress", "正在验证并安装更新…");
                },
            )
            .await
            .map_err(|_| "更新失败，当前版本仍可继续使用")?;
        app.state::<DesktopState>()
            .update_installed
            .store(true, Ordering::SeqCst);
        drop(lock);
        let restart = app
            .dialog()
            .message("更新已安装。现在保存草稿并重启？也可以稍后手动退出重开。")
            .title("DontsKb 更新")
            .buttons(tauri_plugin_dialog::MessageDialogButtons::OkCancelCustom(
                "重启更新".into(),
                "稍后".into(),
            ))
            .blocking_show();
        if restart {
            window
                .emit("desktop:restart-requested", ())
                .map_err(|_| "无法请求安全重启")?;
            return Ok(String::new());
        }
        Ok("更新已安装，退出并重新打开 DontsKb 后生效。".into())
    } else {
        Ok(if silent {
            String::new()
        } else {
            "当前已是最新版本。".into()
        })
    }
}

fn request_close(app: &tauri::AppHandle) {
    let state = app.state::<DesktopState>();
    if state.activity.load(Ordering::SeqCst) == 1 {
        return;
    }
    if !state.ready.load(Ordering::SeqCst) {
        app.exit(0);
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.emit("desktop:close-requested", ());
    }
}
fn focus_main(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn desktop_opener() -> impl tauri::plugin::Plugin<tauri::Wry> {
    tauri_plugin_opener::Builder::new()
        .open_js_links_on_click(false)
        .build()
}

fn main() {
    let origin = policy::api_origin(
        option_env!("DONTSKB_DESKTOP_API_ORIGIN").unwrap_or("https://kb.ddonts.com"),
        cfg!(debug_assertions),
    )
    .expect("Invalid DONTSKB_DESKTOP_API_ORIGIN");
    let remote = RemoteWebConfig::new(&origin, cfg!(debug_assertions))
        .expect("Invalid remote workspace origin");
    let app = tauri::Builder::default()
        .manage(DesktopState {
            origin,
            remote,
            load: Mutex::new(LoadSession::default()),
            shell_url: Mutex::new(None),
            ready: AtomicBool::new(false),
            activity: AtomicU8::new(0),
            update_installed: AtomicBool::new(false),
        })
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            focus_main(app)
        }))
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(desktop_opener())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _, event| {
                    if event.state == ShortcutState::Pressed {
                        focus_main(app);
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.emit("desktop:quick-capture", ());
                        }
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            desktop_config,
            read_refresh,
            write_refresh,
            desktop_ready,
            complete_close,
            complete_restart,
            save_file,
            open_external,
            check_update,
            load_workspace,
            shell_status
        ])
        .setup(|app| {
            app.add_capability(remote_web::remote_capability(
                &app.state::<DesktopState>().remote,
            ))?;
            let handle = app.handle().clone();
            let load_handle = app.handle().clone();
            let open_handle = app.handle().clone();
            tauri::WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?
                .on_navigation(move |url| {
                    let state = handle.state::<DesktopState>();
                    if remote_web::trusted_page(url, &state.remote)
                        || remote_web::html_srcdoc_page(url)
                    {
                        return true;
                    }
                    if remote_web::shell_page(url, cfg!(debug_assertions)) {
                        return !state.ready.load(Ordering::SeqCst)
                            && state.load.lock().unwrap().shell_allowed();
                    }
                    if let Ok(url) = policy::external_url(url.as_str()) {
                        let _ = handle.opener().open_url(url.as_str(), None::<&str>);
                    }
                    false
                })
                .on_page_load(move |window, payload| {
                    if payload.event() != tauri::webview::PageLoadEvent::Started {
                        return;
                    }
                    let state = load_handle.state::<DesktopState>();
                    if !remote_web::trusted_page(payload.url(), &state.remote) {
                        return;
                    }
                    state.ready.store(false, Ordering::SeqCst);
                    let generation = state.load.lock().unwrap().begin();
                    arm_load_timeout(window.clone(), load_handle.clone(), generation);
                })
                .on_new_window(move |url, _| {
                    let state = open_handle.state::<DesktopState>();
                    if remote_web::trusted_page(&url, &state.remote) {
                        // Let the workspace persist drafts and run departure guards.
                        let _ = open_handle.emit_to("main", "desktop:open-url", url.as_str());
                    } else if let Ok(url) = policy::external_url(url.as_str()) {
                        let _ = open_handle.opener().open_url(url.as_str(), None::<&str>);
                    }
                    tauri::webview::NewWindowResponse::Deny
                })
                .build()?;
            let menu = Menu::with_items(
                app,
                &[
                    &Submenu::with_items(
                        app,
                        "DontsKb",
                        true,
                        &[
                            &PredefinedMenuItem::about(app, Some("关于 DontsKb"), None)?,
                            &MenuItem::with_id(app, "updates", "检查更新…", true, None::<&str>)?,
                            &PredefinedMenuItem::separator(app)?,
                            &PredefinedMenuItem::hide(app, Some("隐藏 DontsKb"))?,
                            &PredefinedMenuItem::hide_others(app, Some("隐藏其他"))?,
                            &PredefinedMenuItem::show_all(app, Some("显示全部"))?,
                            &PredefinedMenuItem::separator(app)?,
                            &MenuItem::with_id(
                                app,
                                "quit",
                                "退出 DontsKb",
                                true,
                                Some("CmdOrCtrl+Q"),
                            )?,
                        ],
                    )?,
                    &Submenu::with_items(
                        app,
                        "编辑",
                        true,
                        &[
                            &PredefinedMenuItem::undo(app, Some("撤销"))?,
                            &PredefinedMenuItem::redo(app, Some("重做"))?,
                            &PredefinedMenuItem::separator(app)?,
                            &PredefinedMenuItem::cut(app, Some("剪切"))?,
                            &PredefinedMenuItem::copy(app, Some("复制"))?,
                            &PredefinedMenuItem::paste(app, Some("粘贴"))?,
                            &PredefinedMenuItem::select_all(app, Some("全选"))?,
                        ],
                    )?,
                    &Submenu::with_items(
                        app,
                        "窗口",
                        true,
                        &[
                            &MenuItem::with_id(
                                app,
                                "capture",
                                "快速收集",
                                true,
                                Some("CmdOrCtrl+Shift+Space"),
                            )?,
                            &PredefinedMenuItem::minimize(app, Some("最小化"))?,
                            &PredefinedMenuItem::maximize(app, Some("缩放"))?,
                        ],
                    )?,
                ],
            )?;
            app.set_menu(menu)?;
            // A conflicting system shortcut must not prevent opening the workspace.
            if app
                .global_shortcut()
                .register("CommandOrControl+Shift+Space")
                .is_err()
            {
                eprintln!("DontsKb: quick capture shortcut is unavailable; use the Window menu.");
            }
            Ok(())
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "quit" => request_close(app),
            "capture" => {
                focus_main(app);
                let _ = app.emit_to("main", "desktop:quick-capture", ());
            }
            "updates" => {
                let _ = app.emit_to("main", "desktop:check-update", ());
            }
            _ => (),
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<DesktopState>();
                if (state.ready.load(Ordering::SeqCst)
                    || state.activity.load(Ordering::SeqCst) == 1)
                    && state.activity.load(Ordering::SeqCst) != 2
                {
                    api.prevent_close();
                    request_close(window.app_handle());
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("Unable to start DontsKb");
    app.run(|app, event| {
        if let RunEvent::ExitRequested { api, .. } = event {
            let state = app.state::<DesktopState>();
            if (state.ready.load(Ordering::SeqCst) || state.activity.load(Ordering::SeqCst) == 1)
                && state.activity.load(Ordering::SeqCst) != 2
            {
                api.prevent_exit();
                request_close(app);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    #[test]
    fn remote_links_are_not_intercepted_by_ungranted_plugin_commands() {
        use tauri::plugin::Plugin;
        assert!(super::desktop_opener().initialization_script().is_none());
    }

    #[test]
    fn disabled_updater_has_a_valid_plugin_configuration() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let updater: tauri_plugin_updater::Config =
            serde_json::from_value(config["plugins"]["updater"].clone()).unwrap();
        assert!(updater.pubkey.is_empty());
        assert!(updater.endpoints.is_empty());
    }
}
