//! Cuentas: Microsoft (device code → Xbox → XSTS → Minecraft), offline y skins.
use crate::{client, es, fetch_bytes, get_json, offline_hex, root, sanitize};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    path::PathBuf,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

const SCOPE: &str = "XboxLive.signin offline_access";
const TENANT: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0";

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Account {
    pub id: String,
    pub name: String,
    pub kind: String, // "microsoft" | "offline"
    #[serde(default)]
    pub access_token: String,
    #[serde(default)]
    pub refresh_token: String,
    #[serde(default)]
    pub expires_at: u64,
    #[serde(default)]
    pub client_id: String,
    #[serde(default)]
    pub skin_url: Option<String>,
    #[serde(default)]
    pub variant: String,
}

/// Lo único que ve la interfaz: nunca viajan tokens al frontend.
#[derive(Serialize)]
pub struct AccountInfo {
    id: String,
    name: String,
    kind: String,
}

impl From<&Account> for AccountInfo {
    fn from(a: &Account) -> Self {
        AccountInfo { id: a.id.clone(), name: a.name.clone(), kind: a.kind.clone() }
    }
}

fn accounts_path() -> PathBuf {
    root().join("accounts.json")
}

fn load() -> Vec<Account> {
    std::fs::read_to_string(accounts_path())
    .ok()
    .and_then(|s| serde_json::from_str(&s).ok())
    .unwrap_or_default()
}

fn save(v: &[Account]) -> Result<(), String> {
    let p = accounts_path();
    if let Some(d) = p.parent() {
        std::fs::create_dir_all(d).map_err(es)?;
    }
    std::fs::write(&p, serde_json::to_vec_pretty(v).map_err(es)?).map_err(es)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn upsert(acc: Account) -> Result<(), String> {
    let mut v = load();
    v.retain(|a| a.id != acc.id);
    v.push(acc);
    save(&v)
}

pub fn skin_path(id: &str) -> PathBuf {
    root().join("skins").join(format!("{}.png", sanitize(id)))
}

#[tauri::command]
pub fn accounts_list() -> Vec<AccountInfo> {
    load().iter().map(AccountInfo::from).collect()
}

#[tauri::command]
pub fn account_add_offline(name: String) -> Result<AccountInfo, String> {
    let name = name.trim().to_string();
    if name.len() < 3 || name.len() > 16 || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err("El nick debe tener 3-16 caracteres (letras, números o _)".into());
    }
    let acc = Account {
        id: offline_hex(&name),
        name,
        kind: "offline".into(),
        access_token: "0".into(),
        variant: "classic".into(),
        ..Default::default()
    };
    upsert(acc.clone())?;
    Ok(AccountInfo::from(&acc))
}

#[tauri::command]
pub fn account_remove(id: String) -> Result<(), String> {
    let mut v = load();
    v.retain(|a| a.id != id);
    save(&v)?;
    let _ = std::fs::remove_file(skin_path(&id));
    Ok(())
}

// ───────────── Microsoft ─────────────

fn xerr(v: &Value) -> String {
    match v["XErr"].as_u64() {
        Some(2148916233) => "Esta cuenta Microsoft no tiene perfil de Xbox. Créalo en xbox.com y vuelve a intentar.".into(),
        Some(2148916238) => "Cuenta de menor de edad: un adulto debe añadirla a una familia de Microsoft.".into(),
        _ => format!("Error de autenticación: {v}"),
    }
}

async fn post_json(url: &str, body: &Value) -> Result<Value, String> {
    let r = client().post(url).json(body).send().await.map_err(es)?;
    let ok = r.status().is_success();
    let v: Value = r.json().await.map_err(es)?;
    if ok { Ok(v) } else { Err(xerr(&v)) }
}

