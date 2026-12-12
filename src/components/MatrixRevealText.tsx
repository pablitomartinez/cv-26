import { ReactNode, useEffect, useMemo, useRef, useState } from "react";

export interface MatrixRevealTextProps {
  text: string;
  animate?: boolean;
  className?: string;
  renderText?: (visibleText: string) => ReactNode;
  onComplete?: () => void;
}

interface GraphemeSegmenter {
  segment: (input: string) => Iterable<{ segment: string }>;
}

type GraphemeSegmenterConstructor = new (
  locales?: string | string[],
  options?: { granularity: "grapheme" },
) => GraphemeSegmenter;

const MIN_DURATION_MS = 240;
const MAX_DURATION_MS = 2400;
const MS_PER_GRAPHEME = 14;
const FRAME_INTERVAL_MS = 22;

const splitGraphemes = (text: string): string[] => {
  const Segmenter = (
    Intl as unknown as { Segmenter?: GraphemeSegmenterConstructor }
  ).Segmenter;

  if (typeof Segmenter === "function") {
    try {
      const segmenter = new Segmenter(undefined, { granularity: "grapheme" });
      return Array.from(segmenter.segment(text), (part) => part.segment);
    } catch {
      // Fall back to code points when Intl.Segmenter is unavailable.
    }
  }

  return Array.from(text);
};

const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const MatrixRevealText = ({
  text,
  animate = true,
  className,
  renderText,
  onComplete,
}: MatrixRevealTextProps) => {
  const graphemes = useMemo(() => splitGraphemes(text), [text]);
  const total = graphemes.length;
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);
  const [visibleCount, setVisibleCount] = useState(() =>
    typeof window !== "undefined" && animate && !prefersReducedMotion()
      ? 0
      : total,
  );
  const onCompleteRef = useRef(onComplete);
  const completedRef = useRef(false);

  onCompleteRef.current = onComplete;

  useEffect(() => {
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handleMotionChange = () => setReducedMotion(motionQuery.matches);

    motionQuery.addEventListener("change", handleMotionChange);
    return () => motionQuery.removeEventListener("change", handleMotionChange);
  }, []);

  useEffect(() => {
    completedRef.current = false;

    if (!animate || reducedMotion || total === 0) {
      setVisibleCount(total);
      if (animate && total > 0) onCompleteRef.current?.();
      return;
    }

    const duration = Math.min(
      MAX_DURATION_MS,
      Math.max(MIN_DURATION_MS, total * MS_PER_GRAPHEME),
    );
    const startedAt = performance.now();

    const tick = () => {
      const elapsed = performance.now() - startedAt;
      const nextCount = Math.min(
        total,
        Math.floor((elapsed / duration) * total),
      );

      setVisibleCount((current) => (current === nextCount ? current : nextCount));

      if (nextCount >= total) {
        window.clearInterval(interval);
        if (!completedRef.current) {
          completedRef.current = true;
          onCompleteRef.current?.();
        }
      }
    };

    setVisibleCount(0);
    const interval = window.setInterval(tick, FRAME_INTERVAL_MS);

    return () => window.clearInterval(interval);
  }, [animate, reducedMotion, total, text]);

  const visibleText = graphemes.slice(0, visibleCount).join("");
  const isAnimating = animate && !reducedMotion && visibleCount < total;

  return (
    <div
      className={`${isAnimating ? "matrix-reveal-glow" : ""} ${
        className ?? ""
      }`.trim()}
    >
      {renderText ? (
        renderText(visibleText)
      ) : (
        <span className="whitespace-pre-wrap">{visibleText}</span>
      )}
      {isAnimating && !renderText && (
        <span
          aria-hidden="true"
          className="matrix-reveal-cursor pointer-events-none select-none"
        >
          ▍
        </span>
      )}
    </div>
  );
};

export default MatrixRevealText;
