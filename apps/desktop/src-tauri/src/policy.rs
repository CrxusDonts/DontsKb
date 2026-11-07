use url::Url;

pub fn api_origin(value: &str, allow_loopback: bool) -> Result<String, &'static str> {
    let url = Url::parse(value).map_err(|_| "服务器地址无效")?;
    let local_http = allow_loopback
        && url.scheme() == "http"
        && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
        && url.port() == Some(8080);
    if (url.scheme() != "https" && !local_http)
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.path() != "/"
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("服务器地址必须是无路径、无凭据的 HTTPS origin");
    }
    Ok(url.origin().ascii_serialization())
}

pub fn external_url(value: &str) -> Result<Url, &'static str> {
    let url = Url::parse(value).map_err(|_| "链接无效")?;
    if !matches!(url.scheme(), "https" | "http")
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("仅允许在浏览器中打开 HTTP 或 HTTPS 链接");
    }
    Ok(url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_bare_https_server_origins() {
        assert_eq!(
            api_origin("https://kb.ddonts.com/", false).unwrap(),
            "https://kb.ddonts.com"
        );
        assert_eq!(
            api_origin("https://notes.example:8443", false).unwrap(),
            "https://notes.example:8443"
        );
        for invalid in [
            "http://notes.example",
            "file:///etc/passwd",
            "https://user:secret@notes.example",
            "https://notes.example/api",
            "https://notes.example/?token=x",
            "https://notes.example/#x",
        ] {
            assert!(api_origin(invalid, false).is_err(), "{invalid}");
        }
    }

    #[test]
    fn local_http_requires_explicit_debug_permission_and_api_port() {
        assert_eq!(
            api_origin("http://localhost:8080", true).unwrap(),
            "http://localhost:8080"
        );
        assert!(api_origin("http://localhost:8080", false).is_err());
        assert!(api_origin("http://example.com:8080", true).is_err());
        assert!(api_origin("http://localhost:8081", true).is_err());
    }

    #[test]
    fn external_links_cannot_execute_commands_or_carry_credentials() {
        assert!(external_url("https://example.com/path?q=test").is_ok());
        assert!(external_url("http://example.com/path").is_ok());
        for invalid in [
            "javascript:alert(1)",
            "file:///etc/passwd",
            "tauri://localhost",
            "https://user:secret@example.com",
        ] {
            assert!(external_url(invalid).is_err(), "{invalid}");
        }
    }
}
