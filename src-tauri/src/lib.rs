use futures::{stream, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    fs::File,
    path::{Path, PathBuf},
    process::Stdio,
    sync::OnceLock,
};
use tauri::{AppHandle, Emitter};
use tokio::{
    fs,
    io::{AsyncBufReadExt, BufReader},
    process::Command,
};

mod auth;
mod cosmetics_db;

const OS: &str = if cfg!(target_os = "windows") {
    "windows"
} else if cfg!(target_os = "macos") {
    "osx"
} else {
    "linux"
};
const MANIFEST: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

// Flags de JVM pensadas para PvP: pausas de GC cortas = menos micro-stutters.
const PVP_FLAGS: &[&str] = &[
    "-XX:+UnlockExperimentalVMOptions",
"-XX:+UseG1GC",
"-XX:G1NewSizePercent=20",
"-XX:G1ReservePercent=20",
"-XX:MaxGCPauseMillis=50",
"-XX:G1HeapRegionSize=32M",
"-XX:+DisableExplicitGC",
"-XX:+ParallelRefProcEnabled",
"-XX:+PerfDisableSharedMem",
];

// ───────────────────────── utilidades ─────────────────────────

pub(crate) fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn s(p: &Path) -> String {
    p.to_string_lossy().to_string()
}

pub(crate) fn root() -> PathBuf {
    directories::BaseDirs::new()
    .map(|d| d.data_dir().join("rixity"))
    .unwrap_or_else(|| PathBuf::from("rixity"))
}

pub(crate) fn sanitize(name: &str) -> String {
    name.chars()
    .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
    .collect()
}

pub(crate) fn client() -> &'static reqwest::Client {
    static C: OnceLock<reqwest::Client> = OnceLock::new();
    C.get_or_init(|| {
        reqwest::Client::builder()
        .user_agent("rixity/RixityLauncher/0.1 (grupo privado)")
        .build()
        .expect("cliente http")
    })
}

#[derive(Clone, Serialize)]
struct Progress {
    stage: String,
    done: usize,
    total: usize,
}

fn emit(app: &AppHandle, stage: &str, done: usize, total: usize) {
    let _ = app.emit(
        "progress",
        Progress {
            stage: stage.into(),
                     done,
                     total,
        },
    );
}

pub(crate) async fn get_json(url: &str) -> Result<Value, String> {
    client()
    .get(url)
    .send()
    .await
    .map_err(es)?
    .error_for_status()
    .map_err(es)?
    .json()
    .await
    .map_err(es)
}

pub(crate) async fn fetch_bytes(url: &str) -> Result<Vec<u8>, String> {
    let b = client()
    .get(url)
    .send()
    .await
    .map_err(es)?
    .error_for_status()
    .map_err(es)?
    .bytes()
    .await
    .map_err(es)?;
    Ok(b.to_vec())
}

/// Descarga con 3 reintentos. Escribe a `.part` y renombra, así nunca queda un archivo a medias.
async fn download(url: &str, dest: &Path) -> Result<(), String> {
    if dest.exists() {
        return Ok(());
    }
    if let Some(p) = dest.parent() {
        fs::create_dir_all(p).await.map_err(es)?;
    }
    let mut last = String::new();
    for _ in 0..3 {
        match fetch_bytes(url).await {
            Ok(bytes) => {
                let mut tmp = dest.as_os_str().to_owned();
                tmp.push(".part");
                let tmp = PathBuf::from(tmp);
                fs::write(&tmp, &bytes).await.map_err(es)?;
                return fs::rename(&tmp, dest).await.map_err(es);
            }
            Err(e) => last = e,
        }
    }
    Err(format!("Falló la descarga de {url}: {last}"))
}

async fn download_many(
    app: &AppHandle,
    stage: &str,
    items: Vec<(String, PathBuf)>,
) -> Result<(), String> {
    let total = items.len();
    emit(app, stage, 0, total);
    let mut done = 0;
    let mut tasks = stream::iter(items)
    .map(|(u, p)| async move { download(&u, &p).await })
    .buffer_unordered(24);
    while let Some(r) = tasks.next().await {
        r?;
        done += 1;
        if done % 10 == 0 || done == total {
            emit(app, stage, done, total);
        }
    }
    Ok(())
}

