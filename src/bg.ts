export type Palette = "noche" | "aurora" | "hielo";
export type BgOpts = { palette: Palette; speed: number; blur: number; on: boolean };

const W = 400, H = 225, B = 5, WL = W * 2;
type Terrain = [string, string, string, string, string]; // césped, tierra, piedra, hojas, tronco
const PALS: Record<Palette, { sky: string[]; layers: Terrain[]; star: string; cloud: string; moon: string }> = {
    noche: {
        sky: ["#01030a", "#061a44", "#0e4aa8"],
        layers: [
            ["#0c3472", "#09214a", "#06162e", "#0a2c60", "#071d3f"],
            ["#1259ad", "#0c3166", "#081f40", "#1170d2", "#0a2750"],
            ["#1f8bff", "#0e3d7e", "#0a2850", "#3ab9ff", "#0b2e5c"],
        ],
        star: "#bfe4ff", cloud: "rgba(120,190,255,0.20)", moon: "#dff3ff",
    },
    aurora: {
        sky: ["#02060f", "#0a2f45", "#12796f"],
        layers: [
            ["#0e4f63", "#0a3345", "#072431", "#0b4458", "#08303f"],
            ["#14808a", "#0d4a58", "#09303c", "#19a5a0", "#0b3a47"],
            ["#2fd4c0", "#0f5560", "#0a3a44", "#7af0d8", "#0c4550"],
        ],
        star: "#d7fff6", cloud: "rgba(110,255,230,0.18)", moon: "#e7fffb",
    },
    hielo: {
        sky: ["#4d9bff", "#9fd2ff", "#e6f5ff"],
        layers: [
            ["#a9c9ef", "#7c9fcb", "#5f81ad", "#bcd8f6", "#5b7aa3"],
            ["#c9e1ff", "#8fb2dd", "#6f92be", "#dcedff", "#6584ae"],
            ["#eaf5ff", "#a4c3e8", "#7fa0cc", "#ffffff", "#7592bb"],
        ],
        star: "#ffffff", cloud: "rgba(255,255,255,0.65)", moon: "#fff6bf",
    },
};

function rng(seed: number) {
    return () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function makeLayer(c: Terrain, base: number, amp: number, seed: number, trees: number): HTMLCanvasElement {
    const cv = document.createElement("canvas");
    cv.width = WL;
    cv.height = H;
    const g = cv.getContext("2d")!;
    const r = rng(seed), cols = WL / B;
    const ph = [r() * 6.28, r() * 6.28, r() * 6.28];
    const hs: number[] = [];
    for (let i = 0; i < cols; i++) {
        const x = (i / cols) * Math.PI * 2; // enteros de ciclos → el tile enlaza sin costuras
        const h = base + amp * (0.55 * Math.sin(x * 2 + ph[0]) + 0.3 * Math.sin(x * 5 + ph[1]) + 0.15 * Math.sin(x * 11 + ph[2]));
        hs.push(Math.round(h / B) * B);
    }
    for (let i = 0; i < cols; i++) {
        for (let y = hs[i]; y < H; y += B) {
            const d = (y - hs[i]) / B;
            g.fillStyle = d === 0 ? c[0] : d < 3 ? c[1] : c[2];
            g.fillRect(i * B, y, B, B);
            g.fillStyle = `rgba(0,0,0,${0.05 + r() * 0.15})`;
            g.fillRect(i * B, y, B, B);
        }
    }
    for (let n = 0; n < trees; n++) {
        const i = 3 + Math.floor(r() * (cols - 6)), top = hs[i], th = 3 + Math.floor(r() * 2);
        g.fillStyle = c[4];
        for (let k = 1; k <= th; k++) g.fillRect(i * B, top - k * B, B, B);
        for (let dx = -2; dx <= 2; dx++)
            for (let dy = 0; dy < 3; dy++) {
                if (Math.abs(dx) === 2 && dy !== 1) continue;
                g.fillStyle = c[3];
                g.fillRect((i + dx) * B, top - (th + dy) * B, B, B);
                g.fillStyle = `rgba(0,0,0,${r() * 0.2})`;
                g.fillRect((i + dx) * B, top - (th + dy) * B, B, B);
            }
    }
    return cv;
}

let cv: HTMLCanvasElement, g: CanvasRenderingContext2D;
let o: BgOpts = { palette: "noche", speed: 1, blur: 3, on: true };
let sky: HTMLCanvasElement, layers: HTMLCanvasElement[] = [];
let stars: { x: number; y: number; p: number; big: boolean }[] = [];
let clouds: { x: number; y: number; w: number; h: number; s: number }[] = [];
let raf = 0, last = 0, t = 0, paused = false, builtFor: Palette | "" = "";

function build() {
    const P = PALS[o.palette];
    sky = document.createElement("canvas");
    sky.width = W;
    sky.height = H;
    const s = sky.getContext("2d")!;
    const gr = s.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, P.sky[0]);
    gr.addColorStop(0.6, P.sky[1]);
    gr.addColorStop(1, P.sky[2]);
    s.fillStyle = gr;
    s.fillRect(0, 0, W, H);
    s.fillStyle = P.moon; // luna cuadrada
    s.fillRect(300, 28, 20, 20);
    s.fillStyle = "rgba(255,255,255,.12)";
    s.fillRect(295, 23, 30, 30);
    const r = rng(7);
    stars = Array.from({ length: 90 }, () => ({ x: Math.floor(r() * W), y: Math.floor(r() * H * 0.55), p: r() * 6, big: r() > 0.85 }));
    clouds = Array.from({ length: 7 }, () => ({ x: r() * W, y: 18 + r() * 70, w: (5 + Math.floor(r() * 7)) * B, h: B * (1 + Math.floor(r() * 2)), s: 0.6 + r() * 1.2 }));
    layers = [makeLayer(P.layers[0], 118, 34, 11, 8), makeLayer(P.layers[1], 148, 30, 23, 10), makeLayer(P.layers[2], 184, 22, 37, 6)];
    builtFor = o.palette;
}

