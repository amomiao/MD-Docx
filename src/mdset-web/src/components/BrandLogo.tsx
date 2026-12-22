interface BrandLogoProps {
  size?: number;
}

/** 原创 MDSet Studio 矢量图标：Fluent 2 深海蓝渐变圆角 + 多页文件集叠层 + 几何 M↓ 标识 */
export function BrandLogo({ size = 20 }: BrandLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ flexShrink: 0, display: 'block' }}
    >
      <defs>
        <linearGradient id="mdset-logo-grad" x1="4" y1="4" x2="60" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0B5CAB" />
          <stop offset="100%" stopColor="#3898F2" />
        </linearGradient>
      </defs>
      <rect x="2.5" y="2.5" width="59" height="59" rx="14" fill="url(#mdset-logo-grad)" />
      <rect x="17" y="11" width="35" height="38" rx="5" fill="#FFFFFF" fillOpacity="0.38" />
      <rect x="11.5" y="16" width="37" height="37" rx="5" fill="#FFFFFF" fillOpacity="0.97" />
      <path
        d="M18 43V26.5L26.2 35.8L34.4 26.5V43"
        stroke="#0F6CBD"
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M41.8 26.5V42.5M38 38.2L41.8 43L45.6 38.2"
        stroke="#0EA5E9"
        strokeWidth="3.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