// ───────────────────────── reglas de Mojang ─────────────────────────

fn allowed(rules: Option<&Value>) -> bool {
    let Some(rules) = rules.and_then(|r| r.as_array()) else {
        return true;
    };
    let mut ok = false;
    for r in rules {
        let mut m = true;
        if let Some(os) = r.get("os") {
            if let Some(n) = os.get("name").and_then(|v| v.as_str()) {
                if n != OS {
                    m = false;
                }
            }
            if let Some(a) = os.get("arch").and_then(|v| v.as_str()) {
                if a == "x86" && cfg!(target_pointer_width = "64") {
                    m = false;
                }
            }
            if os.get("version").is_some() && OS != "windows" {
                m = false;
            }
        }
        if r.get("features").is_some() {
            m = false; // demo, resolución custom, quick play… todo desactivado
        }
        if m {
            ok = r["action"] == "allow";
        }
    }
    ok
}

fn maven_path(name: &str) -> String {
    let p: Vec<&str> = name.split(':').collect();
    let g = p[0].replace('.', "/");
    let (a, v) = (p[1], p[2]);
    let cls = p.get(3).map(|c| format!("-{c}")).unwrap_or_default();
    format!("{g}/{a}/{v}/{a}-{v}{cls}.jar")
}

struct Libs {
    cp: Vec<PathBuf>,
    dl: Vec<(String, PathBuf)>,
    natives: Vec<PathBuf>,
}

/// group:artifact[:classifier] — sin versión, para que la versión del hijo (Forge/Fabric) gane.
fn lib_key(name: &str) -> String {
    let p: Vec<&str> = name.split(':').collect();
    if p.len() >= 4 {
        format!("{}:{}:{}", p[0], p[1], p[3])
    } else {
        format!("{}:{}", p[0], p.get(1).unwrap_or(&""))
    }
}

fn resolve_libs(vj: &Value) -> Libs {
    let dir = root().join("libraries");
    let mut r = Libs {
        cp: vec![],
        dl: vec![],
        natives: vec![],
    };
    let mut seen: HashSet<String> = HashSet::new();
    for l in vj["libraries"].as_array().into_iter().flatten() {
        if !allowed(l.get("rules")) {
            continue;
        }
        if let Some(n) = l["name"].as_str() {
            if !seen.insert(lib_key(n)) {
                continue;
            }
        }
        let art = &l["downloads"]["artifact"];
        if let (Some(p), Some(u)) = (art["path"].as_str(), art["url"].as_str()) {
            let path = dir.join(p);
            if !u.is_empty() {
                r.dl.push((u.to_string(), path.clone()));
                r.cp.push(path);
            } else if path.is_file() {
                r.cp.push(path); // jar generado por el instalador de Forge
            }
        } else if let Some(name) = l["name"].as_str() {
            let p = maven_path(name);
            let path = dir.join(&p);
            if let Some(base) = l["url"].as_str() {
                r.dl.push((format!("{base}{p}"), path.clone()));
                r.cp.push(path);
            } else if path.is_file() {
                r.cp.push(path); // p. ej. forge-universal.jar de Forge antiguo
            }
        }
        // versiones <= 1.18: los natives van aparte y se extraen
        if let Some(c) = l["natives"][OS].as_str() {
            let c = c.replace("${arch}", "64");
            let n = &l["downloads"]["classifiers"][c.as_str()];
            if let (Some(p), Some(u)) = (n["path"].as_str(), n["url"].as_str()) {
                let path = dir.join(p);
                r.dl.push((u.to_string(), path.clone()));
                r.natives.push(path);
            }
        }
    }
    r
}

fn extract_natives(jars: &[PathBuf], dir: &Path) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(es)?;
    for j in jars {
        let mut z = zip::ZipArchive::new(File::open(j).map_err(es)?).map_err(es)?;
        for i in 0..z.len() {
            let mut e = z.by_index(i).map_err(es)?;
            if e.is_dir() || e.name().starts_with("META-INF") {
                continue;
            }
            let Some(name) = Path::new(e.name()).file_name().map(|n| n.to_owned()) else {
                continue;
            };
            let mut out = File::create(dir.join(name)).map_err(es)?;
            std::io::copy(&mut e, &mut out).map_err(es)?;
        }
    }
    Ok(())
}

