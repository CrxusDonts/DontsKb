use crate::policy;
use serde::Deserialize;
use std::time::Duration;
use tauri_plugin_http::reqwest;
use url::Url;

pub enum UpdateSource {
    GitHubRepository(&'static str),
    Manifest(&'static str),
}

pub fn update_config() -> Option<(UpdateSource, &'static str)> {
    let key = option_env!("DONTSKB_DESKTOP_UPDATE_PUBLIC_KEY")?.trim();
    if key.is_empty() {
        return None;
    }
    if let Some(repository) = option_env!("DONTSKB_DESKTOP_RELEASE_REPOSITORY")
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        return Some((UpdateSource::GitHubRepository(repository), key));
    }
    let endpoint = option_env!("DONTSKB_DESKTOP_UPDATE_URL")?.trim();
    (!endpoint.is_empty()).then_some((UpdateSource::Manifest(endpoint), key))
}

impl UpdateSource {
    pub async fn endpoint(&self) -> Result<Url, String> {
        match self {
            Self::GitHubRepository(repo) => github_manifest(repo).await,
            Self::Manifest(endpoint) => {
                let endpoint = policy::external_url(endpoint)?;
                if endpoint.scheme() != "https" {
                    return Err("更新地址必须使用 HTTPS".into());
                }
                Ok(endpoint)
            }
        }
    }
}

#[derive(Deserialize)]
struct GitHubRelease {
    tag_name: String,
    draft: bool,
    prerelease: bool,
}

fn desktop_version(tag: &str) -> Option<[u64; 3]> {
    let mut parts = tag.strip_prefix("desktop-v")?.split('.');
    let mut version = [0; 3];
    for number in &mut version {
        let part = parts.next()?;
        if (part.len() > 1 && part.starts_with('0'))
            || !part.bytes().all(|byte| byte.is_ascii_digit())
        {
            return None;
        }
        *number = part.parse().ok()?;
    }
    parts.next().is_none().then_some(version)
}

fn latest_desktop_version(releases: &[GitHubRelease]) -> Option<[u64; 3]> {
    releases
        .iter()
        .filter(|release| !release.draft && !release.prerelease)
        .filter_map(|release| desktop_version(&release.tag_name))
        .max()
}

async fn github_manifest(repository: &str) -> Result<Url, String> {
    let valid_part = |part: &str| {
        !part.is_empty()
            && part != "."
            && part != ".."
            && part
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
    };
    if !repository
        .split_once('/')
        .is_some_and(|(owner, name)| valid_part(owner) && valid_part(name))
    {
        return Err("更新仓库配置无效".into());
    }

    let network_error = |_| "无法读取 GitHub 发布，请稍后重试".to_string();
    let client = reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(15))
        .user_agent("DontsKb-macOS-Updater")
        .build()
        .map_err(network_error)?;
    let releases_url = format!("https://api.github.com/repos/{repository}/releases");
    let mut latest = None;
    for page in 1..=10 {
        let mut response = client
            .get(&releases_url)
            .query(&[("per_page", 100), ("page", page)])
            .header("Accept", "application/vnd.github+json")
            .send()
            .await
            .map_err(network_error)?;
        if !response.status().is_success() {
            return Err("GitHub 发布暂不可用，请稍后重试".into());
        }
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(network_error)? {
            if body.len() + chunk.len() > 2 * 1024 * 1024 {
                return Err("GitHub 发布列表超过大小限制".into());
            }
            body.extend_from_slice(&chunk);
        }
        let releases: Vec<GitHubRelease> =
            serde_json::from_slice(&body).map_err(|_| "GitHub 发布列表格式无效")?;
        latest = latest.max(latest_desktop_version(&releases));
        if releases.len() < 100 {
            let [major, minor, patch] = latest.ok_or("没有可用的 macOS 正式发布")?;
            return Url::parse(&format!(
                "https://github.com/{repository}/releases/download/desktop-v{major}.{minor}.{patch}/latest.json"
            ))
            .map_err(|_| "更新地址无效".into());
        }
    }
    Err("发布记录过多，无法确认最新版本".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chooses_the_highest_stable_desktop_version_in_a_mixed_release_list() {
        let releases: Vec<GitHubRelease> = serde_json::from_str(
            r#"[{"tag_name":"v80.0.0","draft":false,"prerelease":false},
                {"tag_name":"android-v90.0.0","draft":false,"prerelease":false},
                {"tag_name":"browser-extension-v90.0.0","draft":false,"prerelease":false},
                {"tag_name":"desktop-v1.9.0","draft":false,"prerelease":false},
                {"tag_name":"desktop-v1.10.0","draft":false,"prerelease":false},
                {"tag_name":"desktop-v2.0.0","draft":true,"prerelease":false},
                {"tag_name":"desktop-v3.0.0","draft":false,"prerelease":true},
                {"tag_name":"desktop-v4.0.0-beta","draft":false,"prerelease":false},
                {"tag_name":"desktop-v05.0.0","draft":false,"prerelease":false}]"#,
        )
        .unwrap();
        assert_eq!(latest_desktop_version(&releases), Some([1, 10, 0]));
        assert_eq!(latest_desktop_version(&releases[..3]), None);
    }
}
