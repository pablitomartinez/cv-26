import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";

export interface TechBurstHandle {
  burst: (clientX: number, clientY: number, intensity?: number) => void;
}

interface TechBurstCanvasProps {
  className?: string;
}

type ParticleKind = "spark" | "node" | "triangle" | "diamond" | "hex";

interface ColorTone {
  hue: number;
  saturation: number;
  lightness: number;
}

interface BurstParticle {
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  age: number;
  life: number;
  rotation: number;
  spin: number;
  tone: ColorTone;
}

interface EnergyRing {
  x: number;
  y: number;
  age: number;
  life: number;
  startRadius: number;
  endRadius: number;
  width: number;
  tone: ColorTone;
}

const MAX_DPR = 2;
const MAX_PARTICLES = 220;
const MIN_PARTICLES = 36;
const PARTICLE_DRAG = 2.35;
const GRAVITY = 42;
const FALLBACK_TONE: ColorTone = { hue: 160, saturation: 80, lightness: 45 };

const hsla = (tone: ColorTone, alpha: number): string =>
  `hsla(${tone.hue}, ${tone.saturation}%, ${tone.lightness}%, ${alpha})`;

const resolveThemeTones = (): ColorTone[] => {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue("--primary")
    .trim();
  const match = raw.match(/([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/);
  const base = match
    ? {
        hue: Number.parseFloat(match[1]),
        saturation: Number.parseFloat(match[2]),
        lightness: Number.parseFloat(match[3]),
      }
    : FALLBACK_TONE;

  return [
    base,
    {
      hue: base.hue,
      saturation: Math.min(100, base.saturation + 12),
      lightness: Math.min(78, base.lightness + 20),
    },
    {
      hue: base.hue,
      saturation: Math.min(100, base.saturation + 20),
      lightness: Math.min(88, base.lightness + 34),
    },
    {
      hue: base.hue,
      saturation: Math.max(40, base.saturation - 18),
      lightness: Math.max(24, base.lightness - 8),
    },
  ];
};

const drawShape = (
  ctx: CanvasRenderingContext2D,
  kind: ParticleKind,
  size: number,
) => {
  ctx.beginPath();

  if (kind === "triangle") {
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.9, size * 0.7);
    ctx.lineTo(-size * 0.9, size * 0.7);
    ctx.closePath();
    return;
  }

  if (kind === "diamond") {
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.72, 0);
    ctx.lineTo(0, size);
    ctx.lineTo(-size * 0.72, 0);
    ctx.closePath();
    return;
  }

  const sides = 6;
  for (let side = 0; side < sides; side += 1) {
    const angle = (Math.PI * 2 * side) / sides - Math.PI / 2;
    const px = Math.cos(angle) * size * 0.82;
    const py = Math.sin(angle) * size * 0.82;

    if (side === 0) {
      ctx.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
    }
  }
  ctx.closePath();
};

