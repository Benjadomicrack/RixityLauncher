type R = [number, number, number, number];

function blit(g: CanvasRenderingContext2D, img: HTMLImageElement, [sx, sy, sw, sh]: R, dx: number, dy: number, s: number, flip = false) {
    if (!flip) {
        g.drawImage(img, sx, sy, sw, sh, dx * s, dy * s, sw * s, sh * s);
        return;
    }
    g.save();
    g.translate((dx + sw) * s, dy * s);
    g.scale(-1, 1);
    g.drawImage(img, sx, sy, sw, sh, 0, 0, sw * s, sh * s);
    g.restore();
}

export function drawFigure(cv: HTMLCanvasElement, img: HTMLImageElement, slim: boolean, s = 8) {
    const g = cv.getContext("2d")!;
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, cv.width, cv.height);
    const modern = img.height >= 64, w = slim ? 3 : 4;

    const figure = (ox: number, back: boolean) => {
        blit(g, img, [back ? 24 : 8, 8, 8, 8], ox + 4, 0, s);
        blit(g, img, [back ? 56 : 40, 8, 8, 8], ox + 4, 0, s);
        blit(g, img, [back ? 32 : 20, 20, 8, 12], ox + 4, 8, s);
        if (modern) blit(g, img, [back ? 32 : 20, 36, 8, 12], ox + 4, 8, s);

        const arm = (right: boolean, x: number) => {
            if (right) {
                const fx = back ? 48 + w : 44;
                blit(g, img, [fx, 20, w, 12], x, 8, s);
                if (modern) blit(g, img, [fx, 36, w, 12], x, 8, s);
            } else if (modern) {
                blit(g, img, [back ? 40 + w : 36, 52, w, 12], x, 8, s);
                blit(g, img, [back ? 56 + w : 52, 52, w, 12], x, 8, s);
            } else {
                blit(g, img, [back ? 48 + w : 44, 20, w, 12], x, 8, s, true);
            }
        };
        // vista frontal: a la izquierda del espectador está el brazo derecho del personaje
        arm(!back, ox + 4 - w);
        arm(back, ox + 12);

        const leg = (right: boolean, x: number) => {
            if (right) {
                blit(g, img, [back ? 12 : 4, 20, 4, 12], x, 20, s);
                if (modern) blit(g, img, [back ? 12 : 4, 36, 4, 12], x, 20, s);
            } else if (modern) {
                blit(g, img, [back ? 28 : 20, 52, 4, 12], x, 20, s);
                blit(g, img, [back ? 12 : 4, 52, 4, 12], x, 20, s);
            } else {
                blit(g, img, [back ? 12 : 4, 20, 4, 12], x, 20, s, true);
            }
        };
        leg(!back, ox + 4);
        leg(back, ox + 8);
    };
    figure(0, false);
    figure(20, true);
}

export const FIGURE_SIZE = (s: number): [number, number] => [36 * s, 32 * s];

export function drawHead(cv: HTMLCanvasElement, img: HTMLImageElement) {
    const g = cv.getContext("2d")!;
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, cv.width, cv.height);
    g.drawImage(img, 8, 8, 8, 8, 0, 0, cv.width, cv.height);
    g.drawImage(img, 40, 8, 8, 8, 0, 0, cv.width, cv.height);
}
