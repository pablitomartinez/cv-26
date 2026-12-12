import { useEffect, useRef } from "react";
import { Mesh, Program, Renderer, Triangle } from "ogl";

const VERTEX_SHADER = `
attribute vec2 position;
attribute vec2 uv;

varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision highp float;

varying vec2 vUv;

uniform float uTime;
uniform vec2 uPointer;
uniform float uAspect;
uniform vec3 uColor;
uniform float uIntensity;

void main() {
  vec2 uv = vUv;
  vec2 p = (uv - 0.5) * vec2(uAspect, 1.0);
  vec2 pointer = (uPointer - 0.5) * vec2(uAspect, 1.0);
  p += pointer * 0.035;

  float t = uTime * 0.16;

  // Low-frequency organic light field: two soft interfering waves.
  float waveA = sin(p.x * 1.25 + t + sin(p.y * 1.05 - t * 0.6) * 1.1);
  float waveB = cos(p.y * 1.55 - t * 0.8 + cos(p.x * 0.95 + t * 0.45) * 1.2);
  float field = 0.5 + 0.25 * (waveA + waveB);
  field = smoothstep(0.18, 0.92, field);
  field = pow(field, 1.7);

  vec2 glowCenter = vec2(-0.14, 0.1);
  float glow = exp(-dot(p - glowCenter, p - glowCenter) * 4.0);

  // Soft concentric contour hints, warped by the field.
  vec2 ringPoint = p * vec2(0.9, 1.25);
  float rings = 0.5 + 0.5 * sin(length(ringPoint) * 9.0 - t * 1.2 + field * 2.0);
  rings = pow(rings, 6.0);

  float pointerGlow = exp(-dot(p - pointer, p - pointer) * 8.0) * 0.3;

  float light = field * 0.55 + rings * 0.16 + glow * 0.65 + pointerGlow;

  // Fade all edges so the accent dissolves into the section background.
  float edge = smoothstep(0.0, 0.24, uv.x) * smoothstep(0.0, 0.24, 1.0 - uv.x)
             * smoothstep(0.0, 0.3, uv.y) * smoothstep(0.0, 0.3, 1.0 - uv.y);
  vec2 radialPoint = (uv - 0.5) * vec2(uAspect * 0.9, 1.0);
  float radial = 1.0 - smoothstep(0.35, 1.0, length(radialPoint));

  float alpha = light * edge * radial * 0.09 * uIntensity;
  gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.13));
}
`;

const FALLBACK_STYLE = {
  background:
    "radial-gradient(ellipse 82% 70% at 50% 42%, hsl(var(--primary) / 0.09), hsl(var(--primary) / 0.035) 52%, transparent 78%)",
  WebkitMaskImage:
    "radial-gradient(ellipse 88% 78% at 50% 44%, black 46%, transparent 86%)",
  maskImage:
    "radial-gradient(ellipse 88% 78% at 50% 44%, black 46%, transparent 86%)",
};

function parseHsl(value: string): [number, number, number] | null {
  const match = value.match(/^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/);
  if (!match) return null;

  return [Number(match[1]) / 360, Number(match[2]) / 100, Number(match[3]) / 100];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l, l, l];

  const hueToRgb = (p: number, q: number, channel: number) => {
    let t = channel;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;

  return [
    hueToRgb(p, q, h + 1 / 3),
    hueToRgb(p, q, h),
    hueToRgb(p, q, h - 1 / 3),
  ];
}

function getPrimaryRgb(element: HTMLElement): [number, number, number] {
  const raw = getComputedStyle(element).getPropertyValue("--primary").trim();
  const hsl = parseHsl(raw);

  // Fallback roughly matches the deep teal primary if the token is unavailable.
  return hsl ? hslToRgb(hsl[0], hsl[1], hsl[2]) : [0.1, 0.55, 0.45];
}

function getMaxDpr(): number {
  const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
  const compactViewport = window.innerWidth < 768;
  const maxDpr = coarsePointer || compactViewport ? 1 : 1.25;

  return Math.min(window.devicePixelRatio || 1, maxDpr);
}

