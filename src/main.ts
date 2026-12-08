import { getCurrentWindow } from "@tauri-apps/api/window";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { openUrl } from "@tauri-apps/plugin-opener";
import "./styles.css";
import logoUrl from "./assets/logo.png";
import { CONFIG, HOUSE_ADS, type Ad } from "./config";
import { startBg, updateBg, pauseBg, type BgOpts, type Palette } from "./bg";
import { drawFigure, drawHead } from "./skin";
import { Preview3D } from "./skin3d";

type Loader = "vanilla" | "fabric" | "forge";
type Inst = {
  id: string;
  name: string;
  version: string;
  loader: Loader;
  ramMb: number;
  pvpFlags: boolean;
  gamemode: boolean;
  autoJoin: boolean;
};
type Ver = { id: string; type: string };
type Hit = { slug: string; title: string; description: string; icon_url?: string; downloads: number };
type Acc = { id: string; name: string; kind: "microsoft" | "offline" };
type Skin = { img: HTMLImageElement; slim: boolean } | null;
type Cfg = { defRam: number; defPvp: boolean; defGm: boolean; accent: string; bg: BgOpts };

type CosmeticSlot = "CAPA" | "ALAS" | "AURA" | "ACCESORIO";
type CosmeticTier = "FREE" | "SHOP" | "EXCLUSIVE" | "EVENT" | "STAFF";
type CosmeticEventTag = "NONE" | "RIXITYMC" | "HALLOWEEN" | "CHRISTMAS" | "SAN VALENTÍN";
type PlayerRole = "player" | "admin" | "owner";

type SectionKey = "cosmetics" | "mods" | "instances" | "events";

type MaintConfig = {
  launcherAll: boolean;
  maintenanceUntil: number | null;
  sections: Record<SectionKey, boolean>;
  bannedNicks: string[];
  blockedIps: string[];
};

type RemoteControlPayload = {
  launcherMaintenance?: boolean;
  maintenanceUntil?: number | null;
  sections?: Partial<Record<SectionKey, boolean>>;
  bannedNicks?: string[];
  blockedIps?: string[];
};

type Cosmetic = {
  id: string;
  name: string;
  slot: CosmeticSlot;
  tier: CosmeticTier;
  eventTag: CosmeticEventTag;
  price: number;
  desc: string;
  c1: string;
  c2: string;
};

type DbCosmeticState = {
  role: PlayerRole;
  coins: number;
  owned: string[];
  equipped: string;
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]);
const safeUrl = (u?: string) => (u && /^https?:\/\//i.test(u) ? u : "");
const go_ext = (u?: string) => {
  const s = safeUrl(u);
  if (s) void openUrl(s).catch((e) => toast(String(e)));
};

const ICONS: Record<string, string> = {
  home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  inst: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  mods: '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M12 22V12M21 7l-9 5-9-5"/>',
  cosmetics: '<path d="M12 3l2.4 5.2L20 10.6l-5.6 2.4L12 18.2l-2.4-5.2L4 10.6l5.6-2.4z"/>',
  events: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
  brush: '<path d="M18 3l3 3-9 9-3-3z"/><path d="M9 12c-3 0-5 2-5 5 0 2-1 3-2 4 4 1 9 0 9-5"/>',
  console: '<path d="M4 17l6-5-6-5M12 19h8"/>',
  dev: '<path d="M12 2l7 4v6c0 5-3 9-7 10-4-1-7-5-7-10V6l7-4z"/><path d="M9.5 10.5L7.5 12l2 1.5M14.5 10.5l2 1.5-2 1.5"/>',
  settings: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
};

const TITLES: Record<string, [string, string]> = {
  home: ["Inicio", "Todo listo para jugar"],
  instances: ["Instancias", "Cada una con su versión, cliente y RAM"],
  mods: ["Mods", "Catálogo de Modrinth + tus .jar"],
  cosmetics: ["Cosméticos", "Capas, alas y efectos para tu perfil"],
  events: ["Eventos", "Temporadas especiales y recompensas"],
  accounts: ["Cuentas", "Premium u offline, con tu skin"],
  look: ["Apariencia", "Hazlo tuyo"],
  console: ["Consola", "Salida del juego en vivo"],
  dev: ["Panel Dev", "Control administrativo, mantenimiento y bloqueos"],
  settings: ["Ajustes", "Rendimiento"],
};

const ACCENTS: Record<string, [string, string]> = {
  azul: ["#1f6bff", "#3ed2ff"],
  cian: ["#06b6d4", "#67e8f9"],
  violeta: ["#7c5cff", "#38bdf8"],
  hielo: ["#8ec5ff", "#ffffff"],
  fuego: ["#ff5a36", "#ffb347"],
};
const PACK_FPS = ["fabric-api", "sodium", "lithium", "ferrite-core", "entityculling", "modmenu"];

const TIER_LABEL: Record<CosmeticTier, string> = {
  FREE: "GRATIS",
  SHOP: "TIENDA",
  EXCLUSIVE: "EXCLUSIVO",
  EVENT: "EVENTO",
  STAFF: "OWNER / ADMIN",
};

const COSMETICS: Cosmetic[] = [
  { id: "none", name: "Sin cosmético", slot: "CAPA", tier: "FREE", eventTag: "NONE", price: 0, desc: "Apariencia limpia sin accesorios.", c1: "#334155", c2: "#64748b" },
{ id: "rixity-starter", name: "Capa Rixity Base", slot: "CAPA", tier: "FREE", eventTag: "RIXITYMC", price: 0, desc: "Capa inicial de RixityMC.", c1: "#1e3a8a", c2: "#3b82f6" },
{ id: "cobalt-cape", name: "Capa Cobalto", slot: "CAPA", tier: "SHOP", eventTag: "NONE", price: 250, desc: "Azul con brillo limpio para lobby.", c1: "#1f6bff", c2: "#3ed2ff" },
{ id: "crimson-cape", name: "Capa Carmesí", slot: "CAPA", tier: "SHOP", eventTag: "NONE", price: 350, desc: "Rojo intenso para arenas PvP.", c1: "#dc2626", c2: "#fb7185" },
{ id: "cyber-aura", name: "Aura Cyber HUD", slot: "AURA", tier: "SHOP", eventTag: "NONE", price: 500, desc: "Contorno luminoso alrededor del jugador.", c1: "#7c5cff", c2: "#38bdf8" },
{ id: "void-halo", name: "Halo del Vacío", slot: "ACCESORIO", tier: "SHOP", eventTag: "NONE", price: 600, desc: "Halo flotante sobre la cabeza.", c1: "#6366f1", c2: "#22d3ee" },
{ id: "phoenix-wings", name: "Alas Fénix", slot: "ALAS", tier: "EXCLUSIVE", eventTag: "NONE", price: 1200, desc: "Alas desplegadas de edición especial.", c1: "#ff5a36", c2: "#ffd166" },
{ id: "eclipse-cape", name: "Capa Eclipse", slot: "CAPA", tier: "EXCLUSIVE", eventTag: "NONE", price: 1500, desc: "Edición exclusiva violeta y cian.", c1: "#4c1d95", c2: "#38bdf8" },
{ id: "rixitymc-champion-cape", name: "Capa Torneo RixityMC", slot: "CAPA", tier: "EVENT", eventTag: "RIXITYMC", price: 450, desc: "Evento RixityMC: temporada de servidor.", c1: "#1f6bff", c2: "#38bdf8" },
{ id: "halloween-pumpkin-aura", name: "Aura Calabaza Sombría", slot: "AURA", tier: "EVENT", eventTag: "HALLOWEEN", price: 650, desc: "Evento Halloween: resplandor otoñal.", c1: "#ea580c", c2: "#a855f7" },
{ id: "christmas-glacier-wings", name: "Alas Frost Christmas", slot: "ALAS", tier: "EVENT", eventTag: "CHRISTMAS", price: 800, desc: "Evento Christmas: alas de invierno.", c1: "#38bdf8", c2: "#e0f2fe" },
{ id: "valentines-heart-halo", name: "Halo San Valentín", slot: "ACCESORIO", tier: "EVENT", eventTag: "SAN VALENTÍN", price: 600, desc: "Evento San Valentín: edición especial.", c1: "#ec4899", c2: "#fda4af" },
{ id: "owner-crown-wings", name: "Alas Soberano Rixity", slot: "ALAS", tier: "STAFF", eventTag: "RIXITYMC", price: 0, desc: "Exclusivo Owners y Admins.", c1: "#f59e0b", c2: "#3ed2ff" },
{ id: "admin-apex-cape", name: "Capa Apex Staff", slot: "CAPA", tier: "STAFF", eventTag: "RIXITYMC", price: 0, desc: "Reservado para administración oficial.", c1: "#ef4444", c2: "#facc15" },
{ id: "owner-hyper-aura", name: "Aura Suprema Owner", slot: "AURA", tier: "STAFF", eventTag: "RIXITYMC", price: 0, desc: "Efecto supremo restringido a Owners.", c1: "#3ed2ff", c2: "#a855f7" },
];

// ───────── estado persistente ─────────
function load<T>(k: string, d: T): T {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
}
const save = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));

const DEF_CFG: Cfg = { defRam: 4096, defPvp: true, defGm: true, accent: "azul", bg: { palette: "noche", speed: 1, blur: 3, on: true } };
const saved = load<Partial<Cfg>>("cfg", {});
let cfg: Cfg = { ...DEF_CFG, ...saved, bg: { ...DEF_CFG.bg, ...saved.bg } };
const saveCfg = () => save("cfg", cfg);

const DEFAULTS: Inst[] = [
  { id: "pvp-189", name: "PvP 1.8.9 (Forge)", version: "1.8.9", loader: "forge", ramMb: 3072, pvpFlags: true, gamemode: true, autoJoin: false },
  { id: "survival-1201", name: "Survival 1.20.1", version: "1.20.1", loader: "fabric", ramMb: 4096, pvpFlags: false, gamemode: true, autoJoin: false },
];
let insts = load<Inst[]>("insts", DEFAULTS).map((i) => ({ ...i, autoJoin: Boolean(i.autoJoin) }));
if (insts.length === 0) insts = DEFAULTS;
let selId = load<string>("sel", insts[0].id);
let activeAcc = load<string>("acc", "");
let accounts: Acc[] = [];
let slimMap = load<Record<string, string>>("slim", {});
let versions: Ver[] = [];
let sysRam = 8192;
let state: "idle" | "preparing" | "running" = "idle";
let editingId: string | null = null;
let view = "home";