/// Token de Microsoft → Xbox Live → XSTS → Minecraft + perfil.
async fn mc_login(ms_access: &str) -> Result<Account, String> {
    let xbl = post_json(
        "https://user.auth.xboxlive.com/user/authenticate",
        &json!({
            "Properties": {"AuthMethod": "RPS", "SiteName": "user.auth.xboxlive.com", "RpsTicket": format!("d={ms_access}")},
               "RelyingParty": "http://auth.xboxlive.com", "TokenType": "JWT"
        }),
    )
    .await?;
    let xbl_token = xbl["Token"].as_str().ok_or("Xbox Live no devolvió token")?;
    let uhs = xbl["DisplayClaims"]["xui"][0]["uhs"].as_str().ok_or("Xbox Live no devolvió uhs")?;

    let xsts = post_json(
        "https://xsts.auth.xboxlive.com/xsts/authorize",
        &json!({
            "Properties": {"SandboxId": "RETAIL", "UserTokens": [xbl_token]},
            "RelyingParty": "rp://api.minecraftservices.com/", "TokenType": "JWT"
        }),
    )
    .await?;
    let xsts_token = xsts["Token"].as_str().ok_or("XSTS no devolvió token")?;

    let mc = post_json(
        "https://api.minecraftservices.com/authentication/login_with_xbox",
        &json!({"identityToken": format!("XBL3.0 x={uhs};{xsts_token}")}),
    )
    .await?;
    let mc_token = mc["access_token"].as_str().ok_or("Minecraft no devolvió token")?.to_string();
    let expires = mc["expires_in"].as_u64().unwrap_or(86400);

    let r = client().get("https://api.minecraftservices.com/minecraft/profile").bearer_auth(&mc_token).send().await.map_err(es)?;
    if r.status().as_u16() == 404 {
        return Err("Esta cuenta no tiene Minecraft Java Edition.".into());
    }
    let prof: Value = r.error_for_status().map_err(es)?.json().await.map_err(es)?;
    let (skin_url, variant) = active_skin(&prof);
    Ok(Account {
        id: prof["id"].as_str().ok_or("Perfil sin id")?.to_string(),
       name: prof["name"].as_str().ok_or("Perfil sin nombre")?.to_string(),
       kind: "microsoft".into(),
       access_token: mc_token,
       expires_at: now() + expires.saturating_sub(60),
       skin_url,
       variant,
       ..Default::default()
    })
}

