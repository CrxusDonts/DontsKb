use serde::Serialize;
use tauri::ipc::CapabilityBuilder;
use url::Url;

pub const BRIDGE_VERSION: u32 = 1;

#[derive(Clone)]
pub struct RemoteWebConfig {
    pub api_origin: String,
    pub page_origin: String,
    pub bridge_version: u32,
    pub debug: bool,
}
impl RemoteWebConfig {
    pub fn new(api_origin: &str, debug: bool) -> Result<Self, &'static str> {
        let api_origin = crate::policy::api_origin(api_origin, debug)?;
        let page_origin = if api_origin.starts_with("http://") {
            let mut url = Url::parse(&api_origin).map_err(|_| "服务器地址无效")?;
            url.set_port(Some(5173)).map_err(|_| "开发页面端口无效")?;
            url.origin().ascii_serialization()
        } else {
            api_origin.clone()
        };
        Ok(Self {
            api_origin,
            page_origin,
            bridge_version: BRIDGE_VERSION,
            debug,
        })
    }
}

pub fn trusted_page(url: &Url, config: &RemoteWebConfig) -> bool {
    url.username().is_empty()
        && url.password().is_none()
        && url.origin().ascii_serialization() == config.page_origin
}

// WKWebView 会把 iframe 的 srcdoc 导航交给窗口导航钩子处理。
// 允许 HTML 预览文档通过此处加载，但不授予工作区信任或 IPC 权限。
pub fn html_srcdoc_page(url: &Url) -> bool {
    url.scheme() == "about"
        && url.path() == "srcdoc"
        && url.host_str().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && url.query().is_none()
}

pub fn shell_page(url: &Url, debug: bool) -> bool {
    let origin = url.origin().ascii_serialization();
    let local =
        (url.scheme() == "tauri" && url.host_str() == Some("localhost") && url.port().is_none())
            || (debug && origin == "http://localhost:1420");
    local
        && url.username().is_empty()
        && url.password().is_none()
        && matches!(url.path(), "" | "/" | "/index.html")
        && url.query().is_none()
}

pub fn remote_capability(config: &RemoteWebConfig) -> CapabilityBuilder {
    let mut capability = CapabilityBuilder::new("remote-workspace")
        .local(false)
        .window("main")
        .remote(format!("{}/**", config.page_origin))
        .permission("core:event:default")
        .permission_scoped(
            "http:default",
            vec![serde_json::json!({"url":"https://**"})],
            Vec::<serde_json::Value>::new(),
        );
    for command in [
        "desktop-config",
        "read-session",
        "write-session",
        "desktop-ready",
        "complete-close",
        "complete-restart",
        "save-file",
        "open-external",
        "check-update",
    ] {
        capability = capability.permission(format!("allow-{command}"));
    }
    if config.debug && config.api_origin.starts_with("http://") {
        capability = capability.permission_scoped(
            "http:default",
            vec![
                serde_json::json!({"url":format!("{}/**", config.api_origin)}),
                serde_json::json!({"url":"http://localhost:19000/**"}),
                serde_json::json!({"url":"http://127.0.0.1:19000/**"}),
            ],
            Vec::<serde_json::Value>::new(),
        );
    }
    capability
}