// ───────────────────────── versión, assets, Java ─────────────────────────

async fn load_version(id: &str) -> Result<Value, String> {
    let f = root().join("versions").join(id).join(format!("{id}.json"));
    if let Ok(txt) = std::fs::read_to_string(&f) {
        if let Ok(v) = serde_json::from_str(&txt) {
            return Ok(v);
        }
    }
    let m = get_json(MANIFEST).await?;
    let url = m["versions"]
    .as_array()
    .and_then(|a| a.iter().find(|v| v["id"] == id))
    .and_then(|v| v["url"].as_str())
    .ok_or(format!("La versión {id} no existe"))?
    .to_string();
    let v = get_json(&url).await?;
    fs::create_dir_all(f.parent().unwrap()).await.map_err(es)?;
    fs::write(&f, serde_json::to_vec(&v).map_err(es)?)
    .await
    .map_err(es)?;
    Ok(v)
}

/// Mezcla un perfil hijo (Fabric/Forge, con `inheritsFrom`) sobre el JSON de vanilla.
fn merge_profile(base: &mut Value, prof: &Value) {
    if let Some(m) = prof.get("mainClass") {
        base["mainClass"] = m.clone();
    }
    if let Some(m) = prof.get("minecraftArguments") {
        base["minecraftArguments"] = m.clone();
    }
    if let Some(id) = prof.get("id") {
        base["id"] = id.clone();
    }
    let mut libs = prof["libraries"].as_array().cloned().unwrap_or_default();
    libs.extend(base["libraries"].as_array().cloned().unwrap_or_default());
    base["libraries"] = Value::Array(libs);
    if let Some(pa) = prof.get("arguments") {
        if base.get("arguments").is_none() {
            base["arguments"] = pa.clone();
        } else {
            for k in ["game", "jvm"] {
                if let (Some(extra), Some(dst)) = (
                    pa[k].as_array(),
                                                   base["arguments"][k].as_array_mut(),
                ) {
                    dst.extend(extra.iter().cloned());
                }
            }
        }
    }
}

async fn apply_fabric(vj: &mut Value, mc: &str) -> Result<(), String> {
    let list = get_json(&format!("https://meta.fabricmc.net/v2/versions/loader/{mc}")).await?;
    let loader = list
    .as_array()
    .and_then(|a| {
        a.iter()
        .find(|e| e["loader"]["stable"] == true)
        .or(a.first())
    })
    .and_then(|e| e["loader"]["version"].as_str())
    .ok_or("Fabric no soporta esta versión de Minecraft")?
    .to_string();
    let prof = get_json(&format!(
        "https://meta.fabricmc.net/v2/versions/loader/{mc}/{loader}/profile/json"
    ))
    .await?;
    let keep_id = vj["id"].clone();
    merge_profile(vj, &prof);
    vj["id"] = keep_id;
    Ok(())
}

/// Busca un perfil de Forge ya instalado para esa versión de Minecraft.
fn find_forge_id(mc: &str) -> Option<String> {
    let mut best: Option<(std::time::SystemTime, String)> = None;
    for e in std::fs::read_dir(root().join("versions")).ok()?.flatten() {
        let n = e.file_name().to_string_lossy().to_string();
        let low = n.to_lowercase();
        if n.starts_with(&format!("{mc}-"))
            && low.contains("forge")
            && !low.contains("neoforge")
            && e.path().join(format!("{n}.json")).is_file()
            {
                let t = e
                .metadata()
                .and_then(|m| m.modified())
                .unwrap_or(std::time::UNIX_EPOCH);
                if best.as_ref().map_or(true, |b| t > b.0) {
                    best = Some((t, n));
                }
            }
    }
    best.map(|b| b.1)
}

