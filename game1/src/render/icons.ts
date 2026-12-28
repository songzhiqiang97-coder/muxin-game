import type { MonsterVisualId, RoleId } from '../core/types';

export function getRuneSvg(variant: number): string {
  const paths = [
    '<path d="M12 3v18M6 8l6-5 6 5M6 16l6 5 6-5"/>',
    '<polygon points="12,3 20,12 12,21 4,12"/><circle cx="12" cy="12" r="2.2"/>',
    '<path d="M5 6h14M12 6v14M7 12h10"/>',
    '<path d="M6 19L12 4l6 15M8 14h8"/>',
    '<circle cx="12" cy="12" r="7"/><path d="M12 5v14M5 12h14"/>',
    '<path d="M7 5l10 14M17 5L7 19M12 4v16"/>',
  ];
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${paths[variant % paths.length]}</svg>`;
}

export function getRoleIconSvg(roleId: RoleId): string {
  if (roleId === 'warrior') {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.8-3 8.5-7 10-4-1.5-7-5.2-7-10V6l7-3z"/><path d="M12 7v9M8.5 11.5h7"/></svg>`;
  }
  if (roleId === 'mage') {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l2.6 6.2L21 10l-5 4.4L17.4 21 12 17.5 6.6 21 8 14.4 3 10l6.4-1.8L12 2z"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 7v10M7 12h10"/></svg>`;
}

/**
 * High-contrast, distinctive multi-layered ancient-temple monster & Boss portraits.
 */
export function getMonsterIconSvg(icon: MonsterVisualId): string {
  switch (icon) {
    case 'skeleton_knight':
      return `<svg viewBox="0 0 48 48" fill="none">
        <defs>
          <radialGradient id="skGlow" cx="50%" cy="45%" r="50%"><stop offset="0%" stop-color="#64dfdf" stop-opacity="0.28"/><stop offset="100%" stop-color="#64dfdf" stop-opacity="0"/></radialGradient>
        </defs>
        <circle cx="24" cy="24" r="22" fill="url(#skGlow)"/>
        <path d="M36 9l4 3-11 18-4-2.5L36 9z" fill="#b8c4cc" stroke="#39444c" stroke-width="1.5"/>
        <path d="M25 25l6 3.5" stroke="#d9a05b" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M11 26c0-9 5-16 13-16s13 7 13 16l-3 10H14l-3-10z" fill="#2c3e45" stroke="#5c7b85" stroke-width="1.5"/>
        <path d="M24 12c-5.6 0-9.5 3.9-9.5 9.2 0 3.2 1.6 5.6 3.8 6.8V33a2 2 0 002 2h7.4a2 2 0 002-2v-5c2.2-1.2 3.8-3.6 3.8-6.8C33.5 15.9 29.6 12 24 12z" fill="#efe6d5" stroke="#4f4337" stroke-width="1.8"/>
        <ellipse cx="20.2" cy="21.5" rx="2.6" ry="2.2" fill="#182124"/>
        <ellipse cx="27.8" cy="21.5" rx="2.6" ry="2.2" fill="#182124"/>
        <circle cx="20.2" cy="21.5" r="1.2" fill="#56f0c8"/>
        <circle cx="27.8" cy="21.5" r="1.2" fill="#56f0c8"/>
        <path d="M23 26.2l1-2 1 2h-2zM20.5 31v4M24 31v4M27.5 31v4" stroke="#3a3027" stroke-width="1.7" stroke-linecap="round"/>
      </svg>`;

    case 'crimson_scorpion':
      return `<svg viewBox="0 0 48 48" fill="none">
        <defs>
          <radialGradient id="scGlow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#ff595e" stop-opacity="0.32"/><stop offset="100%" stop-color="#ff595e" stop-opacity="0"/></radialGradient>
        </defs>
        <circle cx="24" cy="24" r="22" fill="url(#scGlow)"/>
        <path d="M24 18c0-7.5 4.8-12 11-10.5 2.5.6 3.5 3.2 1.6 5.2-1.3 1.3-3.5 1-4.5-.5" stroke="#e63946" stroke-width="4" stroke-linecap="round"/>
        <circle cx="32.5" cy="12" r="2.6" fill="#9ef01a" stroke="#1b4332" stroke-width="1.2"/>
        <path d="M14 25c-4-4-7-2-7 2 0 3 3 4 6 2M34 25c4-4 7-2 7 2 0 3-3 4-6 2" fill="#b52a35" stroke="#450a11" stroke-width="1.6"/>
        <path d="M13 30l-5 4M14 34l-4 5M35 30l5 4M34 34l4 5" stroke="#d64045" stroke-width="2.2" stroke-linecap="round"/>
        <ellipse cx="24" cy="29" rx="10" ry="8" fill="#a82632" stroke="#3d0b11" stroke-width="2"/>
        <path d="M17 26c4 2 10 2 14 0M16 31c5 2 11 2 16 0" stroke="#ff8577" stroke-width="1.4" stroke-opacity="0.7"/>
        <circle cx="20.5" cy="25.5" r="1.7" fill="#ffd166"/>
        <circle cx="27.5" cy="25.5" r="1.7" fill="#ffd166"/>
      </svg>`;

    case 'rune_beetle':
      return `<svg viewBox="0 0 48 48" fill="none">
        <defs>
          <radialGradient id="rbGlow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#48cae4" stop-opacity="0.3"/><stop offset="100%" stop-color="#48cae4" stop-opacity="0"/></radialGradient>
        </defs>
        <circle cx="24" cy="24" r="22" fill="url(#rbGlow)"/>
        <path d="M14 19l-6-4M13 26H6M14 33l-6 4M34 19l6-4M35 26h7M34 33l6 4" stroke="#b08948" stroke-width="2.4" stroke-linecap="round"/>
        <path d="M20 13l-3-5 5 2M28 13l3-5-5 2" stroke="#f5c973" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <ellipse cx="24" cy="27" rx="12" ry="13.5" fill="#2d4c5c" stroke="#f5c973" stroke-width="2"/>
        <path d="M24 14v26M15 22h18" stroke="#f5c973" stroke-width="1.6"/>
        <polygon points="24,20 29,27 24,34 19,27" fill="#48cae4" fill-opacity="0.65" stroke="#caf0f8" stroke-width="1.4"/>
        <circle cx="20.5" cy="17.5" r="1.5" fill="#ffd166"/>
        <circle cx="27.5" cy="17.5" r="1.5" fill="#ffd166"/>
      </svg>`;

    case 'obsidian_gargoyle':
      return `<svg viewBox="0 0 48 48" fill="none">
        <defs>
          <radialGradient id="ogGlow" cx="50%" cy="45%" r="50%"><stop offset="0%" stop-color="#ff9f43" stop-opacity="0.32"/><stop offset="100%" stop-color="#ff9f43" stop-opacity="0"/></radialGradient>
        </defs>
        <circle cx="24" cy="24" r="22" fill="url(#ogGlow)"/>
        <path d="M4 17l11-7 4 10-8 9-7-12zM44 17l-11-7-4 10 8 9 7-12z" fill="#3c3a47" stroke="#7d788f" stroke-width="1.6" stroke-linejoin="round"/>
        <path d="M16 14l-3-8 6 4 5-3 5 3 6-4-3 8v15l-8 8-8-8V14z" fill="#595569" stroke="#221f29" stroke-width="2"/>
        <path d="M18 22l4 2-4 1.5M30 22l-4 2 4 1.5" fill="#ff6b35"/>
        <path d="M20 30h8M22 30l-1 3M26 30l1 3" stroke="#e2d9c8" stroke-width="1.7" stroke-linecap="round"/>
      </svg>`;

    case 'shadow_priest':
      return `<svg viewBox="0 0 48 48" fill="none">
        <defs>
          <radialGradient id="spGlow" cx="50%" cy="45%" r="50%"><stop offset="0%" stop-color="#c77dff" stop-opacity="0.35"/><stop offset="100%" stop-color="#c77dff" stop-opacity="0"/></radialGradient>
        </defs>
        <circle cx="24" cy="24" r="22" fill="url(#spGlow)"/>
        <path d="M38 11v28" stroke="#c99b49" stroke-width="2.4" stroke-linecap="round"/>
        <circle cx="38" cy="10" r="4" fill="#ff4d6d" stroke="#ffd166" stroke-width="1.5"/>
        <path d="M24 7c-8 4-13 13-13 24l13 8 13-8c0-11-5-20-13-24z" fill="#3a1c5e" stroke="#b583e8" stroke-width="1.8"/>
        <path d="M24 12c-5 3-7.5 8-7.5 14h15c0-6-2.5-11-7.5-14z" fill="#160a24"/>
        <circle cx="20.5" cy="20.5" r="2" fill="#ff4d6d"/>
        <circle cx="27.5" cy="20.5" r="2" fill="#ff4d6d"/>
        <path d="M18 30l6 4 6-4" stroke="#f5c973" stroke-width="1.8" stroke-linecap="round"/>
      </svg>`;

    case 'bronze_automaton':
      return `<svg viewBox="0 0 48 48" fill="none">
        <defs>
          <radialGradient id="baGlow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#e9c46a" stop-opacity="0.34"/><stop offset="100%" stop-color="#e9c46a" stop-opacity="0"/></radialGradient>
        </defs>
        <circle cx="24" cy="24" r="22" fill="url(#baGlow)"/>
        <rect x="11" y="13" width="26" height="24" rx="5" fill="#4f6d63" stroke="#e9c46a" stroke-width="2"/>
        <path d="M17 13V8h14v5M7 19h4v12H7zM37 19h4v12h-4z" fill="#3b524a" stroke="#c99b49" stroke-width="1.6"/>
        <rect x="16" y="17" width="16" height="5" rx="2" fill="#1a2421" stroke="#c99b49" stroke-width="1.2"/>
        <rect x="18" y="18.5" width="12" height="2" rx="1" fill="#ffbe0b"/>
        <circle cx="24" cy="29.5" r="4.5" fill="#2a1f14" stroke="#f5c973" stroke-width="2"/>
        <circle cx="24" cy="29.5" r="2" fill="#ff9f1c"/>
      </svg>`;

    case 'boss_anu':
      return `<svg viewBox="0 0 48 48" fill="none">
        <defs>
          <radialGradient id="bAnu" cx="50%" cy="50%" r="52%"><stop offset="0%" stop-color="#f5c973" stop-opacity="0.45"/><stop offset="100%" stop-color="#f5c973" stop-opacity="0"/></radialGradient>
        </defs>
        <circle cx="24" cy="24" r="23" fill="url(#bAnu)"/>
        <path d="M13 18L11 5l7 7h12l7-7-2 13 4 17-15 8-15-8 4-17z" fill="#4f3e2e" stroke="#f5c973" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M16 14l8-5 8 5" stroke="#ffd166" stroke-width="2.2" stroke-linecap="round"/>
        <rect x="15" y="19" width="18" height="6" rx="2" fill="#1d140d"/>
        <circle cx="19.5" cy="22" r="2.2" fill="#ff4d4d"/>
        <circle cx="28.5" cy="22" r="2.2" fill="#ff4d4d"/>
        <path d="M24 27v11M18 32h12" stroke="#ffd166" stroke-width="2.2" stroke-linecap="round"/>
      </svg>`;

    case 'boss_set':
      return `<svg viewBox="0 0 48 48" fill="none">
        <defs>
          <radialGradient id="bSet" cx="50%" cy="50%" r="52%"><stop offset="0%" stop-color="#ff4d6d" stop-opacity="0.46"/><stop offset="100%" stop-color="#ff4d6d" stop-opacity="0"/></radialGradient>
        </defs>
        <circle cx="24" cy="24" r="23" fill="url(#bSet)"/>
        <path d="M15 12l4-5 5 4 5-4 4 5" stroke="#ffd166" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M11 21c-6-5-7 3-4 8 2 3 6 3 8 0M37 21c6-5 7 3 4 8-2 3-6 3-8 0" fill="#a4133c" stroke="#ffd166" stroke-width="1.8"/>
        <path d="M24 14l11 7-2 16-9 6-9-6-2-16 11-7z" fill="#590d22" stroke="#ff758f" stroke-width="2"/>
        <circle cx="19.5" cy="24" r="2.2" fill="#ffd166"/>
        <circle cx="28.5" cy="24" r="2.2" fill="#ffd166"/>
        <path d="M19 32l5 3 5-3" stroke="#ffccd5" stroke-width="2" stroke-linecap="round"/>
      </svg>`;

    case 'boss_horus':
      return `<svg viewBox="0 0 48 48" fill="none">
        <defs>
          <radialGradient id="bHor" cx="50%" cy="45%" r="52%"><stop offset="0%" stop-color="#ffbe0b" stop-opacity="0.48"/><stop offset="100%" stop-color="#ffbe0b" stop-opacity="0"/></radialGradient>
        </defs>
        <circle cx="24" cy="24" r="23" fill="url(#bHor)"/>
        <circle cx="24" cy="11" r="6" fill="#ffbe0b" stroke="#fff3b0" stroke-width="1.8"/>
        <path d="M3 20l13-6 4 12-9 9-8-15zM45 20l-13-6-4 12 9 9 8-15z" fill="#b57d1f" stroke="#ffe169" stroke-width="1.8"/>
        <path d="M16 17h16l-2 18-6 7-6-7-2-18z" fill="#2c3e50" stroke="#ffd166" stroke-width="2"/>
        <path d="M20 24l4-2 4 2-4 5-4-5z" fill="#ffd166"/>
        <circle cx="20" cy="22" r="1.6" fill="#72efdd"/>
        <circle cx="28" cy="22" r="1.6" fill="#72efdd"/>
      </svg>`;

    case 'boss_osiris':
      return `<svg viewBox="0 0 48 48" fill="none">
        <defs>
          <radialGradient id="bOsi" cx="50%" cy="50%" r="52%"><stop offset="0%" stop-color="#b565ff" stop-opacity="0.52"/><stop offset="100%" stop-color="#b565ff" stop-opacity="0"/></radialGradient>
        </defs>
        <circle cx="24" cy="24" r="23" fill="url(#bOsi)"/>
        <ellipse cx="24" cy="24" rx="20" ry="9" transform="rotate(-25 24 24)" stroke="#f5c973" stroke-width="1.8" stroke-dasharray="4 3"/>
        <ellipse cx="24" cy="24" rx="20" ry="9" transform="rotate(25 24 24)" stroke="#c77dff" stroke-width="1.8" stroke-dasharray="4 3"/>
        <polygon points="24,6 38,16 34,36 24,42 14,36 10,16" fill="#240046" stroke="#f5c973" stroke-width="2.2"/>
        <path d="M14 24c3-5 7-7 10-7s7 2 10 7c-3 5-7 7-10 7s-7-2-10-7z" fill="#3c096c" stroke="#e0aaff" stroke-width="1.8"/>
        <circle cx="24" cy="24" r="3.6" fill="#ffbe0b"/>
        <circle cx="24" cy="24" r="1.6" fill="#10002b"/>
      </svg>`;
  }
}

export const ITEM_ICONS = {
  lock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/></svg>`,
  key: `<svg viewBox="0 0 36 36" fill="none"><circle cx="13" cy="14" r="6.5" fill="#f5c973" stroke="#7d5616" stroke-width="2"/><circle cx="13" cy="14" r="2.2" fill="#3a2c1e"/><path d="M18.5 17.5l11 9M25 22.8l3.5-2.8M27.8 25.2l3-2.5" stroke="#f5c973" stroke-width="3" stroke-linecap="round"/></svg>`,
  exitLocked: `<svg viewBox="0 0 36 36" fill="none"><path d="M7 31V15a11 11 0 0122 0v16H7z" fill="#362c24" stroke="#9e876c" stroke-width="2.2"/><path d="M18 13v18M12 21h12" stroke="#70604e" stroke-width="2"/><circle cx="18" cy="21" r="2.8" fill="#d9a05b"/></svg>`,
  exitOpen: `<svg viewBox="0 0 36 36" fill="none"><path d="M7 31V15a11 11 0 0122 0v16H7z" fill="#153547" stroke="#f5c973" stroke-width="2.4"/><path d="M11 31V16.5a7 7 0 0114 0V31" fill="#4cc9f0" fill-opacity="0.4" stroke="#72efdd" stroke-width="1.8"/><circle cx="18" cy="19" r="3" fill="#fff3b0"/></svg>`,
  chestLocked: `<svg viewBox="0 0 36 36" fill="none"><rect x="5" y="11" width="26" height="18" rx="3" fill="#7f4f24" stroke="#f5c973" stroke-width="2"/><path d="M5 18h26" stroke="#f5c973" stroke-width="2.2"/><path d="M11 11v18M25 11v18" stroke="#c99b49" stroke-width="1.6" stroke-opacity="0.65"/><rect x="15" y="15" width="6" height="6.5" rx="1.2" fill="#ffd166" stroke="#4a2c0f" stroke-width="1.4"/><circle cx="18" cy="18.2" r="1.1" fill="#3a2008"/></svg>`,
  spring: `<svg viewBox="0 0 36 36" fill="none"><ellipse cx="18" cy="25" rx="11.5" ry="5" fill="#21867a" stroke="#72efdd" stroke-width="1.8"/><path d="M18 7c-4 6-6.2 9.5-6.2 13a6.2 6.2 0 0012.4 0c0-3.5-2.2-7-6.2-13z" fill="#72efdd" fill-opacity="0.88" stroke="#e0fbfc" stroke-width="1.6"/></svg>`,
  monument: `<svg viewBox="0 0 36 36" fill="none"><path d="M11 30l2-19 5-5 5 5 2 19H11z" fill="#685e53" stroke="#e0ccb0" stroke-width="1.8"/><path d="M18 11v12M15 16h6" stroke="#f5c973" stroke-width="2" stroke-linecap="round"/></svg>`,
  entrance: `<svg viewBox="0 0 36 36" fill="none"><circle cx="18" cy="18" r="11" stroke="#b89f80" stroke-width="1.8" stroke-dasharray="3.5 2.5"/><circle cx="18" cy="18" r="5" fill="#f5c973" fill-opacity="0.5" stroke="#f5c973" stroke-width="1.6"/></svg>`,
  pit: `<svg viewBox="0 0 36 36" fill="none"><polygon points="6,11 14,6 26,8 31,17 27,28 15,31 7,24" fill="#070605" stroke="#594a3c" stroke-width="2" stroke-linejoin="round"/><polygon points="10,14 16,10 24,12 27,18 24,25 16,27 11,22" fill="#020202" stroke="#362c23" stroke-width="1.4"/><path d="M12 18l5 3 6-4M14 23l5-1" stroke="#2c241d" stroke-width="1.3" stroke-linecap="round"/></svg>`,
};