let cosMap = load<Record<string, string>>("cosmetics", {});
let cosFilter: "ALL" | "EVENT" | CosmeticSlot = "ALL";
let dbSyncWarned = false;
let viewer3d: Preview3D | null | undefined = undefined;

// ───────── seguridad dev, control remoto y mantenimiento ─────────
const DEV_MASTER_HASH = "613be571ef038c8b1c193b1839ac845414a1d6e8cec2d2be1de4deea6ad9cf56";
const PROTECTED_NICKS = ["benjadomicrack"];
let devUnlockedForSession = false;
let authModalOpen = false;

// URL pública a un JSON con configuración remota (ej. VPS / API / Gist raw)
const REMOTE_CONTROL_URL = "";
const REMOTE_POLL_MS = 15000;

const DEF_MAINT: MaintConfig = {
  launcherAll: false,
  maintenanceUntil: null,
  sections: {
    cosmetics: true,
    mods: false,
    instances: false,
    events: false,
  },
  bannedNicks: [],
  blockedIps: [],
};
const savedMaint = load<Partial<MaintConfig>>("maint_cfg_v2", {});
let maintCfg: MaintConfig = {
  ...DEF_MAINT,
  ...savedMaint,
  sections: { ...DEF_MAINT.sections, ...savedMaint.sections },
  bannedNicks: Array.isArray(savedMaint.bannedNicks) ? savedMaint.bannedNicks.map((n) => n.toLowerCase()) : [],
  blockedIps: Array.isArray(savedMaint.blockedIps) ? savedMaint.blockedIps : [],
};
const saveMaint = () => save("maint_cfg_v2", maintCfg);

let currentUserIp: string | null = null;

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
  .map((b) => b.toString(16).padStart(2, "0"))
  .join("");
}

function openMasterPasswordModal(): Promise<boolean> {
  if (authModalOpen) return Promise.resolve(false);
  authModalOpen = true;

  return new Promise((resolve) => {
    document.getElementById("dev-master-modal-overlay")?.remove();

    const modal = document.createElement("div");
    modal.id = "dev-master-modal-overlay";
    modal.style.cssText = [
      "position:fixed",
      "inset:0",
      "z-index:2147483647",
      "display:flex",
      "align-items:center",
      "justify-content:center",
      "background:rgba(3,7,14,0.86)",
                     "filter:none",
                     "opacity:1",
                     "pointer-events:auto",
    ].join(";");

    modal.innerHTML = `
    <div style="width:min(400px,92vw);background:#0d182b;border:1.5px solid #3ed2ff;border-radius:12px;padding:22px;color:#f8fafc;box-shadow:0 24px 60px rgba(0,0,0,0.85);font-family:system-ui,-apple-system,sans-serif;filter:none;opacity:1;pointer-events:auto;">
    <h3 style="margin:0 0 6px;font-size:18px;color:#ffffff;">🔐 Acceso administrador</h3>
    <p style="margin:0 0 14px;font-size:13px;color:#cbd5e1;line-height:1.4;">Ingresa la contraseña maestra para desbloquear el launcher y abrir el Panel Dev.</p>
    <input id="dev-master-pass-input" type="password" autocomplete="off" spellcheck="false" placeholder="Escribe la contraseña maestra..."
    style="width:100%;box-sizing:border-box;padding:11px 12px;border-radius:8px;border:1px solid #38bdf8;background:#050a14;color:#ffffff;font-size:14px;margin-bottom:8px;outline:none;filter:none;opacity:1;pointer-events:auto;" />
    <div id="dev-master-pass-err" style="min-height:18px;font-size:12px;color:#fca5a5;margin-bottom:10px;"></div>
    <div style="display:flex;justify-content:flex-end;gap:10px;">
    <button id="dev-master-pass-cancel" type="button"
    style="padding:8px 14px;border-radius:8px;border:1px solid rgba(148,163,184,0.4);background:#162238;color:#e2e8f0;font-size:13px;cursor:pointer;">Cancelar</button>
    <button id="dev-master-pass-ok" type="button"
    style="padding:8px 18px;border-radius:8px;border:none;background:#3ed2ff;color:#041024;font-size:13px;font-weight:700;cursor:pointer;">Confirmar</button>
    </div>
    </div>
    `;

    document.documentElement.append(modal);

    const input = document.getElementById("dev-master-pass-input") as HTMLInputElement;
    const errEl = document.getElementById("dev-master-pass-err") as HTMLDivElement;
    const okBtn = document.getElementById("dev-master-pass-ok") as HTMLButtonElement;
    const cancelBtn = document.getElementById("dev-master-pass-cancel") as HTMLButtonElement;

    const focusInput = () => {
      input.disabled = false;
      input.readOnly = false;
      input.focus();
    };
    focusInput();
    setTimeout(focusInput, 50);

    const close = (result: boolean) => {
      authModalOpen = false;
      modal.remove();
      resolve(result);
    };

    const submit = async () => {
      const digest = await sha256Hex(input.value);
      if (digest === DEV_MASTER_HASH) {
        devUnlockedForSession = true;
        close(true);
      } else {
        errEl.textContent = "Contraseña maestra incorrecta.";
        input.value = "";
        focusInput();
      }
    };

    cancelBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      close(false);
    });

    okBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void submit();
    });

    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        void submit();
      } else if (e.key === "Escape") {
        e.preventDefault();
        close(false);
      }
    });

    modal.addEventListener("click", (e) => {
      if (e.target === modal) close(false);
    });
  });
}

const current = (): Inst => insts.find((i) => i.id === selId) ?? insts[0];
const account = (): Acc | undefined => accounts.find((a) => a.id === activeAcc) ?? accounts[0];
const gb = (mb: number) => `${+(mb / 1024).toFixed(1)} GB`;
const fabricOk = (v: string) => !/^1\./.test(v) || Number(/^1\.(\d+)/.exec(v)?.[1] ?? 0) >= 14;
const loaderName = (l: Loader) => ({ vanilla: "Vanilla", fabric: "Fabric", forge: "Forge" })[l];
const ramMax = () => Math.max(2048, Math.min(16384, Math.floor((sysRam - 1024) / 256) * 256));
const ramClamp = (mb: number) => Math.max(1024, Math.min(mb, ramMax()));
const ramHint = (v: string) => (/^1\.(7|8|9|10|11|12)(\.|$)/.test(v) ? "(recomendado 2–4 GB)" : "(recomendado 4–6 GB)");

function toast(msg: string) {
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = msg;
  document.documentElement.append(t);
  setTimeout(() => t.remove(), 5500);
}

// ───────── apariencia ─────────
function mixWhite(hex: string, p: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (255 - v) * p));
  return "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
}
function applyAccent() {
  const k = cfg.accent;
  const [a, b] = k.startsWith("#") ? [k, mixWhite(k, 0.45)] : (ACCENTS[k] ?? ACCENTS.azul);
  document.documentElement.style.setProperty("--a", a);
  document.documentElement.style.setProperty("--b", b);
}
function renderLook() {
  $("swatches").innerHTML =
  Object.entries(ACCENTS)
  .map(
    ([k, [a, b]]) =>
    `<i class="swatch ${cfg.accent === k ? "on" : ""}" data-k="${k}" style="background:linear-gradient(135deg,${a},${b});color:${b}" title="${k}"></i>`,
  )
  .join("") + `<input type="color" id="acc-custom" value="${cfg.accent.startsWith("#") ? cfg.accent : "#1f6bff"}" title="Color personalizado" />`;
  $<HTMLSelectElement>("bg-pal").value = cfg.bg.palette;
  $<HTMLInputElement>("bg-on").checked = cfg.bg.on;
  $<HTMLInputElement>("bg-speed").value = String(cfg.bg.speed);
  $<HTMLInputElement>("bg-blur").value = String(cfg.bg.blur);
  $("bg-speed-v").textContent = `x${cfg.bg.speed}`;
  $("bg-blur-v").textContent = `${cfg.bg.blur} px`;
}
function bindLook() {
  renderLook();
  $("swatches").addEventListener("click", (e) => {
    const k = (e.target as HTMLElement).dataset.k;
    if (k) {
      cfg.accent = k;
      saveCfg();
      applyAccent();
      renderLook();
    }
  });
  $("swatches").addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id === "acc-custom") {
      cfg.accent = t.value;
      saveCfg();
      applyAccent();
    }
  });
  const bg = () => {
    saveCfg();
    updateBg(cfg.bg);
    $("bg-speed-v").textContent = `x${cfg.bg.speed}`;
    $("bg-blur-v").textContent = `${cfg.bg.blur} px`;
  };
  $("bg-pal").addEventListener("change", (e) => ((cfg.bg.palette = (e.target as HTMLSelectElement).value as Palette), bg()));
  $("bg-on").addEventListener("change", (e) => ((cfg.bg.on = (e.target as HTMLInputElement).checked), bg()));
  $("bg-speed").addEventListener("input", (e) => ((cfg.bg.speed = Number((e.target as HTMLInputElement).value)), bg()));
  $("bg-blur").addEventListener("input", (e) => ((cfg.bg.blur = Number((e.target as HTMLInputElement).value)), bg()));
}

// ───────── anuncios ─────────
let ads: Ad[] = HOUSE_ADS;
let trackUrl = CONFIG.trackUrl;
const clientId = (() => {
  let c = load<string>("cid", "");
  if (!c) {
    c = crypto.randomUUID();
    save("cid", c);
  }
  return c;
})();