/// Descarga el instalador oficial de Forge y lo ejecuta en modo headless sobre nuestra carpeta.
async fn ensure_forge(app: &AppHandle, mc: &str, java: &Path) -> Result<String, String> {
    if let Some(id) = find_forge_id(mc) {
        return Ok(id);
    }
    emit(app, "Buscando versión de Forge", 0, 1);
    let promos =
    get_json("https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json")
    .await?;
    let (rk, lk) = (format!("{mc}-recommended"), format!("{mc}-latest"));
    let ver = promos["promos"][rk.as_str()]
    .as_str()
    .or(promos["promos"][lk.as_str()].as_str())
    .ok_or(format!("Forge no tiene versión para Minecraft {mc}"))?
    .to_string();

    let base = "https://maven.minecraftforge.net/net/minecraftforge/forge";
    let installer = root()
    .join("forge")
    .join(format!("{mc}-{ver}-installer.jar"));
    let urls = [
        format!("{base}/{mc}-{ver}/forge-{mc}-{ver}-installer.jar"),
            format!("{base}/{mc}-{ver}-{mc}/forge-{mc}-{ver}-{mc}-installer.jar"), // 1.7.10 – 1.8.9
    ];
    emit(app, "Descargando instalador de Forge", 0, 1);
    let mut got = false;
    for u in &urls {
        if download(u, &installer).await.is_ok() {
            got = true;
            break;
        }
    }
    if !got {
        return Err(format!(
            "No pude descargar el instalador de Forge {ver} para {mc}"
        ));
    }

    let r = root();
    let lp = r.join("launcher_profiles.json"); // el instalador lo exige
    if !lp.exists() {
        fs::write(&lp, r#"{"profiles":{},"settings":{},"version":3}"#)
        .await
        .map_err(es)?;
    }
    emit(
        app,
         "Instalando Forge (puede tardar un par de minutos)",
         0,
         1,
    );
    let mut child = Command::new(java)
    .arg("-Djava.awt.headless=true")
    .arg("-jar")
    .arg(&installer)
    .arg("--installClient")
    .arg(&r)
    .stdout(Stdio::piped())
    .stderr(Stdio::piped())
    .spawn()
    .map_err(|e| format!("No pude ejecutar el instalador de Forge: {e}"))?;
    if let Some(o) = child.stdout.take() {
        tauri::async_runtime::spawn(pipe(app.clone(), o));
    }
    if let Some(o) = child.stderr.take() {
        tauri::async_runtime::spawn(pipe(app.clone(), o));
    }
    let st = child.wait().await.map_err(es)?;
    if !st.success() {
        return Err(
            "El instalador de Forge falló. Mira la pestaña Consola para ver el motivo.".into(),
        );
    }
    find_forge_id(mc).ok_or_else(|| {
        "Forge se instaló pero no encuentro su perfil. Mira la Consola.".to_string()
    })
}

async fn ensure_assets(app: &AppHandle, vj: &Value) -> Result<String, String> {
    let id = vj["assetIndex"]["id"].as_str().ok_or("Falta assetIndex")?;
    let url = vj["assetIndex"]["url"]
    .as_str()
    .ok_or("Falta assetIndex.url")?;
    let dir = root().join("assets");
    let idx_path = dir.join("indexes").join(format!("{id}.json"));
    download(url, &idx_path).await?;
    let idx: Value =
    serde_json::from_str(&std::fs::read_to_string(&idx_path).map_err(es)?).map_err(es)?;
    let mut uniq: HashMap<String, (String, PathBuf)> = HashMap::new();
    for (_, o) in idx["objects"].as_object().into_iter().flatten() {
        if let Some(h) = o["hash"].as_str() {
            let u = format!("https://resources.download.minecraft.net/{}/{h}", &h[..2]);
            uniq.insert(
                h.to_string(),
                        (u, dir.join("objects").join(&h[..2]).join(h)),
            );
        }
    }
    download_many(app, "Descargando assets", uniq.into_values().collect()).await?;
    Ok(id.to_string())
}

fn find_java(dir: &Path) -> Option<PathBuf> {
    let exe = if cfg!(windows) { "java.exe" } else { "java" };
    let direct = dir.join("bin").join(exe);
    if direct.is_file() {
        return Some(direct);
    }
    for e in std::fs::read_dir(dir).ok()?.flatten() {
        let p = e.path().join("bin").join(exe);
        if p.is_file() {
            return Some(p);
        }
        let m = e.path().join("Contents/Home/bin").join(exe);
        if m.is_file() {
            return Some(m);
        }
    }
    None
}

async fn ensure_java(app: &AppHandle, major: u64) -> Result<PathBuf, String> {
    let dir = root().join("runtimes").join(format!("java{major}"));
    if let Some(j) = find_java(&dir) {
        return Ok(j);
    }
    emit(app, &format!("Descargando Java {major}"), 0, 1);
    let (os, ext) = match OS {
        "windows" => ("windows", "zip"),
        "osx" => ("mac", "tar.gz"),
        _ => ("linux", "tar.gz"),
    };
    let arch = if cfg!(target_arch = "aarch64") {
        "aarch64"
    } else {
        "x64"
    };
    let url = format!(
        "https://api.adoptium.net/v3/binary/latest/{major}/ga/{os}/{arch}/jre/hotspot/normal/eclipse"
    );
    let archive = root().join("runtimes").join(format!("java{major}.{ext}"));
    let _ = std::fs::remove_file(&archive);
    download(&url, &archive).await?;
    emit(app, &format!("Instalando Java {major}"), 0, 1);

    let (a, d) = (archive.clone(), dir.clone());
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        std::fs::create_dir_all(&d).map_err(es)?;
        let f = File::open(&a).map_err(es)?;
        if a.to_string_lossy().ends_with(".zip") {
            zip::ZipArchive::new(f).map_err(es)?.extract(&d).map_err(es)
        } else {
            let mut ar = tar::Archive::new(flate2::read::GzDecoder::new(f));
            ar.set_preserve_permissions(true);
            ar.unpack(&d).map_err(es)
        }
    })
    .await
    .map_err(es)??;
    let _ = std::fs::remove_file(&archive);
    find_java(&dir)
    .ok_or_else(|| "No encontré el ejecutable de Java tras instalarlo".to_string())
}

