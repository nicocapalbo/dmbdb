<template>
  <svg class="bridge-signal" viewBox="0 0 530 180" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="bridge-spectrum">
        <stop stop-color="#20dfcb" stop-opacity="0" />
        <stop offset=".34" stop-color="#20dfcb" />
        <stop offset=".66" stop-color="#38baff" />
        <stop offset="1" stop-color="#907aff" />
      </linearGradient>
      <pattern id="bridge-grid" width="18" height="18" patternUnits="userSpaceOnUse">
        <circle cx="1" cy="1" r="1" fill="currentColor" opacity=".16" />
      </pattern>
    </defs>
    <rect x="105" width="425" height="180" fill="url(#bridge-grid)" />
    <g fill="none" stroke="url(#bridge-spectrum)">
      <path v-for="i in 13" :key="i" opacity=".4"
        :d="`M0 ${118 + i * 4} Q140 ${88 + i * 9} 268 ${143 + i * 3} T550 ${121 + i * 5}`" />
      <path d="M0 113 Q135 112 202 51 Q290 151 390 20 Q470 102 540 102 M0 126 L540 103" stroke-width="2" />
      <path d="M0 119 Q135 118 202 58 Q290 158 390 27 Q470 109 540 109 M0 130 L540 109" opacity=".55" />
      <path d="M201 145 V50 h3 V145 M388 135 V20 h4 V135" stroke-width="2" />
      <path d="M122 98v22 M142 90v29 M162 80v38 M182 67v50 M222 70v46 M242 84v31 M262 92v22 M282 94v19 M302 91v21 M322 83v29 M342 70v41 M362 52v58 M410 40v69 M430 57v50 M450 72v34 M470 84v22 M490 93v12 M510 99v5" opacity=".55" />
      <path class="bridge-pulse" d="M0 126 L540 103" stroke-width="4" stroke-dasharray="20 540" />
    </g>
    <g v-for="point in ['202 51', '390 20', '302 91', '450 72', '142 90']" :key="point" :transform="`translate(${point})`">
      <circle r="9" fill="#38baff" opacity=".2" />
      <circle r="3.5" fill="var(--app-surface)" stroke="#38baff" stroke-width="2" />
    </g>
  </svg>
</template>

<style scoped>
.bridge-signal {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 49%;
  max-height: 100%;
  pointer-events: none;
}
@media (prefers-reduced-motion: no-preference) {
  .bridge-pulse { animation: cross-bridge 1.8s ease-out both; }
  @keyframes cross-bridge { to { stroke-dashoffset: -540; } }
}
@container (max-width: 62rem) {
  .bridge-signal { width: 39%; top: 0; bottom: auto; }
}
@container (max-width: 38rem) {
  .bridge-signal { width: 55%; max-height: 4.25rem; }
}
</style>
