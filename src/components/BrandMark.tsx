interface BrandMarkProps {
  size?: number;
  className?: string;
}

export function BrandMark({ size = 28, className = '' }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="16" fill="#09090B" />
      <rect
        x="0.75"
        y="0.75"
        width="62.5"
        height="62.5"
        rx="15.25"
        stroke="rgba(245, 244, 240, 0.14)"
        strokeWidth="1.5"
      />
      <path
        d="M32 15L14.5 29M32 15L49.5 29M17 27.1V48H47V27.1"
        stroke="#F5F4F0"
        strokeWidth="4.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="32" cy="36.75" r="4" fill="#F59E0B" />
    </svg>
  );
}