const SkillsWebglBackdrop = () => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let failed = false;
    let visible = false;
    let pageHidden = document.visibilityState === "hidden";
    let teardown: (() => void) | null = null;
    let syncScene: (() => void) | null = null;

    const init = () => {
      if (disposed || failed || teardown) return;

      const cleanups: Array<() => void> = [];
      let renderer: Renderer | null = null;
      const cleanupAll = () => {
        for (let index = cleanups.length - 1; index >= 0; index -= 1) {
          try {
            cleanups[index]();
          } catch {
            // Keep releasing the remaining resources if one cleanup fails.
          }
        }
      };

      try {
        const probe = document.createElement("canvas");
        const probeGl =
          probe.getContext("webgl2") ?? probe.getContext("webgl");

        if (!probeGl) {
          failed = true;
          return;
        }

        probeGl.getExtension("WEBGL_lose_context")?.loseContext();

        const rendererInstance = new Renderer({
          alpha: true,
          antialias: false,
          depth: false,
          dpr: getMaxDpr(),
        });
        renderer = rendererInstance;
        const gl = rendererInstance.gl;

        if (!gl) {
          failed = true;
          return;
        }

        gl.clearColor(0, 0, 0, 0);

        const geometry = new Triangle(gl);
        const program = new Program(gl, {
          vertex: VERTEX_SHADER,
          fragment: FRAGMENT_SHADER,
          transparent: true,
          depthTest: false,
          depthWrite: false,
          uniforms: {
            uTime: { value: 0 },
            uPointer: { value: [0.5, 0.5] },
            uAspect: { value: 1 },
            uColor: { value: [0.1, 0.55, 0.45] },
            uIntensity: { value: 1 },
          },
        });

        if (!gl.getProgramParameter(program.program, gl.LINK_STATUS)) {
          throw new Error("Skills WebGL backdrop shader failed to link");
        }
        const mesh = new Mesh(gl, { geometry, program });
        const canvas = gl.canvas;

        canvas.className = "absolute inset-0 block h-full w-full";
        canvas.style.pointerEvents = "none";
        container.appendChild(canvas);

        cleanups.push(() => {
          if (canvas.parentNode === container) container.removeChild(canvas);
          gl.getExtension("WEBGL_lose_context")?.loseContext();
        });

        const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
        let reducedMotion = motionQuery.matches;
        let animating = false;
        let raf = 0;
        let elapsed = 0;
        let last = 0;
        const pointer: [number, number] = [0.5, 0.5];
        const pointerTarget: [number, number] = [0.5, 0.5];

        const draw = () => {
          program.uniforms.uTime.value = elapsed;
          program.uniforms.uPointer.value = pointer;
          rendererInstance.render({ scene: mesh });
        };

        const stop = () => {
          animating = false;
          if (raf) cancelAnimationFrame(raf);
          raf = 0;
        };

        const canAnimate = () =>
          !disposed && visible && !pageHidden && !reducedMotion;

        const tick = (now: number) => {
          raf = 0;
          if (!animating) return;

          if (last === 0) last = now;
          const delta = Math.max(0, Math.min((now - last) / 1000, 1 / 30));
          last = now;
          elapsed += delta;

          // Ease the pointer influence so the desktop reaction stays subtle.
          pointer[0] += (pointerTarget[0] - pointer[0]) * 0.08;
          pointer[1] += (pointerTarget[1] - pointer[1]) * 0.08;

          draw();
          raf = requestAnimationFrame(tick);
        };

        const sync = () => {
          if (canAnimate()) {
            if (!animating) {
              animating = true;
              last = 0;
              raf = requestAnimationFrame(tick);
            }
            return;
          }

          stop();
          if (reducedMotion && !disposed) draw();
        };
        syncScene = sync;

        const resize = () => {
          const rect = container.getBoundingClientRect();
          const width = Math.max(1, Math.round(rect.width));
          const height = Math.max(1, Math.round(rect.height));

          rendererInstance.dpr = getMaxDpr();
          rendererInstance.setSize(width, height);
          program.uniforms.uAspect.value = width / height;

          if (!animating) draw();
        };

        const resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(container);
        cleanups.push(() => resizeObserver.disconnect());

        const updateColor = () => {
          const [r, g, b] = getPrimaryRgb(container);
          program.uniforms.uColor.value = [r, g, b];
        };
        updateColor();

        const themeObserver = new MutationObserver(() => {
          updateColor();
          if (!animating) draw();
        });
        themeObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ["class"],
        });
        cleanups.push(() => themeObserver.disconnect());

        const onMotionChange = (event: MediaQueryListEvent) => {
          reducedMotion = event.matches;
          sync();
        };
        motionQuery.addEventListener("change", onMotionChange);
        cleanups.push(() => motionQuery.removeEventListener("change", onMotionChange));

        const onVisibilityChange = () => {
          pageHidden = document.visibilityState === "hidden";
          sync();
        };
        document.addEventListener("visibilitychange", onVisibilityChange);
        cleanups.push(() =>
          document.removeEventListener("visibilitychange", onVisibilityChange),
        );

        if (window.matchMedia("(pointer: fine)").matches) {
          const onPointerMove = (event: PointerEvent) => {
            const rect = canvas.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;

            const x = (event.clientX - rect.left) / rect.width;
            const y = (event.clientY - rect.top) / rect.height;
            pointerTarget[0] = Math.min(1, Math.max(0, x));
            pointerTarget[1] = Math.min(1, Math.max(0, 1 - y));
          };

          window.addEventListener("pointermove", onPointerMove, {
            passive: true,
          });
          cleanups.push(() =>
            window.removeEventListener("pointermove", onPointerMove),
          );
        }

        cleanups.push(stop);

        teardown = cleanupAll;
        resize();
        sync();
      } catch {
        failed = true;
        syncScene = null;
        cleanupAll();
        renderer?.gl?.getExtension("WEBGL_lose_context")?.loseContext();
      }
    };

    let observer: IntersectionObserver | null = null;

    if ("IntersectionObserver" in window) {
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;

          visible = entry.isIntersecting;
          if (visible) init();
          syncScene?.();
        },
        { rootMargin: "0px", threshold: 0 },
      );
      observer.observe(container);
    } else {
      visible = true;
      init();
    }

    return () => {
      disposed = true;
      observer?.disconnect();
      teardown?.();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
      style={FALLBACK_STYLE}
    />
  );
};

export default SkillsWebglBackdrop;
