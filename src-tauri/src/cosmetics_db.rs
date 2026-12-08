use serde::Serialize;
use sqlx::{
    mysql::{MySqlPoolOptions, MySqlRow},
    MySqlPool, Row,
};
use std::collections::HashSet;
use std::sync::OnceLock;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbCosmeticState {
    pub role: String,
    pub coins: i64,
    pub owned: Vec<String>,
    pub equipped: String,
}

fn db_url() -> String {
    std::env::var("RIXITY_DB_URL")
    .unwrap_or_else(|_| "mysql://root:1234@127.0.0.1:3306/rixity_launcher".to_string())
}

async fn pool() -> Result<&'static MySqlPool, String> {
    static POOL: OnceLock<MySqlPool> = OnceLock::new();
    if let Some(p) = POOL.get() {
        return Ok(p);
    }
    let created = MySqlPoolOptions::new()
    .max_connections(5)
    .connect(&db_url())
    .await
    .map_err(|e| format!("Error conectando a MariaDB: {e}"))?;
    let _ = POOL.set(created);
    POOL.get()
    .ok_or_else(|| "Pool de MariaDB no inicializado".to_string())
}

fn read_coins(row: &MySqlRow) -> i64 {
    if let Ok(v) = row.try_get::<i64, _>("coins") {
        return v;
    }
    if let Ok(v) = row.try_get::<u64, _>("coins") {
        return v.min(i64::MAX as u64) as i64;
    }
    if let Ok(v) = row.try_get::<i32, _>("coins") {
        return v as i64;
    }
    if let Ok(v) = row.try_get::<u32, _>("coins") {
        return v as i64;
    }
    if let Ok(v) = row.try_get::<f64, _>("coins") {
        return v as i64;
    }
    0
}

fn cosmetic_price(cosmetic_id: &str) -> Result<i64, String> {
    match cosmetic_id {
        "none" | "rixity-starter" => Ok(0),
        "cobalt-cape" => Ok(250),
        "crimson-cape" | "emerald-cape" => Ok(350),
        "rixitymc-champion-cape" => Ok(450),
        "cyber-aura" => Ok(500),
        "solar-aura" => Ok(550),
        "void-halo" | "valentines-heart-halo" => Ok(600),
        "halloween-pumpkin-aura" => Ok(650),
        "christmas-glacier-wings" => Ok(800),
        "phoenix-wings" => Ok(1200),
        "glacier-wings" => Ok(1350),
        "eclipse-cape" => Ok(1500),
        "owner-crown-wings" | "admin-apex-cape" | "owner-hyper-aura" => {
            Err("Exclusivo de Staff (Owner / Admin).".into())
        }
        _ => Err("Cosmético desconocido.".into()),
    }
}

fn is_staff_only(cosmetic_id: &str) -> bool {
    matches!(
        cosmetic_id,
        "owner-crown-wings" | "admin-apex-cape" | "owner-hyper-aura"
    )
}

async fn ensure_user_row(db: &MySqlPool, nick: &str, kind: &str) -> Result<(), String> {
    sqlx::query(
        "INSERT INTO launcher_users (player_nick, account_kind, role, coins, equipped_cosmetic)
    VALUES (?, ?, 'player', 0, 'none')
    ON DUPLICATE KEY UPDATE player_nick = player_nick",
    )
    .bind(nick)
    .bind(kind)
    .execute(db)
    .await
    .map_err(|e| format!("Error creando usuario en BD: {e}"))?;

    sqlx::query(
        "INSERT IGNORE INTO launcher_user_cosmetics (player_nick, account_kind, cosmetic_id)
    VALUES (?, ?, 'none'), (?, ?, 'rixity-starter')",
    )
    .bind(nick)
    .bind(kind)
    .bind(nick)
    .bind(kind)
    .execute(db)
    .await
    .map_err(|e| format!("Error asignando cosméticos base: {e}"))?;

    Ok(())
}

async fn read_state(db: &MySqlPool, nick: &str, kind: &str) -> Result<DbCosmeticState, String> {
    ensure_user_row(db, nick, kind).await?;

    let user_row = sqlx::query(
        "SELECT role, coins, equipped_cosmetic
        FROM launcher_users
        WHERE player_nick = ? AND account_kind = ?",
    )
    .bind(nick)
    .bind(kind)
    .fetch_one(db)
    .await
    .map_err(|e| format!("Error leyendo usuario: {e}"))?;

    let role: String = user_row.try_get("role").unwrap_or_else(|_| "player".to_string());
    let coins: i64 = read_coins(&user_row);
    let mut equipped: String = user_row
    .try_get("equipped_cosmetic")
    .unwrap_or_else(|_| "none".to_string());

    let rows = sqlx::query(
        "SELECT cosmetic_id
        FROM launcher_user_cosmetics
        WHERE player_nick = ? AND account_kind = ?",
    )
    .bind(nick)
    .bind(kind)
    .fetch_all(db)
    .await
    .map_err(|e| format!("Error leyendo inventario: {e}"))?;

    let mut owned_set: HashSet<String> =
    HashSet::from(["none".to_string(), "rixity-starter".to_string()]);
    for r in rows {
        if let Ok(cid) = r.try_get::<String, _>("cosmetic_id") {
            owned_set.insert(cid);
        }
    }

    let is_staff = role == "admin" || role == "owner";
    if is_staff {
        owned_set.insert("owner-crown-wings".to_string());
        owned_set.insert("admin-apex-cape".to_string());
        owned_set.insert("owner-hyper-aura".to_string());
    } else if is_staff_only(&equipped) {
        equipped = "none".to_string();
        let _ = sqlx::query(
            "UPDATE launcher_users SET equipped_cosmetic = 'none' WHERE player_nick = ? AND account_kind = ?",
        )
        .bind(nick)
        .bind(kind)
        .execute(db)
        .await;
    }

    let mut owned: Vec<String> = owned_set.into_iter().collect();
    owned.sort();

    Ok(DbCosmeticState {
        role,
       coins,
       owned,
       equipped,
    })
}

