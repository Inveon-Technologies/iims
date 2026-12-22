/** Three branches of one institute at sunrise. Decoration only. */
export function CampusArt({ className = "" }: { className?: string }) {
  const windows = (x: number, y: number, columns: number, rows: number, lit: number[]) =>
    Array.from({ length: columns * rows }, (_, index) => (
      <rect
        key={index} x={x + (index % columns) * 30} y={y + Math.floor(index / columns) * 36} width="16" height="22" rx="2"
        fill={lit.includes(index) ? "#ffdf9e" : "#0a3431"}
      />
    ));
  return (
    <svg aria-hidden viewBox="0 0 640 360" preserveAspectRatio="xMidYMax slice" className={className}>
      <circle cx="430" cy="170" r="92" fill="#f7a823" />
      <circle cx="430" cy="170" r="128" fill="#f7a823" opacity="0.16" />
      <path d="M0 262C90 214 170 232 260 246S470 200 640 240V360H0Z" fill="#17544f" />
      {/* The branch on the left */}
      <path d="M52 182H182V330H52Z" fill="#2f7d74" />
      <path d="M142 182H182V330H142Z" fill="#256860" />
      <path d="M42 170H192V184H42Z" fill="#8fc3b8" />
      {windows(68, 202, 4, 3, [1, 4, 6, 11])}
      {/* The main building, with a flag */}
      <path d="M238 128H402V330H238Z" fill="#e9f3ef" />
      <path d="M352 128H402V330H352Z" fill="#cfe2dc" />
      <path d="M224 130L320 74L416 130Z" fill="#f7a823" />
      <path d="M320 74L416 130H352Z" fill="#dd8f0f" />
      <path d="M318 26H322V78H318Z" fill="#e9f3ef" />
      <path d="M322 28C336 22 346 36 362 30V50C346 56 336 42 322 48Z" fill="#8fc3b8" />
      <circle cx="320" cy="110" r="11" fill="#fff" />
      <path d="M320 103V110L325 113" stroke="#0a3431" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      {windows(256, 150, 5, 3, [0, 3, 7, 11, 13])}
      <path d="M298 330V286A22 22 0 0 1 342 286V330Z" fill="#124744" />
      {/* The branch on the right */}
      <path d="M460 206H596V330H460Z" fill="#3b8d83" />
      <path d="M552 206H596V330H552Z" fill="#2f7d74" />
      <path d="M450 194H606V208H450Z" fill="#b5d3cd" />
      {windows(478, 224, 4, 2, [0, 2, 5])}
      <path d="M0 330C160 316 420 318 640 328V360H0Z" fill="#062523" />
      {/* Trees */}
      {[[24, 1], [212, 0.8], [434, 0.9], [620, 1.1]].map(([x, size]) => (
        <g key={x} transform={`translate(${x} 334) scale(${size})`}>
          <path d="M-2 0V-34H2V0Z" fill="#062523" />
          <ellipse cy="-46" rx="17" ry="24" fill="#3b9483" />
          <path d="M0-70A17 24 0 0 1 0-22Z" fill="#2a7567" />
        </g>
      ))}
    </svg>
  );
}
