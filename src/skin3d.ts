// Visor 3D de skin + cosméticos (three.js). Arrastra para girar, rueda para acercar.
import * as THREE from "three";
import rixityCapeUrl from "./assets/rixity-cape.png";

function box(
    w: number,
    h: number,
    d: number,
    mat: THREE.Material | THREE.Material[],
    ox: number,
    oy: number,
    oz: number,
): THREE.Group {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(ox, oy, oz);
    g.add(m);
    return g;
}

function tex(img: HTMLImageElement, x: number, y: number, w: number, h: number, flip = false): THREE.MeshBasicMaterial {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    if (flip) {
        t.wrapS = THREE.RepeatWrapping;
        t.repeat.x = -1;
    }
    return new THREE.MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.1, side: THREE.DoubleSide });
}

function faceMats(img: HTMLImageElement, [top, bot, right, front, left, back]: number[][], slim: boolean) {
    const k = slim ? 3 : 4;
    const f = ([x, y, w, h]: number[], fl = false) => tex(img, x, y, w, h, fl);
    return [f(right), f(left), f(top), f(bot), f(front, k === 3), f(back, k === 3)];
}

function buildChar(img: HTMLImageElement, slim: boolean) {
    const legacy = (img.naturalHeight || img.height || 64) <= 32;
    const armW = slim ? 3 : 4;
    const root = new THREE.Group();

    const head = box(8, 8, 8, faceMats(img, [[8, 0, 8, 8], [16, 0, 8, 8], [0, 8, 8, 8], [8, 8, 8, 8], [16, 8, 8, 8], [24, 8, 8, 8]], false), 0, 4, 0);
    if (!legacy) {
        const hat = new THREE.Mesh(
            new THREE.BoxGeometry(8.8, 8.8, 8.8),
                                   faceMats(img, [[40, 0, 8, 8], [48, 0, 8, 8], [32, 8, 8, 8], [40, 8, 8, 8], [48, 8, 8, 8], [56, 8, 8, 8]], false),
        );
        hat.position.set(0, 4, 0);
        head.add(hat);
    }
    head.position.set(0, 24, 0);
    root.add(head);

    root.add(box(8, 12, 4, faceMats(img, [[20, 16, 8, 4], [28, 16, 8, 4], [16, 20, 4, 12], [20, 20, 8, 12], [28, 20, 4, 12], [32, 20, 8, 12]], false), 0, 18, 0));

    const arm = (x: number, y: number, f: number[][], fl = false) => {
        const g = box(armW, 12, 4, faceMats(img, f, slim), x, y, 0);
        if (fl) g.scale.x = -1;
        return g;
    };
    root.add(arm(-(4 + armW / 2), 18, [[44, 16, armW, 4], [44 + armW, 16, armW, 4], [40, 20, 4, 12], [44, 20, armW, 12], [44 + armW, 20, 4, 12], [48 + armW, 20, armW, 12]]));
    if (legacy) {
        root.add(arm(4 + armW / 2, 18, [[44, 16, armW, 4], [44 + armW, 16, armW, 4], [40, 20, 4, 12], [44, 20, armW, 12], [44 + armW, 20, 4, 12], [48 + armW, 20, armW, 12]], true));
    } else {
        root.add(arm(4 + armW / 2, 18, [[36, 48, armW, 4], [36 + armW, 48, armW, 4], [32, 52, 4, 12], [36, 52, armW, 12], [36 + armW, 52, 4, 12], [40 + armW, 52, armW, 12]]));
    }

    const leg = (x: number, f: number[][], fl = false) => {
        const g = box(4, 12, 4, faceMats(img, f, false), x, 6, 0);
        if (fl) g.scale.x = -1;
        return g;
    };
    root.add(leg(-2, [[4, 16, 4, 4], [8, 16, 4, 4], [0, 20, 4, 12], [4, 20, 4, 12], [8, 20, 4, 12], [12, 20, 4, 12]]));
    if (legacy) {
        root.add(leg(2, [[4, 16, 4, 4], [8, 16, 4, 4], [0, 20, 4, 12], [4, 20, 4, 12], [8, 20, 4, 12], [12, 20, 4, 12]], true));
    } else {
        root.add(leg(2, [[20, 48, 4, 4], [24, 48, 4, 4], [16, 52, 4, 12], [20, 52, 4, 12], [24, 52, 4, 12], [28, 52, 4, 12]]));
    }

    if (!legacy) {
        const ov = (w: number, h: number, d: number, x: number, y: number, f: number[][]) =>
        box(w + 0.5, h + 0.5, d + 0.5, faceMats(img, f, slim), x, y, 0);
        root.add(ov(8, 12, 4, 0, 18, [[20, 32, 8, 4], [28, 32, 8, 4], [16, 36, 4, 12], [20, 36, 8, 12], [28, 36, 4, 12], [32, 36, 8, 12]]));
        root.add(ov(armW, 12, 4, -(4 + armW / 2), 18, [[44, 32, armW, 4], [44 + armW, 32, armW, 4], [40, 36, 4, 12], [44, 36, armW, 12], [44 + armW, 36, 4, 12], [48 + armW, 36, armW, 12]]));
        root.add(ov(armW, 12, 4, 4 + armW / 2, 18, [[52, 48, armW, 4], [52 + armW, 48, armW, 4], [48, 52, 4, 12], [52, 52, armW, 12], [52 + armW, 52, 4, 12], [56 + armW, 52, armW, 12]]));
        root.add(ov(4, 12, 4, -2, 6, [[4, 32, 4, 4], [8, 32, 4, 4], [0, 36, 4, 12], [4, 36, 4, 12], [8, 36, 4, 12], [12, 36, 4, 12]]));
        root.add(ov(4, 12, 4, 2, 6, [[4, 48, 4, 4], [8, 48, 4, 4], [0, 52, 4, 12], [4, 52, 4, 12], [8, 52, 4, 12], [12, 52, 4, 12]]));
    }

    root.position.y = -16;
    return root;
}