fn active_skin(prof: &Value) -> (Option<String>, String) {
    let s = prof["skins"].as_array().and_then(|a| a.iter().find(|s| s["state"] == "ACTIVE"));
    (
        s.and_then(|s| s["url"].as_str()).map(String::from),
     s.and_then(|s| s["variant"].as_str()).map(|v| v.to_lowercase()).unwrap_or_else(|| "classic".into()),
    )
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCode {
    user_code: String,
    verification_uri: String,
    device_code: String,
    interval: u64,
    expires_in: u64,
}

#[tauri::command]
pub async fn ms_login_start(client_id: String) -> Result<DeviceCode, String> {
    if client_id.trim().is_empty() {
        return Err("Falta el Client ID de Azure (src/config.ts)".into());
    }
    let v: Value = client()
    .post(format!("{TENANT}/devicecode"))
    .form(&[("client_id", client_id.as_str()), ("scope", SCOPE)])
    .send()
    .await
    .map_err(es)?
    .json()
    .await
    .map_err(es)?;
    if let Some(e) = v["error_description"].as_str() {
        return Err(e.to_string());
    }
    let g = |k: &str| v[k].as_str().unwrap_or("").to_string();
    Ok(DeviceCode {
        user_code: g("user_code"),
       verification_uri: g("verification_uri"),
       device_code: g("device_code"),
       interval: v["interval"].as_u64().unwrap_or(5),
       expires_in: v["expires_in"].as_u64().unwrap_or(900),
    })
}

#[tauri::command]
pub async fn ms_login_poll(client_id: String, device_code: String, interval: u64, expires_in: u64) -> Result<AccountInfo, String> {
    let mut wait = interval.max(3);
    let deadline = now() + expires_in;
    loop {
        tokio::time::sleep(Duration::from_secs(wait)).await;
        if now() > deadline {
            return Err("El código expiró, inténtalo de nuevo.".into());
        }
        let v: Value = client()
        .post(format!("{TENANT}/token"))
        .form(&[
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
              ("client_id", client_id.as_str()),
              ("device_code", device_code.as_str()),
        ])
        .send()
        .await
        .map_err(es)?
        .json()
        .await
        .map_err(es)?;
        match v["error"].as_str() {
            Some("authorization_pending") => continue,
            Some("slow_down") => {
                wait += 5;
                continue;
            }
            Some(_) => return Err(v["error_description"].as_str().unwrap_or("Error al iniciar sesión").to_string()),
            None => {
                let ms = v["access_token"].as_str().ok_or("Microsoft no devolvió token")?;
                let mut acc = mc_login(ms).await?;
                acc.refresh_token = v["refresh_token"].as_str().unwrap_or("").to_string();
                acc.client_id = client_id.clone();
                upsert(acc.clone())?;
                return Ok(AccountInfo::from(&acc));
            }
        }
    }
}

/// Devuelve la cuenta lista para jugar, refrescando el token si hace falta.
pub async fn ensure_token(id: &str) -> Result<Account, String> {
    let acc = load().into_iter().find(|a| a.id == id).ok_or("Cuenta no encontrada. Elige o crea una en «Cuentas».")?;
    if acc.kind != "microsoft" || acc.expires_at > now() + 120 {
        return Ok(acc);
    }
    let v: Value = client()
    .post(format!("{TENANT}/token"))
    .form(&[
        ("grant_type", "refresh_token"),
          ("client_id", acc.client_id.as_str()),
          ("refresh_token", acc.refresh_token.as_str()),
          ("scope", SCOPE),
    ])
    .send()
    .await
    .map_err(es)?
    .json()
    .await
    .map_err(es)?;
    let ms = v["access_token"].as_str().ok_or("La sesión expiró: vuelve a iniciar sesión con Microsoft.")?;
    let mut n = mc_login(ms).await?;
    n.refresh_token = v["refresh_token"].as_str().unwrap_or(&acc.refresh_token).to_string();
    n.client_id = acc.client_id.clone();
    upsert(n.clone())?;
    Ok(n)
}

// ───────────── Skins ─────────────

fn png_ok(b: &[u8]) -> bool {
    if b.len() < 24 || &b[..8] != b"\x89PNG\r\n\x1a\n" {
        return false;
    }
    let w = u32::from_be_bytes([b[16], b[17], b[18], b[19]]);
    let h = u32::from_be_bytes([b[20], b[21], b[22], b[23]]);
    w == 64 && (h == 64 || h == 32)
}

#[derive(Serialize)]
pub struct SkinInfo {
    src: String,
    variant: String,
}

#[tauri::command]
pub fn get_skin(id: String) -> Option<SkinInfo> {
    let acc = load().into_iter().find(|a| a.id == id)?;
    if acc.kind == "microsoft" {
        return acc.skin_url.map(|u| SkinInfo { src: u.replacen("http://", "https://", 1), variant: acc.variant });
    }
    let b = std::fs::read(skin_path(&id)).ok()?;
    Some(SkinInfo { src: format!("data:image/png;base64,{}", B64.encode(b)), variant: "classic".into() })
}

fn write_skin(id: &str, bytes: &[u8]) -> Result<(), String> {
    if !png_ok(bytes) {
        return Err("La skin debe ser un PNG de 64x64 (o 64x32).".into());
    }
    let p = skin_path(id);
    std::fs::create_dir_all(p.parent().unwrap()).map_err(es)?;
    std::fs::write(p, bytes).map_err(es)
}

#[tauri::command]
pub fn skin_from_file(id: String, path: String) -> Result<(), String> {
    write_skin(&id, &std::fs::read(&path).map_err(es)?)
}

/// Copia la skin de un jugador premium (por nick) para usarla en una cuenta offline.
#[tauri::command]
pub async fn skin_from_player(id: String, name: String) -> Result<(), String> {
    let name = name.trim();
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err("Nick inválido".into());
    }
    let r = client().get(format!("https://api.mojang.com/users/profiles/minecraft/{name}")).send().await.map_err(es)?;
    if !r.status().is_success() {
        return Err("No encontré a ese jugador.".into());
    }
    let p: Value = r.json().await.map_err(es)?;
    let uuid = p["id"].as_str().ok_or("No encontré a ese jugador.")?;
    let s = get_json(&format!("https://sessionserver.mojang.com/session/minecraft/profile/{uuid}")).await?;
    let tex = s["properties"]
    .as_array()
    .and_then(|a| a.iter().find(|x| x["name"] == "textures"))
    .and_then(|x| x["value"].as_str())
    .ok_or("Ese jugador no tiene textura.")?;
    let t: Value = serde_json::from_slice(&B64.decode(tex).map_err(es)?).map_err(es)?;
    let url = t["textures"]["SKIN"]["url"].as_str().ok_or("Ese jugador usa la skin por defecto.")?;
    write_skin(&id, &fetch_bytes(&url.replacen("http://", "https://", 1)).await?)
}

/// Sube una skin a la cuenta premium (la ve todo el mundo, en cualquier servidor).
#[tauri::command]
pub async fn ms_upload_skin(id: String, path: String, variant: String) -> Result<(), String> {
    let acc = ensure_token(&id).await?;
    let b = std::fs::read(&path).map_err(es)?;
    if !png_ok(&b) {
        return Err("La skin debe ser un PNG de 64x64 (o 64x32).".into());
    }
    let part = reqwest::multipart::Part::bytes(b).file_name("skin.png").mime_str("image/png").map_err(es)?;
    let form = reqwest::multipart::Form::new()
    .text("variant", if variant == "slim" { "slim" } else { "classic" })
    .part("file", part);
    let r = client()
    .post("https://api.minecraftservices.com/minecraft/profile/skins")
    .bearer_auth(&acc.access_token)
    .multipart(form)
    .send()
    .await
    .map_err(es)?;
    if !r.status().is_success() {
        return Err(format!("Mojang rechazó la skin ({})", r.status()));
    }
    let prof: Value = r.json().await.map_err(es)?;
    let (skin_url, v) = active_skin(&prof);
    let mut n = acc;
    n.skin_url = skin_url;
    n.variant = v;
    upsert(n)
}
