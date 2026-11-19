// Design tokens for surfaces that cannot read CSS variables: canvas charts (lightweight-charts),
// hand-drawn canvases and exported images. Every value comes from tokens.css at runtime, converted
// to rgb()/rgba() through a 1px canvas, so the oklch tokens work in any library and follow
// html.light when the theme changes.

const rgbaCache = new Map<string, [number, number, number, number]>();
let probe: CanvasRenderingContext2D | null = null;

function toRGBA(css: string): [number, number, number, number] {
  const hit = rgbaCache.get(css);
  if (hit) return hit;
  if (!probe) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    probe = canvas.getContext("2d", { willReadFrequently: true });
  }
  if (!probe) return [0, 0, 0, 1];
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = "rgba(0, 0, 0, 0)";
  probe.fillStyle = css;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
  const out: [number, number, number, number] = [r, g, b, a / 255];
  rgbaCache.set(css, out);
  return out;
}

/** The raw computed value of a custom property, e.g. token("--color-accent"). */
export function token(name: string): string {
  if (typeof document === "undefined") return "";
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/**
 * A colour token as an rgb()/rgba() string. Accepts "accent", "paper-2", "series-3"
 * or a full custom property name; alpha multiplies the token's own alpha.
 */
export function color(name: string, alpha = 1): string {
  if (typeof document === "undefined") return "rgba(0, 0, 0, 0)";
  const raw = token(name.startsWith("--") ? name : `--color-${name}`) || "rgba(0, 0, 0, 0)";
  const [r, g, b, a] = toRGBA(raw);
  const al = Math.round(a * alpha * 1000) / 1000;
  return al >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${al})`;
}