export type Cos3D = { id: string; slot: "CAPA" | "ALAS" | "AURA" | "ACCESORIO"; c1: string; c2: string } | null;

function capeTextureFromUrl(url: string): THREE.CanvasTexture {
    const out = document.createElement("canvas");
    out.width = 160;
    out.height = 256;
    const octx = out.getContext("2d")!;
    octx.imageSmoothingEnabled = false;

    const tex = new THREE.CanvasTexture(out);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;

    const img = new Image();
    img.onload = () => {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;

        const sx = Math.floor(w * 0.545);
        const sy = Math.floor(h * 0.175);
        const sw = Math.floor(w * 0.165);
        const sh = Math.floor(h * 0.515);

        octx.clearRect(0, 0, out.width, out.height);
        octx.drawImage(img, sx, sy, sw, sh, 0, 0, out.width, out.height);
        tex.needsUpdate = true;
    };
    img.src = url;

    return tex;
}

function makeCapeMesh(cos: NonNullable<Cos3D>): THREE.Mesh {
    const geo = new THREE.BoxGeometry(10, 16, 1);

    if (cos.id === "rixity-starter") {
        const texMap = capeTextureFromUrl(rixityCapeUrl);
        const edgeMat = new THREE.MeshBasicMaterial({ color: 0x1b1f27 });
        const faceMat = new THREE.MeshBasicMaterial({
            map: texMap,
            transparent: true,
            alphaTest: 0.2,
            side: THREE.DoubleSide,
        });

        const mats = [edgeMat, edgeMat, edgeMat, edgeMat, faceMat, faceMat];
        const m = new THREE.Mesh(geo, mats);
        m.position.set(0, 16, -2.6);
        m.rotation.x = 0.12;
        return m;
    }

    const mat = new THREE.MeshBasicMaterial({ color: cos.c1, side: THREE.DoubleSide });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(0, 16, -2.6);
    m.rotation.x = 0.12;
    return m;
}