function draw() {
    const P = PALS[o.palette];
    g.drawImage(sky, 0, 0);
    g.fillStyle = P.star;
    for (const s of o.palette === "hielo" ? [] : stars) {
        g.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.8 + s.p));
        g.fillRect(s.x, s.y, s.big ? 3 : 2, s.big ? 3 : 2);
    }
    g.globalAlpha = 1;
    g.fillStyle = P.cloud;
    for (const c of clouds) {
        const span = W + 120;
        const x = ((((c.x - t * c.s * 9) % span) + span) % span) - 60;
        g.fillRect(x, c.y, c.w, c.h);
        g.fillRect(x + B, c.y - B, c.w - 2 * B, B);
    }
    const speeds = [3, 7, 14];
    layers.forEach((L, i) => {
        const off = (t * speeds[i]) % WL;
        g.drawImage(L, -off, 0);
        g.drawImage(L, WL - off, 0);
    });
}

function frame(ts: number) {
    raf = requestAnimationFrame(frame);
    if (ts - last < 33) return; // ~30 fps, de sobra para un fondo
    const dt = Math.min((ts - last) / 1000, 0.1);
    last = ts;
    t += dt * o.speed;
    draw();
}

function applyStyle() {
    cv.style.filter = o.blur > 0 ? `blur(${o.blur}px)` : "none";
    cv.style.transform = o.blur > 0 ? "scale(1.06)" : "none"; // esconde los bordes del blur
}

function run() {
    cancelAnimationFrame(raf);
    if (o.on && !paused && !document.hidden) raf = requestAnimationFrame(frame);
}

export function startBg(canvas: HTMLCanvasElement, opts: BgOpts) {
    cv = canvas;
    cv.width = W;
    cv.height = H;
    g = cv.getContext("2d")!;
    o = { ...opts };
    build();
    draw();
    applyStyle();
    run();
    document.addEventListener("visibilitychange", run);
}

export function updateBg(opts: BgOpts) {
    o = { ...opts };
    if (builtFor !== o.palette) build();
    draw();
    applyStyle();
    run();
}

/** Se pausa mientras juegas: cero consumo para tus FPS. */
export function pauseBg(p: boolean) {
    paused = p;
    run();
}
