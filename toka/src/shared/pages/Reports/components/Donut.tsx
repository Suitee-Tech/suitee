/**
 * Donut em SVG próprio.
 *
 * Duas pizzas da aba Vendas & Locações não geravam geometria com o Recharts —
 * mesmo dado e mesmo componente renderizam em outras abas, e não foi a medição,
 * a animação, os Cells nem o conteúdo dos dados (tudo verificado no navegador).
 * Em vez de continuar contornando a biblioteca, estes dois cards usam um donut
 * próprio: o desenho é determinístico e não depende de estado interno dela.
 */
export function Donut({
  data,
  colors,
  size = 190,
  thickness = 34,
  centerLabel,
  centerValue,
  onSliceClick,
}: {
  data: { name: string; value: number }[];
  colors: string[];
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerValue?: string;
  onSliceClick?: (name: string) => void;
}) {
  const total = data.reduce((sum, item) => sum + (Number(item.value) || 0), 0);
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;

  if (total <= 0) {
    return (
      <div className="flex items-center justify-center text-sm text-muted-foreground" style={{ height: size }}>
        Sem dados no período
      </div>
    );
  }

  let offset = 0;
  return (
    <div className="flex flex-wrap items-center justify-center gap-6">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Distribuição">
        <g transform={`rotate(-90 ${center} ${center})`}>
          {data.map((item, index) => {
            const value = Number(item.value) || 0;
            const fraction = value / total;
            const dash = fraction * circumference;
            const slice = (
              <circle
                key={item.name}
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke={colors[index % colors.length]}
                strokeWidth={thickness}
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={-offset}
                className={onSliceClick ? "cursor-pointer" : undefined}
                onClick={onSliceClick ? () => onSliceClick(item.name) : undefined}
              />
            );
            offset += dash;
            return slice;
          })}
        </g>
        {(centerValue || centerLabel) && (
          <>
            <text x={center} y={center} textAnchor="middle" dominantBaseline="middle" className="fill-foreground text-lg font-bold">
              {centerValue ?? ""}
            </text>
            <text x={center} y={center + 18} textAnchor="middle" dominantBaseline="middle" className="fill-muted-foreground text-caption">
              {centerLabel ?? ""}
            </text>
          </>
        )}
      </svg>
      <ul className="space-y-1.5">
        {data.map((item, index) => (
          <li key={item.name} className="flex items-center gap-2 text-xs">
            <span className="inline-block h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: colors[index % colors.length] }} />
            <span className="text-muted-foreground">{item.name}</span>
            <span className="font-bold text-foreground">
              {total > 0 ? `${Math.round(((Number(item.value) || 0) / total) * 100)}%` : "—"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