function buildCos(cos: Cos3D): THREE.Group | null {
    if (!cos) return null;
    const g = new THREE.Group();
    if (cos.slot === "CAPA") {
        g.add(makeCapeMesh(cos));
    } else if (cos.slot === "ALAS") {
        const mat = new THREE.MeshBasicMaterial({ color: cos.c1, side: THREE.DoubleSide });
        const wing = new THREE.BoxGeometry(12, 10, 0.8);
        const l = new THREE.Mesh(wing, mat);
        l.position.set(-8, 19, -2.6);
        l.rotation.y = 0.35;
        const r = new THREE.Mesh(wing, mat);
        r.position.set(8, 19, -2.6);
        r.rotation.y = -0.35;
        g.add(l, r);
    } else if (cos.slot === "AURA") {
        const ring = new THREE.Mesh(
            new THREE.TorusGeometry(11, 0.35, 10, 40),
                                    new THREE.MeshBasicMaterial({ color: cos.c2 }),
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.set(0, 15, 0);
        g.add(ring);
    } else if (cos.slot === "ACCESORIO") {
        const halo = new THREE.Mesh(
            new THREE.TorusGeometry(5.5, 0.45, 10, 32),
                                    new THREE.MeshBasicMaterial({ color: cos.c2 }),
        );
        halo.rotation.x = Math.PI / 2;
        halo.position.set(0, 33.5, 0);
        g.add(halo);
    }
    g.position.y = -16;
    return g;
}

export class Preview3D {
    private renderer: THREE.WebGLRenderer;
    private scene = new THREE.Scene();
    private camera: THREE.PerspectiveCamera;
    private pivot = new THREE.Group();
    private char: THREE.Group | null = null;
    private cosGroup: THREE.Group | null = null;
    private cosData: Cos3D = null;
    private active = false;
    private raf = 0;
    private yaw = 2.65;
    private pitch = 0.14;
    private dist = 56;
    private drag = false;
    private lx = 0;
    private ly = 0;
    private disposed = false;

    private constructor(private canvas: HTMLCanvasElement) {
        this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        const w = canvas.clientWidth || canvas.width || 300;
        const h = canvas.clientHeight || canvas.height || 360;
        this.renderer.setSize(w, h, false);
        this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 400);
        this.scene.add(this.pivot);
        this.placeCamera();
        this.bind();
    }

    static create(canvas: HTMLCanvasElement): Preview3D | null {
        try {
            return new Preview3D(canvas);
        } catch {
            return null;
        }
    }

    private placeCamera() {
        const cp = Math.cos(this.pitch);
        this.camera.position.set(
            Math.sin(this.yaw) * cp * this.dist,
                                 Math.sin(this.pitch) * this.dist,
                                 Math.cos(this.yaw) * cp * this.dist,
        );
        this.camera.lookAt(0, 0, 0);
    }

    private bind() {
        this.canvas.addEventListener("pointerdown", (e) => {
            this.drag = true;
            this.lx = e.clientX;
            this.ly = e.clientY;
            this.canvas.setPointerCapture(e.pointerId);
        });
        this.canvas.addEventListener("pointermove", (e) => {
            if (!this.drag) return;
            this.yaw -= (e.clientX - this.lx) * 0.012;
            this.pitch = Math.max(-0.85, Math.min(1.1, this.pitch + (e.clientY - this.ly) * 0.01));
            this.lx = e.clientX;
            this.ly = e.clientY;
            this.placeCamera();
        });
        const stop = (e: PointerEvent) => {
            if (!this.drag) return;
            this.drag = false;
            if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
        };
            this.canvas.addEventListener("pointerup", stop);
            this.canvas.addEventListener("pointercancel", stop);
            this.canvas.addEventListener(
                "wheel",
                (e) => {
                    e.preventDefault();
                    this.dist = Math.max(28, Math.min(105, this.dist + e.deltaY * 0.04));
                    this.placeCamera();
                },
                { passive: false },
            );
    }

    private clearObj(obj: THREE.Object3D | null) {
        if (!obj) return;
        this.pivot.remove(obj);
        obj.traverse((o) => {
            if (o instanceof THREE.Mesh) {
                o.geometry?.dispose();
                const ms = Array.isArray(o.material) ? o.material : [o.material];
                for (const m of ms) {
                    (m as THREE.MeshBasicMaterial)?.map?.dispose();
                    m?.dispose();
                }
            }
        });
    }

    setSkin(img: HTMLImageElement | null, slim: boolean) {
        this.clearObj(this.char);
        this.char = null;
        if (!img) return;
        this.char = buildChar(img, slim);
        this.pivot.add(this.char);
        this.renderOnce();
    }

    setCosmetic(cos: Cos3D) {
        this.cosData = cos;
        this.clearObj(this.cosGroup);
        this.cosGroup = buildCos(cos);
        if (this.cosGroup) this.pivot.add(this.cosGroup);
        this.renderOnce();
    }

    private renderOnce() {
        if (this.disposed) return;
        const w = this.canvas.clientWidth || this.canvas.width || 300;
        const h = this.canvas.clientHeight || this.canvas.height || 360;
        if (w > 0 && h > 0 && (this.renderer.domElement.width !== w || this.renderer.domElement.height !== h)) {
            this.renderer.setSize(w, h, false);
            this.camera.aspect = w / h;
            this.camera.updateProjectionMatrix();
        }
        this.renderer.render(this.scene, this.camera);
    }

    setActive(on: boolean) {
        if (this.disposed) return;
        this.active = on;
        cancelAnimationFrame(this.raf);
        if (!on) return;
        const tick = (t: number) => {
            if (!this.active || this.disposed) return;
            if (this.cosGroup && this.cosData?.slot === "AURA") {
                this.cosGroup.rotation.y = t * 0.0012;
            }
            this.renderOnce();
            this.raf = requestAnimationFrame(tick);
        };
        this.raf = requestAnimationFrame(tick);
    }

    dispose() {
        this.disposed = true;
        this.active = false;
        cancelAnimationFrame(this.raf);
        this.clearObj(this.char);
        this.clearObj(this.cosGroup);
        this.renderer.dispose();
    }
}