async function loadAds() {
  if (!CONFIG.adsUrl) return;
  try {
    const v = await invoke<Ad[] | { ads?: Ad[]; track?: string }>("fetch_ads", { url: CONFIG.adsUrl });
    const list = Array.isArray(v) ? v : (v.ads ?? []);
    if (!Array.isArray(v) && v.track) trackUrl = v.track;
    if (list.length) ads = list;
  } catch {
    /* sin conexión */
  }
}
function track(ad: Ad, event: "impression" | "click") {
  if (trackUrl) void invoke("track_ad", { url: trackUrl, ad: ad.id, event, clientId }).catch(() => undefined);
}
function pickAd(place: "banner" | "loading", avoid = ""): Ad | undefined {
  const pool = ads.filter((a) => (a.placement ?? ["banner", "loading"]).includes(place) && a.id !== avoid);
  const list = pool.length ? pool : ads.filter((a) => (a.placement ?? ["banner", "loading"]).includes(place));
  const total = list.reduce((s, a) => s + (a.weight ?? 1), 0);
  let r = Math.random() * total;
  for (const a of list) if ((r -= a.weight ?? 1) <= 0) return a;
  return list[0];
}
function adLink(ad: Ad): string {
  const u = safeUrl(ad.url);
  if (u) return u;
  if (ad.id === "house-server") return safeUrl(CONFIG.web) || safeUrl(CONFIG.discord);
  if (ad.id === "house-ads") return safeUrl(CONFIG.discord);
  return "";
}
function adHtml(ad: Ad, small = false) {
  const img = safeUrl(ad.image) ? `<img src="${esc(safeUrl(ad.image))}" alt="" />` : "";
  const cta = ad.cta && adLink(ad) ? `<button class="btn alt" data-ad="${esc(ad.id)}">${esc(ad.cta)}</button>` : "";
  return `<div class="ad ${small ? "small" : ""}">${img}<div class="ad-body"><div class="ad-tag">Publicidad · ${esc(ad.sponsor)}</div><h4>${esc(ad.title)}</h4><p>${esc(ad.text)}</p></div>${cta}</div>`;
}
let bannerAd: Ad | undefined;
let loadAd: Ad | undefined;
function showBanner() {
  bannerAd = pickAd("banner", bannerAd?.id);
  if (!bannerAd) return;
  const dots = ads.length > 1 ? `<div class="dots">${ads.map((a) => `<i class="${a.id === bannerAd?.id ? "on" : ""}"></i>`).join("")}</div>` : "";
  $("ad-banner").innerHTML = adHtml(bannerAd) + dots;
  track(bannerAd, "impression");
}
function adClick(id: string) {
  const ad = ads.find((x) => x.id === id);
  if (!ad) return;
  track(ad, "click");
  go_ext(adLink(ad));
}

// ───────── skins ─────────
const skinCache = new Map<string, Skin>();
async function getSkin(id: string, force = false): Promise<Skin> {
  if (!force && skinCache.has(id)) return skinCache.get(id) ?? null;
  let res: Skin = null;
  try {
    const s = await invoke<{ src: string; variant: string } | null>("get_skin", { id });
    if (s) {
      const img = new Image();
      img.src = s.src;
      await img.decode();
      res = { img, slim: (slimMap[id] ?? s.variant) === "slim" };
    }
  } catch {
    /* sin skin */
  }
  skinCache.set(id, res);
  return res;
}
async function renderPill() {
  const a = account();
  $("pill-nick").textContent = a ? a.name : "Sin cuenta";
  const cv = $<HTMLCanvasElement>("pill-head");
  cv.getContext("2d")?.clearRect(0, 0, 32, 32);
  if (a) {
    const s = await getSkin(a.id);
    if (s) drawHead(cv, s.img);
  }
}

// ───────── cosméticos, mantenimiento, contador y bloqueos ─────────
type CosState = { role: PlayerRole; coins: number; owned: string[] };
const BASE_OWNED = ["none", "rixity-starter"];
let cosState = load<Record<string, CosState>>("cos_state", {});
const cs = (acc?: Acc): CosState => (acc && cosState[acc.id]) || { role: "player", coins: 0, owned: BASE_OWNED };
const isStaff = (st: CosState) => st.role === "admin" || st.role === "owner";

const isDevUser = (acc?: Acc): boolean => {
  if (!devUnlockedForSession) return false;
  if (!acc) return true;
  const nick = acc.name.trim().toLowerCase();
  return PROTECTED_NICKS.includes(nick) || cosState[acc.id]?.role === "owner";
};

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.floor(msRemaining / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function tickCountdownExpiry(): boolean {
  if (maintCfg.maintenanceUntil && Date.now() >= maintCfg.maintenanceUntil) {
    maintCfg.maintenanceUntil = null;
    maintCfg.launcherAll = false;
    saveMaint();
    return true;
  }
  return false;
}

const isUserBlocked = (nick?: string): boolean => {
  const cleanNick = (nick ?? account()?.name ?? "").trim().toLowerCase();
  if (cleanNick && maintCfg.bannedNicks.includes(cleanNick)) return true;
  if (currentUserIp && maintCfg.blockedIps.includes(currentUserIp)) return true;
  return false;
};

const isLauncherMaint = (): boolean => {
  tickCountdownExpiry();
  if (isDevUser(account())) return false;
  return Boolean(maintCfg.launcherAll) || isUserBlocked();
};

const isSectionMaint = (sec: SectionKey): boolean => {
  tickCountdownExpiry();
  if (isDevUser(account())) return false;
  return Boolean(maintCfg.launcherAll) || Boolean(maintCfg.sections[sec]) || isUserBlocked();
};

async function loginAsAdminFromMaintenance() {
  const ok = await openMasterPasswordModal();
  if (!ok) return;

  const protectedAcc = accounts.find((a) => PROTECTED_NICKS.includes(a.name.trim().toLowerCase()));
  if (protectedAcc) {
    activeAcc = protectedAcc.id;
    save("acc", activeAcc);
  }

  const acc = account();
  if (acc) {
    cosState[acc.id] = {
      ...(cosState[acc.id] ?? { coins: 0, owned: [...BASE_OWNED] }),
      role: "owner",
    };
    save("cos_state", cosState);
  }

  devUnlockedForSession = true;
  syncDevAccess();
  await renderPill();
  renderAll();
  go("dev");
  toast("Acceso admin concedido · Mantenimiento bypasseado ✓");
}

function renderGlobalOverlay() {
  let overlay = document.getElementById("global-maint-overlay");
  const locked = isLauncherMaint();
  const blocked = !isDevUser(account()) && isUserBlocked();

  if (!locked) {
    overlay?.remove();
    document.body.classList.remove("maint-blurred");
    return;
  }

  document.body.classList.add("maint-blurred");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "global-maint-overlay";
    overlay.className = "maint-overlay";
    document.body.append(overlay);
  }

  const remaining = maintCfg.maintenanceUntil ? Math.max(0, maintCfg.maintenanceUntil - Date.now()) : 0;
  const timerHtml =
  !blocked && maintCfg.maintenanceUntil && remaining > 0
  ? `<div class="maint-timer">Acceso disponible en: ${formatCountdown(remaining)}</div>`
  : "";

  const title = blocked ? "Acceso bloqueado" : "Launcher en mantenimiento";
  const desc = blocked
  ? "Tu nick o dirección IP ha sido bloqueada en el launcher."
  : "Todo el launcher se encuentra en mantenimiento. No se puede realizar ninguna acción por ahora. Vuelve más tarde.";

  overlay.innerHTML = `
  <div class="maint-box">
  <h2>🛠️ ${esc(title)}</h2>
  <p class="muted">${esc(desc)}</p>
  ${timerHtml}
  <div class="maint-admin-footer">
  <button type="button" class="maint-admin-btn" id="maint-admin-login-btn">
  🔐 Acceso administrador
  </button>
  </div>
  </div>
  `;

  const adminBtn = document.getElementById("maint-admin-login-btn");
  if (adminBtn && !adminBtn.dataset.bound) {
    adminBtn.dataset.bound = "1";
    adminBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void loginAsAdminFromMaintenance();
    });
  }
}

function renderSectionOverlay(sec: SectionKey, label: string) {
  const secEl = document.getElementById(sec);
  if (!secEl) return;
  secEl.classList.add("maint-host");

  const existing = secEl.querySelector<HTMLElement>(":scope > .section-maint-overlay");
  if (!isSectionMaint(sec)) {
    secEl.classList.remove("maint-blurred");
    existing?.remove();
    return;
  }

  secEl.classList.add("maint-blurred");
  const overlay = existing ?? document.createElement("div");
  overlay.className = "section-maint-overlay";

  const remaining = maintCfg.maintenanceUntil ? Math.max(0, maintCfg.maintenanceUntil - Date.now()) : 0;
  const timerHtml = remaining > 0 ? `<div class="maint-timer">Tiempo restante: ${formatCountdown(remaining)}</div>` : "";

  overlay.innerHTML = `
  <div class="maint-box">
  <h3>🛠️ ${esc(label)} en mantenimiento</h3>
  <p class="muted">Esta sección está en mantenimiento. Vuelve más tarde.</p>
  ${timerHtml}
  </div>
  `;
  if (!existing) secEl.append(overlay);
}

function applyGlobalMaintUI() {
  const allMaint = isLauncherMaint();
  const playBtn = $<HTMLButtonElement>("play");
  if (playBtn && state === "idle") {
    playBtn.disabled = allMaint;
    playBtn.textContent = allMaint ? "MANTENIMIENTO" : "JUGAR";
  }
  const newInstBtn = document.getElementById("new-inst") as HTMLButtonElement | null;
  if (newInstBtn) newInstBtn.disabled = isSectionMaint("instances");
  const packBtn = document.getElementById("pack-fps") as HTMLButtonElement | null;
  if (packBtn) packBtn.disabled = isSectionMaint("mods");

  renderGlobalOverlay();
  renderSectionOverlay("cosmetics", "Cosméticos");
  renderSectionOverlay("mods", "Mods");
  renderSectionOverlay("instances", "Instancias");
  renderSectionOverlay("events", "Eventos");
}

