import type { SVGProps } from 'react';

export function Logo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 293.33 113.33"
      {...props}
    >
      <defs>
        <linearGradient
          id="green-gradient"
          x1="0"
          y1="0"
          x2="0"
          y2="100%"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#86d454" />
          <stop offset="100%" stopColor="#3d9c4a" />
        </linearGradient>
        <linearGradient
          id="blue-gradient"
          x1="0"
          y1="0"
          x2="0"
          y2="100%"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#2596e7" />
          <stop offset="100%" stopColor="#1e61f0" />
        </linearGradient>
      </defs>

      {/* Icono */}
      <g>
        {/* Barra verde */}
        <path
          d="M87.33,42.67h17.33v40H87.33V42.67Z"
          fill="url(#green-gradient)"
        />
        {/* Barra azul 1 */}
        <path
          d="M110,24h17.33v58.67H110V24Z"
          fill="url(#blue-gradient)"
        />
        {/* Barra azul 2 y check */}
        <path
          d="M132.67,36h17.33v46.67h-17.33V36Z"
          fill="url(#blue-gradient)"
        />
        <path
          d="M142,32.41l-7.33-7.33a2,2,0,0,1,0-2.82l2.82-2.82a2,2,0,0,1,2.83,0L147.67,26.8l10.45-10.45a2,2,0,0,1,2.83,0l2.82,2.82a2,2,0,0,1,0,2.82l-13.28,13.28a2,2,0,0,1-2.82,0Z"
          fill="#fff"
        />

        {/* Swooshes */}
        <path
          d="M36,76.67c24-18.67,82.67-12,126.67,13.33,14.28,8.2,29.11,11.53,44,8.67"
          fill="none"
          stroke="#3d9c4a"
          strokeWidth="8"
          strokeLinecap="round"
        />
        <path
          d="M26.67,66.67C52,48,110.67,54.67,154.67,80c25.43,14.67,52.1-2.46,64-16,14-16,30.67-21.33,52-18.67l-13.33-24-17.33,6.67Z"
          fill="url(#blue-gradient)"
        />
        {/* Píxeles */}
        <rect x="52" y="56.67" width="8" height="8" fill="#a1d884" />
        <rect x="64" y="60.67" width="8" height="8" fill="#a1d884" />
        <rect x="60" y="48.67" width="8" height="8" fill="#a1d884" />
        <rect x="72" y="52.67" width="8" height="8" fill="#3d9c4a" />
        <rect x="44" y="64.67" width="6" height="6" fill="#a1d884" />
      </g>

      {/* Texto */}
      <text
        x="5"
        y="110"
        fontFamily="Arial, sans-serif"
        fontSize="28"
        fontWeight="bold"
      >
        <tspan fill="#3a9d49">Contab</tspan>
        <tspan fill="#1e61f0">Flow</tspan>
      </text>

      {/* Lema */}
      <g fontFamily="Arial, sans-serif" fontSize="10" fill="#6c757d">
        <line
          x1="184"
          y1="105.5"
          x2="198"
          y2="105.5"
          stroke="#6c757d"
          strokeWidth="1"
        />
        <text x="200" y="108">
          CONTABILIDAD AUTOMÁTICA
        </text>
        <line
          x1="325"
          y1="105.5"
          x2="339"
          y2="105.5"
          stroke="#6c757d"
          strokeWidth="1"
          transform="translate(-70)"
        />
      </g>
    </svg>
  );
}
