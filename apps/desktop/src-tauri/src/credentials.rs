use security_framework::passwords::{
    delete_generic_password, get_generic_password, set_generic_password,
};
const NOT_FOUND: i32 = -25300;
const ACCOUNT: &str = "refresh";

pub fn read(origin: &str) -> Result<Option<String>, &'static str> {
    match get_generic_password(&format!("com.ddonts.dontskb:{origin}"), ACCOUNT) {
        Ok(bytes) => String::from_utf8(bytes)
            .map(Some)
            .map_err(|_| "Keychain 中的登录信息无效"),
        Err(error) if error.code() == NOT_FOUND => Ok(None),
        Err(_) => Err("无法读取 Keychain，请允许 DontsKb 访问钥匙串后重试"),
    }
}

pub fn write(origin: &str, value: Option<&str>) -> Result<(), &'static str> {
    let service = format!("com.ddonts.dontskb:{origin}");
    match value {
        Some(value) => {
            if value.len() > 16384 {
                return Err("登录信息无效");
            }
            let parsed: serde_json::Value =
                serde_json::from_str(value).map_err(|_| "登录信息无效")?;
            if parsed
                .get("refreshToken")
                .and_then(|v| v.as_str())
                .filter(|v| !v.is_empty())
                .is_none()
                || parsed
                    .get("refreshExpiresAt")
                    .and_then(|v| v.as_str())
                    .is_none()
            {
                return Err("登录信息无效");
            }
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