function renderDevPanel() {
  const acc = account();
  const st = cs(acc);
  const statusEl = document.getElementById("dev-status");
  const infoEl = document.getElementById("dev-info");
  const bansEl = document.getElementById("dev-bans-summary");
  const allBtn = document.getElementById("dev-toggle-all-maint");

  if (statusEl) {
    statusEl.textContent = maintCfg.launcherAll ? "LAUNCHER: MANTENIMIENTO TOTAL" : "ADMIN DESBLOQUEADO";
  }
  if (allBtn) {
    allBtn.textContent = maintCfg.launcherAll
    ? "Desactivar mantenimiento global"
    : "Poner TODO el launcher en mantenimiento";
  }

  const secLabels: [SectionKey, string][] = [
    ["cosmetics", "Cosméticos"],
    ["mods", "Mods"],
    ["instances", "Instancias"],
    ["events", "Eventos"],
  ];
  for (const [key, label] of secLabels) {
    const btn = document.getElementById(`dev-sec-${key}`);
    if (btn) btn.textContent = `${label}: ${maintCfg.sections[key] ? "MANTENIMIENTO" : "ACTIVO"}`;
  }

  if (bansEl) {
    bansEl.textContent = `IP actual: ${currentUserIp ?? "N/D"} · Nicks baneados (${maintCfg.bannedNicks.length}): ${maintCfg.bannedNicks.join(", ") || "ninguno"} · IPs bloqueadas (${maintCfg.blockedIps.length}): ${maintCfg.blockedIps.join(", ") || "ninguna"}`;
  }

  if (infoEl) {
    const activeSecs = secLabels.filter(([k]) => maintCfg.sections[k]).map(([, l]) => l);
    const rem = maintCfg.maintenanceUntil ? formatCountdown(Math.max(0, maintCfg.maintenanceUntil - Date.now())) : "Sin contador";
    infoEl.textContent = `Admin: ${acc ? acc.name : "Modo Dev"} · Rol: ${st.role} · Global: ${maintCfg.launcherAll ? "ON" : "OFF"} (${rem}) · Secciones en mant.: ${activeSecs.length ? activeSecs.join(", ") : "Ninguna"}`;
  }
  applyGlobalMaintUI();
}

function syncDevAccess() {
  const acc = account();
  const allowed = isDevUser(acc);
  $("nav-dev")?.classList.toggle("hidden", !allowed);
  if (!allowed && view === "dev") go("home");
  if (view === "dev") renderDevPanel();
  applyGlobalMaintUI();
}

async function fetchUserIp() {
  try {
    const res = await fetch("https://api.ipify.org?format=json");
    if (res.ok) {
      const data = (await res.json()) as { ip?: string };
      if (data.ip) currentUserIp = data.ip.trim();
    }
  } catch {
    /* sin red */
  }
}