const TechBurstCanvas = forwardRef<TechBurstHandle, TechBurstCanvasProps>(
  ({ className }, ref) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const particlesRef = useRef<BurstParticle[]>([]);
    const ringsRef = useRef<EnergyRing[]>([]);
    const animationFrameRef = useRef<number | null>(null);
    const lastTimeRef = useRef(0);
    const dprRef = useRef(1);
    const reducedMotionRef = useRef(false);

    const clearCanvas = useCallback(() => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) return;

      const dpr = dprRef.current || 1;
      ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
    }, []);

    const resizeCanvas = useCallback(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      const rect = canvas.getBoundingClientRect();
      const cssWidth = rect.width || window.innerWidth;
      const cssHeight = rect.height || window.innerHeight;
      const width = Math.max(1, Math.round(cssWidth * dpr));
      const height = Math.max(1, Math.round(cssHeight * dpr));

      dprRef.current = dpr;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      canvas.getContext("2d")?.setTransform(dpr, 0, 0, dpr, 0, 0);
    }, []);

    const stopAnimation = useCallback(() => {
      if (animationFrameRef.current !== null) {
        window.cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }

      particlesRef.current = [];
      ringsRef.current = [];
      lastTimeRef.current = 0;
      clearCanvas();
    }, [clearCanvas]);

    const step = useCallback(
      (now: number) => {
        animationFrameRef.current = null;

        const canvas = canvasRef.current;
        const ctx = canvas?.getContext("2d");
        if (!canvas || !ctx || reducedMotionRef.current) {
          particlesRef.current = [];
          ringsRef.current = [];
          clearCanvas();
          return;
        }

        const dpr = dprRef.current || 1;
        const width = canvas.width / dpr;
        const height = canvas.height / dpr;
        const dt = Math.min(
          Math.max(now - (lastTimeRef.current || now), 0) / 1000,
          0.05,
        );

        lastTimeRef.current = now;
        ctx.clearRect(0, 0, width, height);

        ringsRef.current = ringsRef.current.filter((ring) => {
          ring.age += dt;
          if (ring.age >= ring.life) return false;

          const progress = ring.age / ring.life;
          const eased = 1 - (1 - progress) ** 3;
          const radius =
            ring.startRadius + (ring.endRadius - ring.startRadius) * eased;
          const alpha = (1 - progress) ** 2 * 0.5;

          ctx.beginPath();
          ctx.arc(ring.x, ring.y, radius, 0, Math.PI * 2);
          ctx.strokeStyle = hsla(ring.tone, alpha);
          ctx.lineWidth = Math.max(0.4, ring.width * (1 - progress * 0.65));
          ctx.stroke();

          return true;
        });

        const alive: BurstParticle[] = [];
        const nodes: BurstParticle[] = [];

        for (const particle of particlesRef.current) {
          particle.age += dt;
          if (particle.age >= particle.life) continue;

          const drag = Math.exp(-PARTICLE_DRAG * dt);
          particle.vx *= drag;
          particle.vy = particle.vy * drag + GRAVITY * dt;
          particle.x += particle.vx * dt;
          particle.y += particle.vy * dt;
          particle.rotation += particle.spin * dt;

          if (
            particle.x < -160 ||
            particle.x > width + 160 ||
            particle.y < -180 ||
            particle.y > height + 180
          ) {
            continue;
          }

          const progress = particle.age / particle.life;
          const alpha = (1 - progress) ** 1.4;

          if (particle.kind === "spark") {
            const speed = Math.hypot(particle.vx, particle.vy) || 1;
            const tailX = particle.x - (particle.vx / speed) * particle.size * 4;
            const tailY = particle.y - (particle.vy / speed) * particle.size * 4;

            ctx.beginPath();
            ctx.moveTo(particle.x, particle.y);
            ctx.lineTo(tailX, tailY);
            ctx.strokeStyle = hsla(particle.tone, alpha);
            ctx.lineWidth = particle.size * 0.55;
            ctx.lineCap = "round";
            ctx.stroke();
          } else if (particle.kind === "node") {
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.fillStyle = hsla(particle.tone, 1);
            ctx.shadowColor = hsla(particle.tone, 0.85);
            ctx.shadowBlur = 10;
            ctx.beginPath();
            ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            nodes.push(particle);
          } else {
            ctx.save();
            ctx.globalAlpha = alpha * 0.85;
            ctx.translate(particle.x, particle.y);
            ctx.rotate(particle.rotation);
            ctx.strokeStyle = hsla(particle.tone, 1);
            ctx.lineWidth = 1.1;
            drawShape(ctx, particle.kind, particle.size);
            ctx.stroke();
            ctx.restore();
          }

          alive.push(particle);
        }

        particlesRef.current = alive;

        // Subtle network links between surviving nodes.
        for (let first = 0; first < nodes.length; first += 1) {
          for (let second = first + 1; second < nodes.length; second += 1) {
            const a = nodes[first];
            const b = nodes[second];
            const distance = Math.hypot(a.x - b.x, a.y - b.y);

            if (distance > 58) continue;

            const alpha = (1 - distance / 58) * 0.22;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.strokeStyle = hsla(a.tone, alpha);
            ctx.lineWidth = 0.7;
            ctx.stroke();
          }
        }

        if (alive.length > 0 || ringsRef.current.length > 0) {
          animationFrameRef.current = window.requestAnimationFrame(step);
        } else {
          lastTimeRef.current = 0;
          ctx.clearRect(0, 0, width, height);
        }
      },
      [clearCanvas],
    );

    const startAnimation = useCallback(() => {
      if (animationFrameRef.current !== null) return;

      lastTimeRef.current = performance.now();
      animationFrameRef.current = window.requestAnimationFrame(step);
    }, [step]);

    const burst = useCallback(
      (clientX: number, clientY: number, intensity = 1) => {
        if (
          reducedMotionRef.current ||
          window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ) {
          return;
        }

        const canvas = canvasRef.current;
        if (!canvas) return;

        if (canvas.width === 0 || canvas.height === 0) resizeCanvas();

        const rect = canvas.getBoundingClientRect();
        const x = clientX - rect.left;
        const y = clientY - rect.top;
        const safeIntensity = Math.min(Math.max(intensity, 0.5), 1.5);
        const particleCount = Math.min(
          MAX_PARTICLES,
          Math.round(MIN_PARTICLES * 1.45 * safeIntensity),
        );
        const tones = resolveThemeTones();
        const particles = particlesRef.current;
        const rings = ringsRef.current;

        for (let index = 0; index < particleCount; index += 1) {
          const kindRoll = Math.random();
          const kind: ParticleKind =
            kindRoll < 0.46
              ? "spark"
              : kindRoll < 0.68
                ? "node"
                : kindRoll < 0.82
                  ? "triangle"
                  : kindRoll < 0.92
                    ? "diamond"
                    : "hex";
          const angle = Math.random() * Math.PI * 2;
          const speed =
            (kind === "spark" ? 210 : 120) + Math.random() * 380 * safeIntensity;
          const shapeSize = 4 + Math.random() * 5;

          particles.push({
            kind,
            x,
            y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            size:
              kind === "spark"
                ? 1.1 + Math.random() * 1.1
                : kind === "node"
                  ? 1.6 + Math.random() * 1.8
                  : shapeSize * safeIntensity,
            age: 0,
            life: (kind === "spark" ? 0.5 : 0.72) + Math.random() * 0.5,
            rotation: Math.random() * Math.PI * 2,
            spin: (Math.random() - 0.5) * 9,
            tone: tones[index % tones.length],
          });
        }

        rings.push(
          {
            x,
            y,
            age: 0,
            life: 0.62,
            startRadius: 6,
            endRadius: 96 * safeIntensity,
            width: 1.6,
            tone: tones[1],
          },
          {
            x,
            y,
            age: 0,
            life: 0.86,
            startRadius: 12,
            endRadius: 150 * safeIntensity,
            width: 1,
            tone: tones[0],
          },
        );

        if (particles.length > MAX_PARTICLES) {
          particles.splice(0, particles.length - MAX_PARTICLES);
        }

        if (rings.length > 4) {
          rings.splice(0, rings.length - 4);
        }

        startAnimation();
      },
      [resizeCanvas, startAnimation],
    );

    useImperativeHandle(ref, () => ({ burst }), [burst]);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
      const handleMotionChange = () => {
        reducedMotionRef.current = motionQuery.matches;
        if (reducedMotionRef.current) stopAnimation();
      };

      reducedMotionRef.current = motionQuery.matches;
      resizeCanvas();

      const resizeObserver = new ResizeObserver(resizeCanvas);
      resizeObserver.observe(canvas);
      window.addEventListener("resize", resizeCanvas);
      motionQuery.addEventListener("change", handleMotionChange);

      return () => {
        window.removeEventListener("resize", resizeCanvas);
        motionQuery.removeEventListener("change", handleMotionChange);
        resizeObserver.disconnect();
        stopAnimation();
        canvas.width = 0;
        canvas.height = 0;
      };
    }, [resizeCanvas, stopAnimation]);

    return (
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-[102] h-full w-full ${
          className ?? ""
        }`}
      />
    );
  },
);

TechBurstCanvas.displayName = "TechBurstCanvas";

export default TechBurstCanvas;