// ───────────────────────── argumentos ─────────────────────────

fn subst(t: &str, v: &HashMap<&str, String>) -> String {
    let mut o = t.to_string();
    for (k, val) in v {
        o = o.replace(&format!("${{{k}}}"), val);
    }
    o
}

fn collect_args(vj: &Value, kind: &str, vars: &HashMap<&str, String>) -> Vec<String> {
    let mut out = vec![];
    for a in vj["arguments"][kind].as_array().into_iter().flatten() {
        match a {
            Value::String(t) => out.push(subst(t, vars)),
            Value::Object(_) if allowed(a.get("rules")) => match &a["value"] {
                Value::String(t) => out.push(subst(t, vars)),
                Value::Array(l) => {
                    for x in l.iter().filter_map(|x| x.as_str()) {
                        out.push(subst(x, vars));
                    }
                }
                _ => {}
            },
            _ => {}
        }
    }
    out
}

fn has_cmd(name: &str) -> bool {
    std::env::var_os("PATH")
    .map(|p| std::env::split_paths(&p).any(|d| d.join(name).is_file()))
    .unwrap_or(false)
}

pub(crate) fn offline_hex(name: &str) -> String {
    let mut b = md5::compute(format!("OfflinePlayer:{name}")).0;
    b[6] = (b[6] & 0x0f) | 0x30;
    b[8] = (b[8] & 0x3f) | 0x80;
    b.iter().map(|x| format!("{x:02x}")).collect()
}

async fn pipe<R: tokio::io::AsyncRead + Unpin + Send + 'static>(app: AppHandle, r: R) {
    let mut lines = BufReader::new(r).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        let _ = app.emit("game-log", line);
    }
}

// ───────────────────────── comandos ─────────────────────────

#[derive(Serialize, Deserialize)]
struct VersionEntry {
    id: String,
    #[serde(rename = "type")]
    kind: String,
}

#[tauri::command]
async fn get_versions() -> Result<Vec<VersionEntry>, String> {
    let m = get_json(MANIFEST).await?;
    serde_json::from_value(m["versions"].clone()).map_err(es)
}