async function syncRemoteControl(notify = false) {
  if (!REMOTE_CONTROL_URL) {
    if (notify) toast("Configura REMOTE_CONTROL_URL en src/main.ts para control remoto.");
    return;
  }
  try {
    const res = await fetch(`${REMOTE_CONTROL_URL}?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as RemoteControlPayload;

    if (typeof data.launcherMaintenance === "boolean") {
      maintCfg.launcherAll = data.launcherMaintenance;
    }
    if (data.maintenanceUntil !== undefined) {
      maintCfg.maintenanceUntil = data.maintenanceUntil;
    }
    if (data.sections) {
      maintCfg.sections = {
        cosmetics: data.sections.cosmetics ?? maintCfg.sections.cosmetics,
        mods: data.sections.mods ?? maintCfg.sections.mods,
        instances: data.sections.instances ?? maintCfg.sections.instances,
        events: data.sections.events ?? maintCfg.sections.events,
      };
    }
    if (Array.isArray(data.bannedNicks)) {
      maintCfg.bannedNicks = data.bannedNicks.map((n) => String(n).trim().toLowerCase()).filter(Boolean);
    }
    if (Array.isArray(data.blockedIps)) {
      maintCfg.blockedIps = data.blockedIps.map((ip) => String(ip).trim()).filter(Boolean);
    }

    saveMaint();
    renderAll();
    if (notify) toast("Estado remoto sincronizado ✓");
  } catch {
    if (notify) toast("No se pudo conectar con el servidor remoto.");
  }
}

type EvDef = { tag: CosmeticEventTag; name: string; desc: string; from: [number, number]; to: [number, number] };
const EVENTS: EvDef[] = [
  { tag: "RIXITYMC", name: "Temporada RixityMC", desc: "Torneos y recompensas del servidor. Siempre disponible.", from: [1, 1], to: [12, 31] },
{ tag: "HALLOWEEN", name: "Halloween", desc: "Auras y accesorios de la noche más oscura del año.", from: [10, 15], to: [11, 2] },
{ tag: "CHRISTMAS", name: "Christmas", desc: "Alas y efectos de invierno.", from: [12, 1], to: [1, 6] },
{ tag: "SAN VALENTÍN", name: "San Valentín", desc: "Edición especial de febrero.", from: [2, 1], to: [2, 20] },
];
function eventActive(e: EvDef, d = new Date()): boolean {
  const v = (d.getMonth() + 1) * 100 + d.getDate();
  const a = e.from[0] * 100 + e.from[1];
  const b = e.to[0] * 100 + e.to[1];
  return a <= b ? v >= a && v <= b : v >= a || v <= b;
}
const evRange = (e: EvDef) => `${e.from[1]}/${e.from[0]} – ${e.to[1]}/${e.to[0]}`;
const eventOf = (tag: CosmeticEventTag) => EVENTS.find((e) => e.tag === tag);

function applyDbState(acc: Acc, st: DbCosmeticState) {
  const role: PlayerRole = isDevUser(acc) ? "owner" : st.role;
  cosState[acc.id] = { role, coins: st.coins, owned: Array.from(new Set([...BASE_OWNED, ...st.owned])) };
  cosMap[acc.id] = st.equipped || "none";
  save("cos_state", cosState);
  save("cosmetics", cosMap);
}

async function syncCosmeticsFromDb(acc?: Acc) {
  if (!acc) return;
  try {
    applyDbState(acc, await invoke<DbCosmeticState>("cosmetics_sync", { nick: acc.name, kind: acc.kind }));
  } catch (e) {
    if (!dbSyncWarned) {
      dbSyncWarned = true;
      toast(`Sin conexión a la base de datos (usando caché local): ${String(e)}`);
    }
  }
}

function canUnlockCosmetic(cos: Cosmetic, st: CosState): boolean {
  if (cos.tier === "FREE") return true;
  if (cos.tier === "STAFF") return isStaff(st);
  return st.owned.includes(cos.id);
}

function cosmeticAvailable(cos: Cosmetic, st: CosState): boolean {
  if (canUnlockCosmetic(cos, st)) return true;
  if (cos.tier === "STAFF") return false;
  if (cos.tier === "EVENT") {
    const ev = eventOf(cos.eventTag);
    return !!ev && eventActive(ev);
  }
  return true;
}

function cosAction(c: Cosmetic, st: CosState, equippedId: string): string {
  if (equippedId === c.id) return `<button class="btn" data-cos-equip="${esc(c.id)}">Equipado ✓</button>`;
  if (canUnlockCosmetic(c, st)) return `<button class="btn ghost" data-cos-equip="${esc(c.id)}">Equipar</button>`;
  if (!cosmeticAvailable(c, st)) return `<button class="btn ghost" disabled>No disponible</button>`;
  const ok = st.coins >= c.price;
  return `<button class="btn alt" data-cos-buy="${esc(c.id)}" ${ok ? "" : "disabled"}>${ok ? `Comprar (${c.price})` : `Faltan Coins (${c.price})`}</button>`;
}

function drawCosmeticOverlay(cv: HTMLCanvasElement, cos: Cosmetic, s = 7) {
  if (cos.id === "none") return;
  const ctx = cv.getContext("2d");
  if (!ctx) return;

  const [figW, figH] = [36 * s, 32 * s];
  const baseX = Math.floor((cv.width - figW) / 2);
  const baseY = Math.floor((cv.height - figH) / 2);
  const frontCx = baseX + 8 * s;
  const backCx = baseX + 28 * s;
  const topY = baseY;
  const bodyY = baseY + 8 * s;
  const bodyH = 12 * s;

  ctx.save();
  ctx.imageSmoothingEnabled = false;

  if (cos.slot === "CAPA") {
    const capeW = 10 * s;
    const capeH = 15 * s;
    const capeX = backCx - capeW / 2;
    const capeY = bodyY + 1 * s;
    const grad = ctx.createLinearGradient(capeX, capeY, capeX, capeY + capeH);
    grad.addColorStop(0, cos.c1);
    grad.addColorStop(1, cos.c2);
    ctx.fillStyle = grad;
    ctx.fillRect(capeX, capeY, capeW, capeH);
    ctx.strokeStyle = cos.c2;
    ctx.lineWidth = 2;
    ctx.strokeRect(capeX, capeY, capeW, capeH);
  } else if (cos.slot === "ALAS") {
    ctx.fillStyle = cos.c1;
    ctx.strokeStyle = cos.c2;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(backCx - 3 * s, bodyY + 2 * s);
    ctx.lineTo(backCx - 15 * s, bodyY - 3 * s);
    ctx.lineTo(backCx - 12 * s, bodyY + bodyH);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(backCx + 3 * s, bodyY + 2 * s);
    ctx.lineTo(backCx + 15 * s, bodyY - 3 * s);
    ctx.lineTo(backCx + 12 * s, bodyY + bodyH);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (cos.slot === "AURA") {
    const pad = 4;
    ctx.strokeStyle = cos.c2;
    ctx.shadowColor = cos.c1;
    ctx.shadowBlur = 14;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(baseX - pad, topY - pad, 16 * s + pad * 2, figH + pad * 2);
    ctx.strokeRect(baseX + 20 * s - pad, topY - pad, 16 * s + pad * 2, figH + pad * 2);
  } else if (cos.slot === "ACCESORIO") {
    ctx.strokeStyle = cos.c2;
    ctx.shadowColor = cos.c1;
    ctx.shadowBlur = 10;
    ctx.lineWidth = 2.5;
    for (const cx of [frontCx, backCx]) {
      ctx.beginPath();
      ctx.ellipse(cx, topY - 4, 5 * s, 1.3 * s, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

const PREVIEW_SCALE = 5;
async function paintPreview(cv: HTMLCanvasElement, acc: Acc | undefined, cur: Cosmetic) {
  if (viewer3d === undefined) {
    viewer3d = Preview3D.create(cv);
  }
  const skin = acc ? await getSkin(acc.id) : null;

  if (viewer3d) {
    viewer3d.setSkin(skin?.img ?? null, Boolean(skin?.slim));
    viewer3d.setCosmetic(
      cur.id === "none"
      ? null
      : { id: cur.id, slot: cur.slot, c1: cur.c1, c2: cur.c2 },
    );
    viewer3d.setActive(view === "cosmetics");
    return;
  }

  const g = cv.getContext("2d");
  if (!g) return;
  g.clearRect(0, 0, cv.width, cv.height);
  if (!acc) return;
  const s = PREVIEW_SCALE;
  if (skin) {
    const off = document.createElement("canvas");
    off.width = 36 * s;
    off.height = 32 * s;
    drawFigure(off, skin.img, skin.slim, s);
    g.imageSmoothingEnabled = false;
    g.drawImage(off, Math.floor((cv.width - off.width) / 2), Math.floor((cv.height - off.height) / 2));
  }
  drawCosmeticOverlay(cv, cur, s);
}

let cosRender = 0;
async function renderCosmetics(sync = true) {
  const my = ++cosRender;
  const grid = $("cos-grid");
  const cv = $<HTMLCanvasElement>("cos-cv");
  if (!grid || !cv) return;

  const acc = account();
  if (sync) await syncCosmeticsFromDb(acc);
  if (my !== cosRender) return;

  const st = cs(acc);
  const rawId = acc ? (cosMap[acc.id] ?? "none") : "none";
  let cur = COSMETICS.find((c) => c.id === rawId) ?? COSMETICS[0];
  if (cur.tier === "STAFF" && !isStaff(st)) cur = COSMETICS[0];
  if (acc && cur.id !== rawId) {
    cosMap[acc.id] = cur.id;
    save("cosmetics", cosMap);
  }

  document.querySelectorAll<HTMLButtonElement>("#cos-filters [data-cos-filter]").forEach((btn) => {
    btn.classList.toggle("ghost", btn.dataset.cosFilter !== cosFilter);
  });
  $("cos-coins").textContent = `🪙 ${st.coins} Coins`;

  const visible = COSMETICS.filter((c) => (cosFilter === "ALL" || c.slot === cosFilter) && cosmeticAvailable(c, st));
  grid.innerHTML =
  visible
  .map((c) => {
    const evBadge = c.eventTag !== "NONE" ? `<span class="tag">${esc(c.eventTag)}</span>` : "";
    return `
    <div class="hud card ${cur.id === c.id ? "sel" : ""}">
    <div class="cos-head"><span class="cos-dot" style="background:linear-gradient(135deg,${c.c1},${c.c2})"></span><h3>${esc(c.name)}</h3></div>
    <div class="tags">
    <span class="tag">${esc(c.slot)}</span>
    <span class="tag ${c.tier === "STAFF" ? "o" : c.tier === "EXCLUSIVE" || c.tier === "EVENT" ? "p" : "f"}">${esc(TIER_LABEL[c.tier])}</span>
    ${evBadge}
    </div>
    <p>${esc(c.desc)}</p>
    <div class="acts">${cosAction(c, st, cur.id)}</div>
    </div>`;
  })
  .join("") || `<p class="muted">No hay cosméticos en este filtro.</p>`;

  $("cos-badge").textContent = `${TIER_LABEL[cur.tier]} · ${cur.name.toUpperCase()}`;
  $("cos-note").textContent = acc
  ? `${acc.name}${isStaff(st) ? ` [${st.role.toUpperCase()}]` : ""} · ${cur.name}`
  : "Selecciona o añade una cuenta para equipar";
  await paintPreview(cv, acc, cur);
  applyGlobalMaintUI();
}

async function renderEvents(sync = true) {
  const acc = account();
  if (sync) await syncCosmeticsFromDb(acc);
  const st = cs(acc);
  const equipped = acc ? (cosMap[acc.id] ?? "none") : "none";
  let active = 0;
  $("ev-grid").innerHTML = EVENTS.map((ev) => {
    const on = eventActive(ev);
    if (on) active++;
    const rows = COSMETICS.filter((c) => c.tier === "EVENT" && c.eventTag === ev.tag)
    .map(
      (c) => `<div class="evrow">
      <div class="cos-head"><span class="cos-dot" style="background:linear-gradient(135deg,${c.c1},${c.c2})"></span>
      <div><b>${esc(c.name)}</b><div class="muted">${esc(c.slot)} · ${c.price} Coins</div></div></div>
      ${cosAction(c, st, equipped)}</div>`,
    )
    .join("");
    return `<div class="hud card ${on ? "sel" : ""}">
    <h3>${esc(ev.name)}</h3>
    <div class="tags"><span class="tag ${on ? "f" : ""}">${on ? "ACTIVO" : "PRÓXIMAMENTE"}</span><span class="tag">${evRange(ev)}</span></div>
    <p>${esc(ev.desc)}</p>${rows || '<div class="muted">Sin cosméticos todavía.</div>'}</div>`;
  }).join("");
  $("ev-active-count").textContent = `${active} ACTIVOS`;
  applyGlobalMaintUI();
}

const refreshCosView = () => (view === "events" ? renderEvents(false) : renderCosmetics(false));

async function onCosClick(e: Event) {
  const target = e.target as HTMLElement;
  if (view === "cosmetics" && isSectionMaint("cosmetics")) {
    toast("Esta sección está en mantenimiento. Vuelve más tarde.");
    return;
  }
  if (view === "events" && isSectionMaint("events")) {
    toast("Esta sección está en mantenimiento. Vuelve más tarde.");
    return;
  }

  const acc = account();
  const buyBtn = target.closest<HTMLButtonElement>("[data-cos-buy]");
  if (buyBtn) {
    if (!acc) return toast("Primero añade o selecciona una cuenta.");
    const cos = COSMETICS.find((x) => x.id === buyBtn.dataset.cosBuy);
    const st = cs(acc);
    if (!cos || cos.tier === "STAFF") return;
    if (st.owned.includes(cos.id)) return;
    if (!cosmeticAvailable(cos, st)) return toast("Este evento no está activo ahora.");
    if (st.coins < cos.price) return toast(`Necesitas ${cos.price} Coins (tienes ${st.coins}).`);
    buyBtn.disabled = true;
    try {
      applyDbState(acc, await invoke<DbCosmeticState>("cosmetics_buy", { nick: acc.name, kind: acc.kind, cosmeticId: cos.id }));
      toast(`Compraste y equipaste «${cos.name}»`);
    } catch (err) {
      toast(`No se pudo completar la compra: ${String(err)}`);
    }
    await refreshCosView();
    return;
  }

  const equipBtn = target.closest<HTMLButtonElement>("[data-cos-equip]");
  if (equipBtn) {
    if (!acc) return toast("Primero añade o selecciona una cuenta.");
    const cos = COSMETICS.find((x) => x.id === equipBtn.dataset.cosEquip);
    if (!cos || !canUnlockCosmetic(cos, cs(acc))) return toast("No tienes desbloqueado este cosmético.");
    try {
      applyDbState(acc, await invoke<DbCosmeticState>("cosmetics_equip", { nick: acc.name, kind: acc.kind, cosmeticId: cos.id }));
    } catch (err) {
      cosMap[acc.id] = cos.id;
      save("cosmetics", cosMap);
      toast(`Equipado solo en este equipo (BD no disponible): ${String(err)}`);
    }
    await refreshCosView();
  }
}

// ───────── render general ─────────
function renderHome() {
  const i = current();
  $("sel-name").textContent = i.name;
  $("sel-sub").textContent = isLauncherMaint()
  ? "🛠️ Launcher en mantenimiento"
  : `${i.version} · ${loaderName(i.loader)} · ${gb(i.ramMb)}${i.pvpFlags ? " · Perfil PvP" : ""}`;
  $<HTMLSelectElement>("inst-select").innerHTML = insts
  .map((x) => `<option value="${x.id}" ${x.id === i.id ? "selected" : ""}>${esc(x.name)}</option>`)
  .join("");
  $("srv-name").textContent = CONFIG.serverName;
  const links: string[] = [];
  if (CONFIG.serverHost) links.push(`<button class="btn ghost" id="copy-ip">📋 ${esc(CONFIG.serverHost)}</button>`);
  if (CONFIG.discord) links.push(`<button class="btn ghost" data-ext="${esc(CONFIG.discord)}">Discord</button>`);
  if (CONFIG.web) links.push(`<button class="btn ghost" data-ext="${esc(CONFIG.web)}">Web</button>`);
  $("hero-links").innerHTML = links.join("");
  applyGlobalMaintUI();
}

function renderGrid() {
  $("inst-grid").innerHTML = insts
  .map(
    (i) => `
    <div class="hud card ${i.id === selId ? "sel" : ""}">
    <h3>${esc(i.name)}</h3>
    <div class="tags">
    <span class="tag">${esc(i.version)}</span>
    <span class="tag ${i.loader === "fabric" ? "f" : i.loader === "forge" ? "o" : ""}">${loaderName(i.loader)}</span>
    <span class="tag">${gb(i.ramMb)}</span>
    ${i.pvpFlags ? '<span class="tag p">PvP</span>' : ""}
    ${i.autoJoin ? `<span class="tag p">→ ${esc(CONFIG.serverName)}</span>` : ""}
    </div>
    <p>${i.loader === "vanilla" ? "Cliente oficial sin modificar." : `Soporta mods de ${loaderName(i.loader)}. Arrastra .jar a la ventana para instalar.`}</p>
    <div class="acts">
    <button class="btn" data-act="use" data-id="${i.id}">Usar</button>
    <button class="btn ghost" data-act="edit" data-id="${i.id}">Editar</button>
    <button class="btn ghost" data-act="dir" data-id="${i.id}">Carpeta</button>
    <button class="btn danger" data-act="del" data-id="${i.id}">Borrar</button>
    </div>
    </div>`,
  )
  .join("");
  applyGlobalMaintUI();
}

async function renderAccounts() {
  const sel = account();
  $("acc-list").innerHTML = accounts.length
  ? accounts
  .map(
    (a) => `<div class="hud accrow ${a.id === sel?.id ? "sel" : ""}" data-acc="${a.id}">
    <canvas width="40" height="40" data-head="${a.id}"></canvas>
    <div class="who"><b>${esc(a.name)}</b><div class="muted">${a.kind === "microsoft" ? "Premium · Microsoft" : "No premium · offline"}</div></div>
    <button class="btn danger" data-del="${a.id}">Quitar</button>
    </div>`,
  )
  .join("")
  : '<div class="muted">Aún no tienes cuentas. Añade una abajo.</div>';
  for (const a of accounts) {
    const s = await getSkin(a.id);
    const c = document.querySelector<HTMLCanvasElement>(`canvas[data-head="${a.id}"]`);
    if (s && c) drawHead(c, s.img);
  }
  const cv = $<HTMLCanvasElement>("skin-cv");
  cv.getContext("2d")?.clearRect(0, 0, cv.width, cv.height);
  $("skin-kind").textContent = sel ? (sel.kind === "microsoft" ? "PREMIUM" : "OFFLINE") : "—";
  $("skin-player-row").classList.toggle("hidden", sel?.kind !== "offline");
  if (!sel) {
    $("skin-note").textContent = "Selecciona una cuenta";
    return;
  }
  $<HTMLSelectElement>("skin-variant").value = slimMap[sel.id] ?? "classic";
  const s = await getSkin(sel.id);
  if (s) {
    drawFigure(cv, s.img, s.slim, 8);
    $("skin-note").textContent =
    sel.kind === "microsoft"
    ? "Tu skin oficial de Mojang"
    : "Skin personalizada (la verás en servidores con CustomSkinLoader; en Vanilla offline se ve Steve/Alex)";
  } else {
    $("skin-note").textContent =
    sel.kind === "microsoft"
    ? "No pude cargar tu skin"
    : "Sin skin propia: arrastra un PNG a la ventana o copia la de un jugador premium.";
  }
}

async function refreshAccounts(select?: string) {
  try {
    accounts = await invoke<Acc[]>("accounts_list");
  } catch {
    accounts = [];
  }
  if (select) activeAcc = select;
  if (!accounts.some((a) => a.id === activeAcc)) activeAcc = accounts[0]?.id ?? "";
  save("acc", activeAcc);
  syncDevAccess();
  await renderPill();
  if (view === "accounts") await renderAccounts();
  if (view === "cosmetics") await renderCosmetics(false);
  if (view === "events") await renderEvents(false);
}

function renderAll() {
  renderHome();
  renderGrid();
  if (view === "mods") renderModsHeader();
  if (view === "dev") renderDevPanel();
  applyGlobalMaintUI();
}

function setPlay(s: typeof state) {
  state = s;
  const b = $<HTMLButtonElement>("play");
  const allMaint = isLauncherMaint();
  b.disabled = allMaint || s !== "idle";
  b.textContent = allMaint ? "MANTENIMIENTO" : s === "idle" ? "JUGAR" : s === "preparing" ? "PREPARANDO…" : "JUGANDO";
  if (s !== "preparing") $("prog").classList.add("hidden");
  pauseBg(s === "running");
}

function go(v: string) {
  if (v === "dev" && !isDevUser(account())) v = "home";
  view = TITLES[v] ? v : "home";
  document.querySelectorAll<HTMLElement>(".view").forEach((el) => el.classList.toggle("active", el.id === view));
  document.querySelectorAll<HTMLElement>(".nav").forEach((n) => n.classList.toggle("active", n.dataset.view === view));
  $("crumb").textContent = TITLES[view][0];
  $("crumb-sub").textContent = TITLES[view][1];
  viewer3d?.setActive(view === "cosmetics");
  if (view === "instances") renderGrid();
  if (view === "mods") renderModsHeader();
  if (view === "accounts") void renderAccounts();
  if (view === "cosmetics") void renderCosmetics();
  if (view === "events") void renderEvents();
  if (view === "dev") renderDevPanel();
  applyGlobalMaintUI();
}

// ───────── jugar ─────────
async function play() {
  if (state !== "idle") return;
  if (isLauncherMaint()) {
    toast("El launcher está en mantenimiento o tu acceso está bloqueado.");
    return;
  }
  const a = account();
  if (!a) {
    toast("Primero añade una cuenta (premium u offline).");
    go("accounts");
    return;
  }
  if (isUserBlocked(a.name)) {
    toast("Esta cuenta o IP está bloqueada.");
    return;
  }
  const i = current();
  i.ramMb = ramClamp(i.ramMb);
  setPlay("preparing");
  loadAd = pickAd("loading", loadAd?.id);
  $("ad-load").innerHTML = loadAd ? adHtml(loadAd, true) : "";
  if (loadAd) track(loadAd, "impression");
  $("prog").classList.remove("hidden");
  try {
    await invoke("launch", {
      req: {
        instance: i.id,
        version: i.version,
        loader: i.loader,
        accountId: a.id,
        ramMb: i.ramMb,
        pvpFlags: i.pvpFlags,
        gamemode: i.gamemode,
        server: i.autoJoin && CONFIG.serverHost ? CONFIG.serverHost : null,
      },
    });
    setPlay("running");
  } catch (e) {
    toast(String(e));
    setPlay("idle");
  }
}

// ───────── consola ─────────
const logs: string[] = [];
let logQueued = false;
function pushLog(line: string) {
  logs.push(line);
  if (logs.length > 800) logs.shift();
  if (logQueued) return;
  logQueued = true;
  requestAnimationFrame(() => {
    logQueued = false;
    const el = $("log");
    el.textContent = logs.join("\n");
    el.scrollTop = el.scrollHeight;
  });
}

// ───────── mods ─────────
function renderModsHeader() {
  const i = current();
  $("mods-sub").textContent = `Instancia: ${i.name} (${i.version}, ${loaderName(i.loader)})`;
  $("pack-fps").classList.toggle("hidden", i.loader !== "fabric");
  if (i.loader === "vanilla") {
    $("mod-grid").innerHTML = '<p class="muted">Esta instancia es Vanilla. Crea una Forge o Fabric para usar mods.</p>';
  } else if (!$("mod-grid").children.length || $("mod-grid").dataset.for !== i.id) {
    $("mod-grid").dataset.for = i.id;
    void searchMods("");
  }
  applyGlobalMaintUI();
}

async function searchMods(q: string) {
  if (isSectionMaint("mods")) return renderModsHeader();
  const i = current();
  if (i.loader === "vanilla") return renderModsHeader();
  $("mod-grid").innerHTML = '<p class="muted">Buscando…</p>';
  try {
    const hits = await invoke<Hit[]>("search_mods", { query: q, mc: i.version, loader: i.loader });
    const fmt = new Intl.NumberFormat("es", { notation: "compact" });
    $("mod-grid").innerHTML =
    hits
    .map(
      (h) => `
      <div class="hud card">
      <div class="modrow"><img src="${esc(h.icon_url ?? "")}" alt="" />
      <div><h3>${esc(h.title)}</h3><div class="muted">${fmt.format(h.downloads)} descargas</div></div></div>
      <p>${esc(h.description)}</p>
      <div class="acts"><button class="btn" data-slug="${esc(h.slug)}">Instalar</button></div>
      </div>`,
    )
    .join("") || '<p class="muted">Sin resultados en Modrinth para esta versión. Prueba arrastrando un .jar a la ventana.</p>';
  } catch (e) {
    $("mod-grid").innerHTML = `<p class="muted">Error: ${esc(String(e))}</p>`;
  }
}
const installMod = (slug: string) => {
  const i = current();
  return invoke<string>("install_mod", { project: slug, mc: i.version, loader: i.loader, instance: i.id });
};

// ───────── modal instancia ─────────
function ramSlider(el: HTMLInputElement, mb: number) {
  el.max = String(ramMax());
  el.value = String(ramClamp(mb));
}
function updModalRam() {
  const mb = Number($<HTMLInputElement>("m-ram").value);
  $("m-ram-val").textContent = gb(mb);
  $("m-ram-hint").textContent = ramHint($<HTMLSelectElement>("m-ver").value);
}
function syncLoader() {
  const ld = $<HTMLSelectElement>("m-loader");
  const ok = fabricOk($<HTMLSelectElement>("m-ver").value);
  (ld.querySelector('option[value="fabric"]') as HTMLOptionElement).disabled = !ok;
  if (!ok && ld.value === "fabric") ld.value = "vanilla";
  updModalRam();
}
function openModal(id: string | null) {
  if (isSectionMaint("instances")) {
    toast("Esta sección está en mantenimiento. Vuelve más tarde.");
    return;
  }
  editingId = id;
  const i = id ? insts.find((x) => x.id === id) : undefined;
  const rel = versions.filter((v) => v.type === "release").map((v) => v.id);
  if (!rel.length) rel.push("1.8.9", "1.12.2", "1.16.5", "1.20.1", "1.21");
  if (i && !rel.includes(i.version)) rel.unshift(i.version);
  const vs = $<HTMLSelectElement>("m-ver");
  vs.innerHTML = rel.map((v) => `<option>${v}</option>`).join("");
  vs.value = i?.version ?? "1.8.9";
  $("m-title").textContent = i ? "Editar instancia" : "Nueva instancia";
  $<HTMLInputElement>("m-name").value = i?.name ?? "";
  $<HTMLSelectElement>("m-loader").value = i?.loader ?? "vanilla";
  ramSlider($<HTMLInputElement>("m-ram"), i?.ramMb ?? cfg.defRam);
  $<HTMLInputElement>("m-pvp").checked = i?.pvpFlags ?? cfg.defPvp;
  $<HTMLInputElement>("m-gm").checked = i?.gamemode ?? cfg.defGm;
  $<HTMLInputElement>("m-join").checked = i?.autoJoin ?? false;
  $("m-join-row").classList.toggle("hidden", !CONFIG.serverHost);
  syncLoader();
  $("modal").classList.remove("hidden");
}
function saveInstance() {
  const ver = $<HTMLSelectElement>("m-ver").value;
  const name = $<HTMLInputElement>("m-name").value.trim() || `Instancia ${ver}`;
  const data = {
    name,
    version: ver,
    loader: $<HTMLSelectElement>("m-loader").value as Loader,
    ramMb: Number($<HTMLInputElement>("m-ram").value),
    pvpFlags: $<HTMLInputElement>("m-pvp").checked,
    gamemode: $<HTMLInputElement>("m-gm").checked,
    autoJoin: $<HTMLInputElement>("m-join").checked,
  };
  if (editingId) {
    insts = insts.map((x) => (x.id === editingId ? { ...x, ...data } : x));
  } else {
    const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 16)}-${Date.now().toString(36)}`;
    insts.push({ id, ...data });
    selId = id;
  }
  save("insts", insts);
  save("sel", selId);
  $("modal").classList.add("hidden");
  renderAll();
  toast(`Instancia «${name}» guardada`);
}

// ───────── login Microsoft ─────────
let msUri = "";
let msCode = "";
let msCancelled = false;
async function msLogin() {
  if (isLauncherMaint()) return toast("El launcher está en mantenimiento.");
  if (!CONFIG.azureClientId) {
    toast("Falta el Client ID de Azure: ponlo en src/config.ts (azureClientId).");
    return;
  }
  msCancelled = false;
  try {
    const d = await invoke<{ userCode: string; verificationUri: string; deviceCode: string; interval: number; expiresIn: number }>(
      "ms_login_start",
      { clientId: CONFIG.azureClientId },
    );
    msUri = d.verificationUri;
    msCode = d.userCode;
    $("ms-code").textContent = d.userCode;
    $("ms-link").textContent = d.verificationUri;
    $("ms-modal").classList.remove("hidden");
    go_ext(msUri);
    const a = await invoke<Acc>("ms_login_poll", {
      clientId: CONFIG.azureClientId,
      deviceCode: d.deviceCode,
      interval: d.interval,
      expiresIn: d.expiresIn,
    });
    $("ms-modal").classList.add("hidden");
    if (msCancelled) return;
    skinCache.delete(a.id);
    await refreshAccounts(a.id);
    toast(`Sesión iniciada como ${a.name}`);
  } catch (e) {
    $("ms-modal").classList.add("hidden");
    if (!msCancelled) toast(String(e));
  }
}

// ───────── archivos soltados en la ventana ─────────
async function onDropPaths(paths: string[]) {
  if (isLauncherMaint()) return toast("El launcher está en mantenimiento.");
  for (const p of paths) {
    const low = p.toLowerCase();
    try {
      if (low.endsWith(".jar")) {
        if (isSectionMaint("mods")) {
          toast("La sección de mods está en mantenimiento. Vuelve más tarde.");
          return;
        }
        const n = await invoke<string>("import_mod_file", { instance: current().id, path: p });
        toast(`«${n}» instalado en ${current().name}`);
      } else if (low.endsWith(".png")) {
        const a = account();
        if (!a) return toast("Añade una cuenta antes de poner una skin.");
        if (a.kind === "offline") await invoke("skin_from_file", { id: a.id, path: p });
        else await invoke("ms_upload_skin", { id: a.id, path: p, variant: slimMap[a.id] ?? "classic" });
        skinCache.delete(a.id);
        toast("Skin actualizada");
        go("accounts");
        await renderPill();
      } else toast("Solo .jar (mods) o .png (skin).");
    } catch (e) {
      toast(String(e));
    }
  }
}

// ───────── ajustes ─────────
function bindSettings() {
  const r = $<HTMLInputElement>("ram");
  const upd = () => {
    $("ram-val").textContent = `${gb(cfg.defRam)} · tu equipo tiene ${gb(sysRam)} (máx. recomendado ${gb(ramMax())})`;
  };
  r.max = String(ramMax());
  r.value = String(ramClamp(cfg.defRam));
  cfg.defRam = Number(r.value);
  upd();
  r.addEventListener("input", () => {
    cfg.defRam = Number(r.value);
    saveCfg();
    upd();
  });
  const p = $<HTMLInputElement>("def-pvp");
  p.checked = cfg.defPvp;
  p.addEventListener("change", () => ((cfg.defPvp = p.checked), saveCfg()));
  const g = $<HTMLInputElement>("def-gm");
  g.checked = cfg.defGm;
  g.addEventListener("change", () => ((cfg.defGm = g.checked), saveCfg()));
}

window.addEventListener("error", (ev) => {
  document.body.innerHTML = `<pre style="color:#fff;background:#111;padding:16px">ERROR: ${ev.message}</pre>`;
});
window.addEventListener("unhandledrejection", (ev) => {
  document.body.innerHTML = `<pre style="color:#fff;background:#111;padding:16px">PROMISE: ${String(ev.reason)}</pre>`;
});

// ───────── init ─────────
async function init() {
  document.querySelectorAll<HTMLImageElement>(".logo, .hero img").forEach((img) => {
    img.src = logoUrl;
  });

  document.querySelectorAll<HTMLElement>("[data-icon]").forEach((el) => {
    el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[el.dataset.icon ?? "home"]}</svg>`;
  });
  applyAccent();
  startBg($<HTMLCanvasElement>("bg"), cfg.bg);
  $("crumb-sub").textContent = TITLES.home[1];

  document.querySelectorAll<HTMLElement>(".nav").forEach((b) => b.addEventListener("click", () => go(b.dataset.view ?? "home")));
  $("pill").addEventListener("click", () => go("accounts"));

  document.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement | null)?.closest("#maint-admin-login-btn");
    if (btn) {
      e.preventDefault();
      e.stopPropagation();
      void loginAsAdminFromMaintenance();
    }
  });

  try {
    sysRam = await invoke<number>("system_ram");
  } catch {
    /* fallback */
  }
  try {
    versions = await invoke<Ver[]>("list_versions");
  } catch {
    /* fallback */
  }
  for (const i of insts) i.ramMb = ramClamp(i.ramMb);
  save("insts", insts);

  await fetchUserIp();
  await syncRemoteControl(false);
  renderAll();
  await refreshAccounts();
  bindSettings();
  bindLook();
  void loadAds().then(showBanner);
  showBanner();

  setInterval(() => {
    if (view === "home" && state !== "running") showBanner();
  }, 9000);

    setInterval(() => {
      const expired = tickCountdownExpiry();
      if (expired) {
        renderAll();
        toast("El contador de mantenimiento finalizó.");
      } else if (maintCfg.launcherAll || Object.values(maintCfg.sections).some(Boolean)) {
        applyGlobalMaintUI();
        if (view === "dev") renderDevPanel();
      }
    }, 1000);

    if (REMOTE_CONTROL_URL) {
      setInterval(() => void syncRemoteControl(false), REMOTE_POLL_MS);
    }

    $("play").addEventListener("click", () => void play());
    $<HTMLSelectElement>("inst-select").addEventListener("change", (e) => {
      selId = (e.target as HTMLSelectElement).value;
      save("sel", selId);
      renderAll();
    });
    $("home").addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      const ext = t.closest<HTMLElement>("[data-ext]")?.dataset.ext;
      if (ext) go_ext(ext);
      const ad = t.closest<HTMLElement>("[data-ad]")?.dataset.ad;
      if (ad) adClick(ad);
      if (t.closest("#copy-ip")) void navigator.clipboard.writeText(CONFIG.serverHost).then(() => toast("IP copiada"));
    });

      $("inst-grid").addEventListener("click", (e) => {
        if (isSectionMaint("instances")) {
          toast("Esta sección está en mantenimiento. Vuelve más tarde.");
          return;
        }
        const b = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
        if (!b) return;
        const id = b.dataset.id ?? "";
        const act = b.dataset.act;
        if (act === "use") {
          selId = id;
          save("sel", id);
          renderAll();
        } else if (act === "edit") openModal(id);
        else if (act === "dir") void invoke("open_game_dir", { instance: id, sub: null }).catch((err) => toast(String(err)));
        else if (act === "del") {
          if (insts.length === 1) return toast("Debe quedar al menos una instancia.");
          insts = insts.filter((x) => x.id !== id);
          if (selId === id) selId = insts[0].id;
          save("insts", insts);
          save("sel", selId);
          renderAll();
        }
      });
      $("new-inst").addEventListener("click", () => openModal(null));
      $("m-cancel").addEventListener("click", () => $("modal").classList.add("hidden"));
      $("m-ok").addEventListener("click", saveInstance);
      $("m-ver").addEventListener("change", syncLoader);
      $("m-ram").addEventListener("input", updModalRam);

      $("mod-go").addEventListener("click", () => {
        if (isSectionMaint("mods")) return toast("Esta sección está en mantenimiento. Vuelve más tarde.");
        void searchMods($<HTMLInputElement>("mod-q").value);
      });
      $("mod-q").addEventListener("keydown", (e) => {
        if ((e as KeyboardEvent).key === "Enter") {
          if (isSectionMaint("mods")) return toast("Esta sección está en mantenimiento. Vuelve más tarde.");
          void searchMods($<HTMLInputElement>("mod-q").value);
        }
      });
      $("mods-dir").addEventListener("click", () => void invoke("open_game_dir", { instance: current().id, sub: "mods" }).catch((e) => toast(String(e))));
      $("optifine").addEventListener("click", () => go_ext("https://optifine.net/downloads"));
      $("mod-grid").addEventListener("click", async (e) => {
        if (isSectionMaint("mods")) return toast("Esta sección está en mantenimiento. Vuelve más tarde.");
        const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-slug]");
        if (!b) return;
        b.disabled = true;
        b.textContent = "Instalando…";
        try {
          toast("Instalado: " + (await installMod(b.dataset.slug ?? "")));
          b.textContent = "Instalado ✓";
        } catch (err) {
          toast(String(err));
          b.textContent = "Reintentar";
          b.disabled = false;
        }
      });
      $("pack-fps").addEventListener("click", async () => {
        if (isSectionMaint("mods")) return toast("Esta sección está en mantenimiento. Vuelve más tarde.");
        const btn = $<HTMLButtonElement>("pack-fps");
        btn.disabled = true;
        let fails = 0;
        for (const [n, slug] of PACK_FPS.entries()) {
          btn.textContent = `Instalando ${n + 1}/${PACK_FPS.length}…`;
          try {
            await installMod(slug);
          } catch {
            fails++;
          }
        }
        btn.textContent = "⚡ Pack FPS";
        btn.disabled = false;
        toast(
          fails
          ? `Pack FPS: ${PACK_FPS.length - fails} instalados, ${fails} sin versión para ${current().version}.`
          : "Pack FPS instalado ✓",
        );
      });
      $("clear-log").addEventListener("click", () => {
        logs.length = 0;
        $("log").textContent = "";
      });

      // filtros, tienda y eventos de cosméticos
      $("cos-filters")?.addEventListener("click", (e) => {
        if (isSectionMaint("cosmetics")) return toast("Esta sección está en mantenimiento. Vuelve más tarde.");
        const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-cos-filter]");
        if (!b) return;
        cosFilter = (b.dataset.cosFilter as typeof cosFilter) ?? "ALL";
        void renderCosmetics(false);
      });
      $("cos-grid")?.addEventListener("click", (e) => void onCosClick(e));
      $("ev-grid")?.addEventListener("click", (e) => void onCosClick(e));

      // panel dev: mantenimiento global + contador, secciones, remoto, banear nick/IP
      $("dev-toggle-all-maint")?.addEventListener("click", () => {
        if (!maintCfg.launcherAll) {
          const minsInput = document.getElementById("dev-maint-mins") as HTMLInputElement | null;
          const mins = Math.max(0, Number(minsInput?.value ?? 0));
          maintCfg.launcherAll = true;
          maintCfg.maintenanceUntil = mins > 0 ? Date.now() + mins * 60_000 : null;
          toast(mins > 0 ? `Launcher bloqueado por ${mins} min` : "Launcher completo en mantenimiento");
        } else {
          maintCfg.launcherAll = false;
          maintCfg.maintenanceUntil = null;
          toast("Mantenimiento global desactivado");
        }
        saveMaint();
        renderAll();
        renderDevPanel();
      });

      $("dev-sync-remote")?.addEventListener("click", () => void syncRemoteControl(true));

      const bindSecToggle = (sec: SectionKey, elId: string) => {
        document.getElementById(elId)?.addEventListener("click", () => {
          maintCfg.sections[sec] = !maintCfg.sections[sec];
          saveMaint();
          renderDevPanel();
          if (view === sec) {
            if (sec === "cosmetics") void renderCosmetics(false);
            if (sec === "events") void renderEvents(false);
            if (sec === "mods") renderModsHeader();
            if (sec === "instances") renderGrid();
          }
          toast(`${sec}: ${maintCfg.sections[sec] ? "en mantenimiento" : "habilitado"}`);
        });
      };
      bindSecToggle("cosmetics", "dev-sec-cosmetics");
      bindSecToggle("mods", "dev-sec-mods");
      bindSecToggle("instances", "dev-sec-instances");
      bindSecToggle("events", "dev-sec-events");

      $("dev-ban-nick-btn")?.addEventListener("click", () => {
        const inp = document.getElementById("dev-ban-nick-input") as HTMLInputElement | null;
        const nick = inp?.value.trim().toLowerCase() ?? "";
        if (!nick) return toast("Escribe un nick.");
        if (PROTECTED_NICKS.includes(nick)) return toast("No puedes banear una cuenta Dev protegida.");
        if (!maintCfg.bannedNicks.includes(nick)) {
          maintCfg.bannedNicks.push(nick);
          saveMaint();
        }
        if (inp) inp.value = "";
        renderDevPanel();
        toast(`Nick «${nick}» baneado`);
      });

      $("dev-block-ip-btn")?.addEventListener("click", () => {
        const inp = document.getElementById("dev-block-ip-input") as HTMLInputElement | null;
        const ip = inp?.value.trim() ?? "";
        if (!ip) return toast("Escribe una IP.");
        if (!maintCfg.blockedIps.includes(ip)) {
          maintCfg.blockedIps.push(ip);
          saveMaint();
        }
        if (inp) inp.value = "";
        renderDevPanel();
        toast(`IP «${ip}» bloqueada`);
      });

      $("dev-add-coins")?.addEventListener("click", () => {
        const acc = account();
        if (!acc) return toast("Selecciona una cuenta primero.");
        const cur = cs(acc);
        cosState[acc.id] = { ...cur, role: isDevUser(acc) ? "owner" : cur.role, coins: cur.coins + 500 };
        save("cos_state", cosState);
        renderDevPanel();
        if (view === "cosmetics") void renderCosmetics(false);
        toast("+500 Coins agregados en local");
      });
      $("dev-reset-cos")?.addEventListener("click", () => {
        const acc = account();
        if (!acc) return toast("Selecciona una cuenta primero.");
        cosState[acc.id] = { role: isDevUser(acc) ? "owner" : cs(acc).role, coins: 0, owned: [...BASE_OWNED] };
        cosMap[acc.id] = "none";
        save("cos_state", cosState);
        save("cosmetics", cosMap);
        renderDevPanel();
        if (view === "cosmetics") void renderCosmetics(false);
        toast("Estado local reseteado");
      });

      // cuentas
      $("ms-login").addEventListener("click", () => void msLogin());
      $("ms-open").addEventListener("click", () => go_ext(msUri));
      $("ms-copy").addEventListener("click", () => void navigator.clipboard.writeText(msCode).then(() => toast("Código copiado")));
      $("ms-cancel").addEventListener("click", () => {
        msCancelled = true;
        $("ms-modal").classList.add("hidden");
      });
      $("off-add").addEventListener("click", async () => {
        const inp = $<HTMLInputElement>("off-nick");
        const rawNick = inp.value.trim();
        if (!rawNick) return;

        if (maintCfg.bannedNicks.includes(rawNick.toLowerCase()) && !PROTECTED_NICKS.includes(rawNick.toLowerCase())) {
          return toast("Este nick está baneado del launcher.");
        }

        const needsPassword = PROTECTED_NICKS.includes(rawNick.toLowerCase()) && !devUnlockedForSession;
        if (needsPassword) {
          const ok = await openMasterPasswordModal();
          if (!ok) {
            toast("Operación cancelada.");
            return;
          }
        }

        try {
          const a = await invoke<Acc>("account_add_offline", { name: rawNick });
          if (PROTECTED_NICKS.includes(rawNick.toLowerCase()) && devUnlockedForSession) {
            cosState[a.id] = {
              ...(cosState[a.id] ?? { coins: 0, owned: [...BASE_OWNED] }),
                                    role: "owner",
            };
            save("cos_state", cosState);
          }
          inp.value = "";
          await refreshAccounts(a.id);
          if (needsPassword) {
            go("dev");
            toast("Acceso administrativo concedido ✓");
          }
        } catch (e) {
          toast(String(e));
        }
      });
      $("acc-list").addEventListener("click", async (e) => {
        const t = e.target as HTMLElement;
        const del = t.closest<HTMLElement>("[data-del]")?.dataset.del;
        if (del) {
          await invoke("account_remove", { id: del });
          skinCache.delete(del);
          await refreshAccounts();
          return;
        }
        const id = t.closest<HTMLElement>("[data-acc]")?.dataset.acc;
        if (id) {
          const targetAcc = accounts.find((x) => x.id === id);
          if (targetAcc && PROTECTED_NICKS.includes(targetAcc.name.trim().toLowerCase()) && !devUnlockedForSession) {
            const ok = await openMasterPasswordModal();
            if (!ok) {
              toast("Debes ingresar la contraseña maestra para usar esta cuenta.");
              return;
            }
            cosState[targetAcc.id] = {
              ...(cosState[targetAcc.id] ?? { coins: 0, owned: [...BASE_OWNED] }),
                                     role: "owner",
            };
            save("cos_state", cosState);
          }
          activeAcc = id;
          save("acc", id);
          syncDevAccess();
          await renderPill();
          await renderAccounts();
          if (view === "cosmetics") await renderCosmetics(false);
          if (view === "events") await renderEvents(false);
        }
      });
      $("skin-variant").addEventListener("change", async (e) => {
        const a = account();
        if (!a) return;
        slimMap[a.id] = (e.target as HTMLSelectElement).value;
        save("slim", slimMap);
        skinCache.delete(a.id);
        await renderAccounts();
        if (view === "cosmetics") await renderCosmetics(false);
      });
        $("skin-copy").addEventListener("click", async () => {
          const a = account();
          const name = $<HTMLInputElement>("skin-player").value;
          if (!a || !name) return;
          try {
            await invoke("skin_from_player", { id: a.id, name });
            skinCache.delete(a.id);
            await renderAccounts();
            await renderPill();
            if (view === "cosmetics") await renderCosmetics(false);
            toast("Skin copiada");
          } catch (e) {
            toast(String(e));
          }
        });

        // eventos del backend
        void listen<{ stage: string; done: number; total: number }>("progress", (e) => {
          const { stage, done, total } = e.payload;
          $("prog").classList.remove("hidden");
          $("bar").style.width = `${total > 0 ? Math.round((done / total) * 100) : 0}%`;
          $("prog-text").textContent = total > 1 ? `${stage} (${done}/${total})` : stage;
        });
        void listen<string>("game-log", (e) => pushLog(e.payload));
        void listen<number | null>("game-exit", (e) => {
          setPlay("idle");
          if (e.payload !== 0) toast(`El juego se cerró (código ${e.payload ?? "?"}). Mira la Consola.`);
        });
        void getCurrentWebview().onDragDropEvent((e) => {
          const p = e.payload;
          if (p.type === "enter" || p.type === "over") {
            $("drop").classList.add("on");
          } else if (p.type === "drop") {
            $("drop").classList.remove("on");
            void onDropPaths(p.paths);
          } else if (p.type === "leave") {
            $("drop").classList.remove("on");
          }
        });

        try {
          const splash = await WebviewWindow.getByLabel("splashscreen");
          await splash?.close();
        } catch {
        }
        await getCurrentWindow().show();
}

void init().catch((e) => toast(String(e)));
