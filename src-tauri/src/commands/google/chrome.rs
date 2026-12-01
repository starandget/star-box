use crate::commands::env::home_dir;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChromeProfileInfo {
    pub profile_dir: String,
    pub name: String,
    pub gaia_name: Option<String>,
    pub email: Option<String>,
    pub avatar_data_url: Option<String>,
    pub is_using_default_name: bool,
}

fn chrome_user_data_dir() -> PathBuf {
    home_dir().join("Library/Application Support/Google/Chrome")
}

fn is_safe_profile_dir(dir: &str) -> bool {
    let trimmed = dir.trim();
    !trimmed.is_empty()
        && !trimmed.contains('/')
        && !trimmed.contains('\\')
        && !trimmed.contains("..")
}

fn read_avatar_data_url(chrome_dir: &Path, profile_dir: &str, file_name: &str) -> Option<String> {
    if file_name.trim().is_empty() || file_name.contains('/') || file_name.contains("..") {
        return None;
    }
    let path = chrome_dir.join(profile_dir).join(file_name);
    let meta = std::fs::metadata(&path).ok()?;
    if !meta.is_file() || meta.len() == 0 || meta.len() > 512 * 1024 {
        return None;
    }
    let bytes = std::fs::read(&path).ok()?;
    let mime = if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47]) {
        "image/png"
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        "image/jpeg"
    } else if bytes.starts_with(b"RIFF") {
        "image/webp"
    } else {
        "image/png"
    };
    Some(format!("data:{mime};base64,{}", BASE64.encode(bytes)))
}

fn opt_non_empty(v: Option<&Value>) -> Option<String> {
    v.and_then(|x| x.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
}

pub fn scan_chrome_profiles_impl() -> Result<Vec<ChromeProfileInfo>, String> {
    let chrome_dir = chrome_user_data_dir();
    let local_state_path = chrome_dir.join("Local State");
    if !local_state_path.exists() {
        return Ok(Vec::new());
    }
    let content = std::fs::read_to_string(&local_state_path)
        .map_err(|e| format!("读取 Chrome Local State 失败: {e}"))?;
    let root: Value = serde_json::from_str(&content)
        .map_err(|e| format!("解析 Chrome Local State 失败: {e}"))?;

    let Some(cache) = root
        .get("profile")
        .and_then(|p| p.get("info_cache"))
        .and_then(|c| c.as_object())
    else {
        return Ok(Vec::new());
    };

    let mut profiles = Vec::new();
    for (dir_name, entry) in cache {
        if !is_safe_profile_dir(dir_name) {
            continue;
        }
        let Some(obj) = entry.as_object() else {
            continue;
        };
        let name = opt_non_empty(obj.get("name")).unwrap_or_else(|| dir_name.clone());
        let gaia_name = opt_non_empty(obj.get("gaia_name"));
        let email = opt_non_empty(obj.get("user_name"));
        let is_using_default_name = obj
            .get("is_using_default_name")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        let avatar_file = opt_non_empty(obj.get("gaia_picture_file_name"))
            .unwrap_or_else(|| "Google Profile Picture.png".to_string());
        let avatar_data_url = read_avatar_data_url(&chrome_dir, dir_name, &avatar_file);

        profiles.push(ChromeProfileInfo {
            profile_dir: dir_name.clone(),
            name,
            gaia_name,
            email,
            avatar_data_url,
            is_using_default_name,
        });
    }

    profiles.sort_by(|a, b| {
        let a_def = a.profile_dir == "Default";
        let b_def = b.profile_dir == "Default";
        b_def
            .cmp(&a_def)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then_with(|| a.profile_dir.cmp(&b.profile_dir))
    });

    Ok(profiles)
}

fn find_chrome_binary() -> Option<PathBuf> {
    let candidates = [
        PathBuf::from("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
        home_dir().join("Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
    ];
    candidates.into_iter().find(|p| p.exists() && p.is_file())
}

pub fn open_in_chrome_profile_impl(profile_dir: &str, url: &str) -> Result<(), String> {
    let dir = profile_dir.trim();
    if !is_safe_profile_dir(dir) {
        return Err("Chrome Profile 目录名无效".to_string());
    }
    let target_url = url.trim();
    if !target_url.starts_with("https://") && !target_url.starts_with("http://") {
        return Err("仅支持打开 http:// 或 https:// 链接".to_string());
    }

    let profile_arg = format!("--profile-directory={dir}");

    if let Some(bin) = find_chrome_binary() {
        Command::new(&bin)
            .arg(&profile_arg)
            .arg(target_url)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("启动 Google Chrome 失败: {e}"))?;
        return Ok(());
    }

    Command::new("/usr/bin/open")
        .args(["-na", "Google Chrome", "--args", &profile_arg, target_url])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("无法拉起 Google Chrome: {e}"))?;
    Ok(())
}