#[derive(Default)]
pub struct LoadSession {
    pub generation: u64,
    attached: bool,
    ready: bool,
    pub failed: bool,
}
impl LoadSession {
    pub fn begin(&mut self) -> u64 {
        self.generation = self.generation.wrapping_add(1);
        self.attached = false;
        self.ready = false;
        self.failed = false;
        self.generation
    }
    pub fn attached(&mut self, generation: u64) -> bool {
        if self.generation != generation || self.failed {
            return false;
        }
        self.attached = true;
        true
    }
    pub fn fail(&mut self, generation: u64) -> bool {
        if !self.should_fallback(generation) {
            return false;
        }
        self.failed = true;
        true
    }
    pub fn shell_allowed(&self) -> bool {
        self.generation == 0 || (self.failed && !self.attached && !self.ready)
    }
    pub fn ready(&mut self, generation: u64) {
        if self.generation == generation && self.attached {
            self.ready = true;
        }
    }
    pub fn is_ready(&self) -> bool {
        self.ready
    }
    pub fn should_fallback(&self, generation: u64) -> bool {
        self.generation == generation && !self.attached && !self.ready && !self.failed
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellStatus {
    pub phase: &'static str,
    pub message: &'static str,
}
#[cfg(test)]
mod tests {
    use super::*;
    use tauri::ipc::RuntimeCapability;
    use url::Url;

    #[test]
    fn navigation_trust_is_exact_origin_and_rejects_credentials() {
        let config = RemoteWebConfig::new("https://kb.ddonts.com", false).unwrap();
        assert!(trusted_page(
            &Url::parse("https://kb.ddonts.com/documents/abc").unwrap(),
            &config
        ));
        for denied in [
            "https://kb.ddonts.com:444/",
            "https://sub.kb.ddonts.com/",
            "https://user@kb.ddonts.com/",
            "http://kb.ddonts.com/",
            "https://other.test/",
            "tauri://localhost/",
        ] {
            assert!(
                !trusted_page(&Url::parse(denied).unwrap(), &config),
                "{denied}"
            );
        }
        assert!(RemoteWebConfig::new("http://localhost:8080", false).is_err());
        assert_eq!(
            RemoteWebConfig::new("http://localhost:8080", true)
                .unwrap()
                .page_origin,
            "http://localhost:5173"
        );
        assert_eq!(
            RemoteWebConfig::new("https://notes.test:8443", false)
                .unwrap()
                .page_origin,
            "https://notes.test:8443"
        );
    }

    #[test]
    fn html_srcdoc_navigation_is_allowed_without_workspace_trust() {
        let config = RemoteWebConfig::new("https://kb.ddonts.com", false).unwrap();
        for allowed in ["about:srcdoc", "about:srcdoc#section"] {
            let url = Url::parse(allowed).unwrap();
            assert!(html_srcdoc_page(&url), "{allowed}");
            assert!(!trusted_page(&url, &config), "{allowed}");
            assert!(!shell_page(&url, true), "{allowed}");
        }
        for denied in [
            "about:blank",
            "about:srcdoc?url=https://other.test",
            "about://host/srcdoc",
            "about:srcdoc/other",
            "data:text/html,test",
            "blob:https://kb.ddonts.com/test",
            "https://kb.ddonts.com/srcdoc",
        ] {
            assert!(!html_srcdoc_page(&Url::parse(denied).unwrap()), "{denied}");
        }
    }

    #[test]
    fn remote_grants_only_workspace_commands_at_the_selected_origin() {
        let config = RemoteWebConfig::new("https://notes.test:8443", false).unwrap();
        let tauri::utils::acl::capability::CapabilityFile::Capability(capability) =
            remote_capability(&config).build()
        else {
            panic!("Expected one capability")
        };
        let capability = serde_json::to_value(capability).unwrap();
        assert_eq!(
            capability["remote"]["urls"],
            serde_json::json!(["https://notes.test:8443/**"])
        );
        assert_eq!(capability["windows"], serde_json::json!(["main"]));
        assert_eq!(capability["local"], false);
        let permissions = capability["permissions"].as_array().unwrap();
        assert!(permissions.contains(&serde_json::json!("allow-read-session")));
        assert!(permissions.contains(&serde_json::json!("allow-write-session")));
        assert!(!permissions.contains(&serde_json::json!("allow-read-refresh")));
        assert!(!permissions.contains(&serde_json::json!("allow-write-refresh")));
        assert!(!permissions.contains(&serde_json::json!("allow-load-workspace")));
        assert!(!permissions.contains(&serde_json::json!("allow-shell-status")));
        assert!(!capability.to_string().contains("http://localhost"));
    }

    #[test]
    fn debug_local_remote_grants_java_api_and_seaweedfs_ports() {
        let config = RemoteWebConfig::new("http://localhost:8080", true).unwrap();
        let tauri::utils::acl::capability::CapabilityFile::Capability(capability) =
            remote_capability(&config).build()
        else {
            panic!("Expected one capability")
        };
        let text = serde_json::to_value(capability).unwrap().to_string();
        assert!(text.contains("http://localhost:8080/**"));
        assert!(text.contains("http://localhost:19000/**"));
        assert!(text.contains("http://127.0.0.1:19000/**"));
        assert!(!text.contains("59020"));
    }

    #[test]
    fn stale_timeout_or_ready_cannot_change_new_load_and_attached_pages_stay_open() {
        let mut load = LoadSession::default();
        let first = load.begin();
        let second = load.begin();
        load.attached(first);
        load.ready(first);
        assert!(load.should_fallback(second));
        assert!(!load.should_fallback(first));
        load.attached(second);
        assert!(!load.should_fallback(second));
        load.ready(second);
        assert!(load.is_ready());
        let third = load.begin();
        assert!(!load.is_ready());
        assert!(load.should_fallback(third));
    }

    #[test]
    fn failed_startup_is_terminal_and_cannot_replace_an_attached_page() {
        let mut load = LoadSession::default();
        assert!(load.shell_allowed());
        let first = load.begin();
        assert!(!load.shell_allowed());
        assert!(load.fail(first));
        assert!(load.shell_allowed());
        assert!(!load.attached(first));
        let second = load.begin();
        assert!(load.attached(second));
        assert!(!load.fail(first));
        assert!(!load.fail(second));
        assert!(!load.shell_allowed());
    }

    #[test]
    fn local_shell_is_not_an_arbitrary_bundled_page() {
        assert!(shell_page(&Url::parse("tauri://localhost").unwrap(), false));
        assert!(shell_page(
            &Url::parse("tauri://localhost/index.html").unwrap(),
            false
        ));
        assert!(shell_page(
            &Url::parse("tauri://localhost/").unwrap(),
            false
        ));
        assert!(!shell_page(
            &Url::parse("tauri://localhost/other.html").unwrap(),
            false
        ));
        assert!(!shell_page(
            &Url::parse("http://localhost:1420/").unwrap(),
            false
        ));
        assert!(shell_page(
            &Url::parse("http://localhost:1420/").unwrap(),
            true
        ));
    }
}
