/** Логотип: жёлтый квадрат со скошенными линиями (макет A1/A5). */
export function Logo({ size = 46 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      role="img"
      aria-label="Планирование отпусков"
    >
      <rect width="32" height="32" rx="8" fill="#FFD000" />
      <g stroke="#151515" strokeWidth="3" strokeLinecap="round">
        <path d="M10 23 24 9" />
        <path d="M15 23 27 11" />
        <path d="M6 21 16 11" />
      </g>
    </svg>
  );
}