#[tauri::command]
fn offline_uuid(name: String) -> String {
    let h = offline_hex(&name);
    format!(
        "{}-{}-{}-{}-{}",
        &h[0..8],
        &h[8..12],
        &h[12..16],
        &h[16..20],
        &h[20..]
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LaunchReq {
    instance: String,
    version: String,
    loader: String,
    account_id: String,
    ram_mb: u32,
    pvp_flags: bool,
    gamemode: bool,
    #[serde(default)]
    server: Option<String>,
}

fn total_ram_mb() -> u64 {
    let mut sys = sysinfo::System::new();
    sys.refresh_memory();
    sys.total_memory() / 1024 / 1024
}

#[tauri::command]
fn system_ram() -> u64 {
    total_ram_mb()
}

fn has_mod(dir: &Path, needle: &str) -> bool {
    std::fs::read_dir(dir)
    .map(|d| {
        d.flatten()
        .any(|e| e.file_name().to_string_lossy().to_lowercase().contains(needle))
    })
    .unwrap_or(false)
}

/// Cuenta offline con skin propia: la dejamos donde CustomSkinLoader la busca.
async fn sync_offline_skin(
    app: &AppHandle,
    acc: &auth::Account,
    req: &LaunchReq,
    game_dir: &Path,
) {
    let src = auth::skin_path(&acc.id);
    if !src.is_file() {
        return;
    }
    let dst = game_dir.join("CustomSkinLoader/LocalSkin/skins");
    if std::fs::create_dir_all(&dst).is_ok() {
        let _ = std::fs::copy(&src, dst.join(format!("{}.png", acc.name)));
    }
    if req.loader != "vanilla" && !has_mod(&game_dir.join("mods"), "customskinloader") {
        emit(app, "Instalando CustomSkinLoader (skin offline)", 0, 1);
        let _ = install_mod(
            "customskinloader".into(),
                            req.version.clone(),
                            req.loader.clone(),
                            req.instance.clone(),
        )
        .await;
    }
}

#[tauri::command]
async fn launch(app: AppHandle, req: LaunchReq) -> Result<(), String> {
    let r = root();
    emit(&app, "Comprobando cuenta", 0, 1);
    let acc = auth::ensure_token(&req.account_id).await?;

    emit(&app, "Leyendo versión", 0, 1);
    let vanilla = load_version(&req.version).await?;
    let major = vanilla["javaVersion"]["majorVersion"].as_u64().unwrap_or(8);
    let java = ensure_java(&app, major).await?;

    emit(&app, "Descargando cliente", 0, 1);
    let jar = r
    .join("versions")
    .join(&req.version)
    .join(format!("{}.jar", req.version));
    let jar_url = vanilla["downloads"]["client"]["url"]
    .as_str()
    .ok_or("Falta client.jar")?;
    download(jar_url, &jar).await?;

    let mut vj = vanilla.clone();
    match req.loader.as_str() {
        "fabric" => apply_fabric(&mut vj, &req.version).await?,
        "forge" => {
            let fid = ensure_forge(&app, &req.version, &java).await?;
            let prof = load_version(&fid).await?;
            merge_profile(&mut vj, &prof);
        }
        _ => {}
    }

    let libs = resolve_libs(&vj);
    download_many(&app, "Descargando librerías", libs.dl.clone()).await?;
    let assets_id = ensure_assets(&app, &vj).await?;

    let game_dir = r.join("instances").join(sanitize(&req.instance));
    fs::create_dir_all(&game_dir).await.map_err(es)?;
    let natives_dir = r.join("natives").join(&req.version);
    extract_natives(&libs.natives, &natives_dir)?;
    if acc.kind == "offline" {
        sync_offline_skin(&app, &acc, &req, &game_dir).await;
    }

    let sep = if cfg!(windows) { ";" } else { ":" };
    let mut cpv: Vec<String> = libs.cp.iter().map(|p| s(p)).collect();
    cpv.push(s(&jar));
    let cp = cpv.join(sep);

    let user_type = if acc.kind == "microsoft" {
        "msa"
    } else {
        "legacy"
    };
    let vars: HashMap<&str, String> = HashMap::from([
        ("auth_player_name", acc.name.clone()),
                                                    (
                                                        "version_name",
                                                     vj["id"].as_str().unwrap_or(&req.version).to_string(),
                                                    ),
                                                    ("game_directory", s(&game_dir)),
                                                    ("assets_root", s(&r.join("assets"))),
                                                    ("assets_index_name", assets_id),
                                                    ("auth_uuid", acc.id.clone()),
                                                    ("auth_access_token", acc.access_token.clone()),
                                                    ("auth_session", acc.access_token.clone()),
                                                    ("user_type", user_type.to_string()),
                                                    ("auth_user_type", user_type.to_string()),
                                                    (
                                                        "version_type",
                                                     vj["type"].as_str().unwrap_or("release").to_string(),
                                                    ),
                                                    ("user_properties", "{}".to_string()),
                                                    ("natives_directory", s(&natives_dir)),
                                                    ("launcher_name", "RixityLauncher".to_string()),
                                                    ("launcher_version", "0.2.0".to_string()),
                                                    ("classpath", cp.clone()),
                                                    ("classpath_separator", sep.to_string()),
                                                    ("library_directory", s(&r.join("libraries"))),
                                                    ("clientid", String::new()),
                                                    ("auth_xuid", String::new()),
    ]);

    // RAM: nunca más de lo que realmente tiene el equipo (85 %)
    let cap = ((total_ram_mb() as f64) * 0.85) as u32;
    let ram = req.ram_mb.clamp(512, cap.max(1024));
    let mut jvm = vec![
        format!("-Xmx{ram}M"),
            format!(
                "-Xms{}M",
                if req.pvp_flags {
                    ram
                } else {
                    ram.min(1024)
                }
            ),
    ];
    if req.pvp_flags {
        jvm.extend(PVP_FLAGS.iter().map(|f| f.to_string()));
    }
    let modern = vj.get("arguments").is_some();
    let mut game: Vec<String> = if modern {
        jvm.extend(collect_args(&vj, "jvm", &vars));
        collect_args(&vj, "game", &vars)
    } else {
        jvm.push(format!("-Djava.library.path={}", s(&natives_dir)));
        jvm.push("-cp".to_string());
        jvm.push(cp);
        vj["minecraftArguments"]
        .as_str()
        .unwrap_or("")
        .split_whitespace()
        .map(|a| subst(a, &vars))
        .collect()
    };

    // entrar directo al servidor
    if let Some(sv) = req
        .server
        .as_ref()
        .map(|x| x.trim().to_string())
        .filter(|x| !x.is_empty())
        {
            let (host, port) = sv
            .split_once(':')
            .map(|(h, p)| (h.to_string(), p.to_string()))
            .unwrap_or((sv.clone(), "25565".to_string()));
            let minor = req
            .version
            .split('.')
            .nth(1)
            .and_then(|m| m.parse::<u32>().ok())
            .unwrap_or(0);
            if !req.version.starts_with("1.") || minor >= 20 {
                game.extend([
                    "--quickPlayMultiplayer".to_string(),
                            format!("{host}:{port}"),
                ]);
            } else {
                game.extend(["--server".to_string(), host, "--port".to_string(), port]);
            }
        }
        let main_class = vj["mainClass"].as_str().ok_or("Falta mainClass")?.to_string();

        emit(&app, "Iniciando Minecraft", 1, 1);
        let mut cmd = if cfg!(target_os = "linux") && req.gamemode && has_cmd("gamemoderun") {
            let mut c = Command::new("gamemoderun");
            c.arg(&java);
            c
        } else {
            Command::new(&java)
        };
        cmd.args(&jvm)
        .arg(main_class)
        .args(&game)
        .current_dir(&game_dir)
        .env("mesa_glthread", "true")
        .env("__GL_THREADED_OPTIMIZATIONS", "1")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

        let mut child = cmd
        .spawn()
        .map_err(|e| format!("No se pudo iniciar Java: {e}"))?;
        if let Some(o) = child.stdout.take() {
            tauri::async_runtime::spawn(pipe(app.clone(), o));
        }
        if let Some(o) = child.stderr.take() {
            tauri::async_runtime::spawn(pipe(app.clone(), o));
        }
        let a = app.clone();
        tauri::async_runtime::spawn(async move {
            let code = child.wait().await.ok().and_then(|s| s.code());
            let _ = a.emit("game-exit", code);
        });
        Ok(())
}

#[tauri::command]
async fn search_mods(query: String, mc: String, loader: String) -> Result<Value, String> {
    let facets = format!("[[\"project_type:mod\"],[\"versions:{mc}\"],[\"categories:{loader}\"]]");
    let v: Value = client()
    .get("https://api.modrinth.com/v2/search")
    .query(&[
        ("query", query.as_str()),
           ("facets", facets.as_str()),
           ("limit", "24"),
           ("index", "downloads"),
    ])
    .send()
    .await
    .map_err(es)?
    .error_for_status()
    .map_err(es)?
    .json()
    .await
    .map_err(es)?;
    Ok(v["hits"].clone())
}

#[tauri::command]
async fn install_mod(
    project: String,
    mc: String,
    loader: String,
    instance: String,
) -> Result<String, String> {
    let versions: Value = client()
    .get(format!(
        "https://api.modrinth.com/v2/project/{project}/version"
    ))
    .query(&[
        ("game_versions", format!("[\"{mc}\"]")),
           ("loaders", format!("[\"{loader}\"]")),
    ])
    .send()
    .await
    .map_err(es)?
    .error_for_status()
    .map_err(es)?
    .json()
    .await
    .map_err(es)?;
    let file = versions
    .get(0)
    .and_then(|v| v["files"].as_array())
    .and_then(|f| f.iter().find(|x| x["primary"] == true).or(f.first()))
    .ok_or(format!(
        "'{project}' no tiene versión para {mc} ({loader})"
    ))?;
    let url = file["url"].as_str().ok_or("Archivo sin url")?.to_string();
    let name = sanitize_file(
        file["filename"]
        .as_str()
        .ok_or("Archivo sin nombre")?,
    );
    let dest = root()
    .join("instances")
    .join(sanitize(&instance))
    .join("mods")
    .join(&name);
    download(&url, &dest).await?;
    Ok(name)
}

fn sanitize_file(n: &str) -> String {
    n.chars()
    .filter(|c| !matches!(c, '/' | '\\' | ':'))
    .collect()
}

#[tauri::command]
fn open_game_dir(instance: String, sub: Option<String>) -> Result<(), String> {
    let mut d = root().join("instances").join(sanitize(&instance));
    if let Some(x) = sub {
        d = d.join(sanitize(&x));
    }
    std::fs::create_dir_all(&d).map_err(es)?;
    let prog = if cfg!(windows) {
        "explorer"
    } else if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    std::process::Command::new(prog).arg(d).spawn().map_err(es)?;
    Ok(())
}

/// Copia un .jar (OptiFine, mods…) a la carpeta mods de la instancia.
#[tauri::command]
fn import_mod_file(instance: String, path: String) -> Result<String, String> {
    let src = PathBuf::from(&path);
    let is_jar = src
    .extension()
    .and_then(|e| e.to_str())
    .map(|e| e.eq_ignore_ascii_case("jar"))
    == Some(true);
    if !src.is_file() || !is_jar {
        return Err("Solo se aceptan archivos .jar".into());
    }
    let name = sanitize_file(
        &src.file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default(),
    );
    let dir = root()
    .join("instances")
    .join(sanitize(&instance))
    .join("mods");
    std::fs::create_dir_all(&dir).map_err(es)?;
    std::fs::copy(&src, dir.join(&name)).map_err(es)?;
    Ok(name)
}

// ───────────────────────── anuncios ─────────────────────────

#[tauri::command]
async fn fetch_ads(url: String) -> Result<Value, String> {
    client()
    .get(&url)
    .timeout(std::time::Duration::from_secs(8))
    .send()
    .await
    .map_err(es)?
    .error_for_status()
    .map_err(es)?
    .json()
    .await
    .map_err(es)
}

/// Ping anónimo de impresión/clic (solo id del anuncio + id aleatorio de instalación).
#[tauri::command]
async fn track_ad(url: String, ad: String, event: String, client_id: String) -> Result<(), String> {
    let _ = client()
    .get(&url)
    .query(&[("ad", ad), ("e", event), ("c", client_id)])
    .timeout(std::time::Duration::from_secs(6))
    .send()
    .await;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
    .plugin(tauri_plugin_opener::init())
    .invoke_handler(tauri::generate_handler![
        get_versions,
        offline_uuid,
        launch,
        search_mods,
        install_mod,
        open_game_dir,
        import_mod_file,
        system_ram,
        fetch_ads,
        track_ad,
        auth::accounts_list,
        auth::account_add_offline,
        auth::account_remove,
        auth::ms_login_start,
        auth::ms_login_poll,
        auth::get_skin,
        auth::skin_from_file,
        auth::skin_from_player,
        auth::ms_upload_skin,
        cosmetics_db::cosmetics_sync,
        cosmetics_db::cosmetics_buy,
        cosmetics_db::cosmetics_equip
    ])
    .run(tauri::generate_context!())
    .expect("error al iniciar Rixity Launcher");
}
