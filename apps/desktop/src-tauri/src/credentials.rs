use security_framework::passwords::{
    delete_generic_password, get_generic_password, set_generic_password,
};
const NOT_FOUND: i32 = -25300;
const ACCOUNT: &str = "opaque-bearer-v1";

pub fn read(origin: &str) -> Result<Option<String>, &'static str> {
    match get_generic_password(&format!("com.ddonts.dontskb.backend-session.v1:{origin}"), ACCOUNT) {
        Ok(bytes) => {
            let value = String::from_utf8(bytes).map_err(|_| "Keychain 中的登录信息无效")?;
            validate(&value, origin)?;
            Ok(Some(value))
        },
        Err(error) if error.code() == NOT_FOUND => Ok(None),
        Err(_) => Err("无法读取 Keychain，请允许 DontsKb 访问钥匙串后重试"),
    }
}

pub fn write(origin: &str, value: Option<&str>) -> Result<(), &'static str> {
    let service = format!("com.ddonts.dontskb.backend-session.v1:{origin}");
    match value {
        Some(value) => {
            validate(value, origin)?;
            set_generic_password(&service, ACCOUNT, value.as_bytes())
                .map_err(|_| "无法保存登录信息到 Keychain")
        }
        None => match delete_generic_password(&service, ACCOUNT) {
            Ok(()) => Ok(()),
            Err(error) if error.code() == NOT_FOUND => Ok(()),
            Err(_) => Err("无法从 Keychain 删除登录信息，请重试"),
        },
    }
}

fn validate(value: &str, origin: &str) -> Result<(), &'static str> {
    if value.len() > 16384 { return Err("登录信息无效"); }
    let record: serde_json::Value = serde_json::from_str(value).map_err(|_| "登录信息无效")?;
    if record.get("protocol").and_then(|v| v.as_str()) != Some("opaque-bearer-v1")
        || record.get("origin").and_then(|v| v.as_str()) != Some(origin)
        || ["token", "expiresAt", "sessionId"].iter().any(|key| record.get(key).and_then(|v| v.as_str()).is_none_or(str::is_empty))
        || ["id", "username"].iter().any(|key| record.get("user").and_then(|v| v.get(key)).and_then(|v| v.as_str()).is_none_or(str::is_empty)) {
        return Err("登录信息无效");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::validate;
    #[test]
    fn accepts_only_bounded_origin_scoped_new_protocol_records() {
        let valid = r#"{"protocol":"opaque-bearer-v1","origin":"https://kb.test","token":"synthetic","expiresAt":"2099-01-01T00:00:00Z","sessionId":"boundary","user":{"id":"alice","username":"alice"}}"#;
        assert!(validate(valid, "https://kb.test").is_ok());
        assert!(validate(valid, "https://other.test").is_err());
        assert!(validate(r#"{"refreshToken":"old","refreshExpiresAt":"2099"}"#, "https://kb.test").is_err());
        assert!(validate(&"x".repeat(16385), "https://kb.test").is_err());
    }
}