#[tauri::command]
pub async fn cosmetics_sync(nick: String, kind: String) -> Result<DbCosmeticState, String> {
    let clean_nick = nick.trim();
    if clean_nick.is_empty() {
        return Err("Nick vacío".into());
    }
    let clean_kind = if kind == "microsoft" { "microsoft" } else { "offline" };
    let db = pool().await?;
    read_state(db, clean_nick, clean_kind).await
}

#[tauri::command]
pub async fn cosmetics_buy(
    nick: String,
    kind: String,
    cosmetic_id: String,
) -> Result<DbCosmeticState, String> {
    let clean_nick = nick.trim();
    if clean_nick.is_empty() {
        return Err("Nick vacío".into());
    }
    let clean_kind = if kind == "microsoft" { "microsoft" } else { "offline" };
    let price = cosmetic_price(&cosmetic_id)?;
    let db = pool().await?;
    ensure_user_row(db, clean_nick, clean_kind).await?;

    let mut tx = db
    .begin()
    .await
    .map_err(|e| format!("Error iniciando transacción: {e}"))?;

    let exists = sqlx::query(
        "SELECT 1 FROM launcher_user_cosmetics
        WHERE player_nick = ? AND account_kind = ? AND cosmetic_id = ?",
    )
    .bind(clean_nick)
    .bind(clean_kind)
    .bind(&cosmetic_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| e.to_string())?
    .is_some();

    if !exists {
        let updated = sqlx::query(
            "UPDATE launcher_users
            SET coins = coins - ?
            WHERE player_nick = ? AND account_kind = ? AND coins >= ?",
        )
        .bind(price)
        .bind(clean_nick)
        .bind(clean_kind)
        .bind(price)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Error descontando coins: {e}"))?;

        if updated.rows_affected() == 0 {
            let _ = tx.rollback().await;
            return Err("No tienes suficientes Coins.".into());
        }

        sqlx::query(
            "INSERT INTO launcher_user_cosmetics (player_nick, account_kind, cosmetic_id)
        VALUES (?, ?, ?)",
        )
        .bind(clean_nick)
        .bind(clean_kind)
        .bind(&cosmetic_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Error guardando compra: {e}"))?;
    }

    sqlx::query(
        "UPDATE launcher_users
        SET equipped_cosmetic = ?
        WHERE player_nick = ? AND account_kind = ?",
    )
    .bind(&cosmetic_id)
    .bind(clean_nick)
    .bind(clean_kind)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Error equipando: {e}"))?;

    tx.commit()
    .await
    .map_err(|e| format!("Error confirmando transacción: {e}"))?;

    read_state(db, clean_nick, clean_kind).await
}

#[tauri::command]
pub async fn cosmetics_equip(
    nick: String,
    kind: String,
    cosmetic_id: String,
) -> Result<DbCosmeticState, String> {
    let clean_nick = nick.trim();
    if clean_nick.is_empty() {
        return Err("Nick vacío".into());
    }
    let clean_kind = if kind == "microsoft" { "microsoft" } else { "offline" };
    let db = pool().await?;
    let st = read_state(db, clean_nick, clean_kind).await?;

    let is_staff = st.role == "admin" || st.role == "owner";
    let allowed = cosmetic_id == "none"
    || cosmetic_id == "rixity-starter"
    || (is_staff && is_staff_only(&cosmetic_id))
    || st.owned.contains(&cosmetic_id);

    if !allowed {
        return Err("No tienes desbloqueado este cosmético.".into());
    }

    sqlx::query(
        "UPDATE launcher_users
        SET equipped_cosmetic = ?
        WHERE player_nick = ? AND account_kind = ?",
    )
    .bind(&cosmetic_id)
    .bind(clean_nick)
    .bind(clean_kind)
    .execute(db)
    .await
    .map_err(|e| format!("Error equipando cosmético: {e}"))?;

    read_state(db, clean_nick, clean_kind).await
}
