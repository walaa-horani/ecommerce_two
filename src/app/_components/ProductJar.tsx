/**
 * Illustrated gummy jar, tinted per flavour. Stands in for the product
 * photography in the prototype (no photo assets are available).
 */
export function ProductJar({ color, label, size = 160 }: { color: string; label: string; size?: number }) {
  const id = `jar-${color.replace("#", "")}`;
  return (
    <svg width={size} height={size} viewBox="0 0 200 200" role="img" aria-label={`${label} jar`}>
      <defs>
        <linearGradient id={`${id}-body`} x1="0" x2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.85" />
          <stop offset="0.5" stopColor={color} />
          <stop offset="1" stopColor={color} stopOpacity="0.75" />
        </linearGradient>
      </defs>
      <ellipse cx="100" cy="176" rx="66" ry="8" fill="#1b1b2f" opacity="0.08" />
      <rect x="38" y="44" width="124" height="26" rx="8" fill={color} />
      <rect x="38" y="44" width="124" height="8" rx="4" fill="#fff" opacity="0.25" />
      <rect x="32" y="66" width="136" height="108" rx="18" fill={`url(#${id}-body)`} />
      <rect x="44" y="92" width="112" height="56" rx="10" fill="#fff" opacity="0.9" />
      <text x="100" y="115" textAnchor="middle" fontSize="13" fontWeight="700" fill={color}>Snooze</text>
      <text x="100" y="134" textAnchor="middle" fontSize="8.5" fill="#4a4a5e">SLEEP GUMMIES</text>
      <circle cx="58" cy="160" r="5" fill="#fff" opacity="0.35" />
      <circle cx="142" cy="82" r="4" fill="#fff" opacity="0.35" />
    </svg>
  );
}
