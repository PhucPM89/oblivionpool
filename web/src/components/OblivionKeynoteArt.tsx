"use client";

export function OblivionKeynoteArt() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1200 540"
      className="pointer-events-none absolute inset-0 h-full w-full opacity-55"
      fill="none"
    >
      <defs>
        <radialGradient id="ob-gold-glow" cx="74%" cy="34%" r="48%">
          <stop offset="0%" stopColor="#c89b3c" stopOpacity="0.28" />
          <stop offset="48%" stopColor="#e5c158" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#080708" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ob-curve" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#c89b3c" stopOpacity="0.1" />
          <stop offset="50%" stopColor="#e5c158" stopOpacity="0.7" />
          <stop offset="100%" stopColor="#10b981" stopOpacity="0.8" />
        </linearGradient>
      </defs>
      <rect width="1200" height="540" fill="url(#ob-gold-glow)" />
      {/* 5-Tick Encrypted Demand / Supply Crossing Curves (Call Auction Uniform Clearing) */}
      <g stroke="#c89b3c" strokeOpacity="0.14">
        <line x1="680" y1="70" x2="680" y2="390" strokeDasharray="3 6" />
        <line x1="760" y1="70" x2="760" y2="390" strokeDasharray="3 6" />
        <line x1="840" y1="70" x2="840" y2="390" stroke="#e5c158" strokeOpacity="0.35" />
        <line x1="920" y1="70" x2="920" y2="390" strokeDasharray="3 6" />
        <line x1="1000" y1="70" x2="1000" y2="390" strokeDasharray="3 6" />
      </g>
      <path d="M650 120 Q 790 155, 840 225 T 1040 340" stroke="url(#ob-curve)" strokeWidth="2" />
      <path d="M650 340 Q 790 295, 840 225 T 1040 120" stroke="#c89b3c" strokeOpacity="0.45" strokeWidth="1.6" strokeDasharray="5 5" />
      <circle cx="840" cy="225" r="7" fill="#e5c158" />
      <circle cx="840" cy="225" r="20" stroke="#c89b3c" strokeOpacity="0.5" strokeWidth="1.2" />
      <circle cx="840" cy="225" r="42" stroke="#c89b3c" strokeOpacity="0.2" strokeDasharray="2 6" />
    </svg>
  );
}
