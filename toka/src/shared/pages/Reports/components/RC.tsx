import { useState, useEffect, useRef } from "react";

/**
 * Responsive container para gráficos Recharts.
 * Mede o contêiner com ResizeObserver e repassa width/height ao filho.
 */
export function RC({ height, children }: { height: number; children: React.ReactElement<Record<string, unknown>> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const measure = () => {
      const { width: w, height: h } = el.getBoundingClientRect();
      if (w > 0 && h > 0) {
        setDims((prev) => (prev && prev.w === Math.round(w) && prev.h === Math.round(h) ? prev : { w: Math.round(w), h: Math.round(h) }));
      }
    };

    const raf = requestAnimationFrame(measure);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  const chart =
    dims && dims.w > 0 && dims.h > 0
      ? (() => {
        const { type: Chart, props } = children;
        return <Chart {...props} width={dims.w} height={dims.h} />;
      })()
      : null;

  return (
    <div ref={ref} style={{ width: "100%", height, minHeight: 1, minWidth: 1, position: "relative" }}>
      {chart}
    </div>
  );
}
