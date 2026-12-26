import type { MonsterEntity, RoleId } from '../core/types';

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

export function getMonsterIconSvg(icon: MonsterEntity['icon']): string {
  switch (icon) {
    case 'skeleton':
      return `<svg viewBox="0 0 32 32" fill="none"><path d="M16 5c-5.5 0-9 3.8-9 8.8 0 3.2 1.5 5.6 3.5 6.8V24a2 2 0 002 2h7a2 2 0 002-2v-3.4c2-1.2 3.5-3.6 3.5-6.8C25 8.8 21.5 5 16 5z" fill="#dfd5c5" stroke="#534638" stroke-width="1.6"/><circle cx="12.5" cy="14" r="2.2" fill="#261f1a"/><circle cx="19.5" cy="14" r="2.2" fill="#261f1a"/><path d="M15 18l1-1.6 1 1.6h-2zM13 22v3M16 22v3M19 22v3" stroke="#261f1a" stroke-width="1.5" stroke-linecap="round"/></svg>`;
    case 'scorpion':
      return `<svg viewBox="0 0 32 32" fill="none"><ellipse cx="16" cy="18" rx="7" ry="5.5" fill="#9c4a3c" stroke="#3c1b15" stroke-width="1.6"/><path d="M16 12.5c0-5 4-7.5 8-6 1.8.7 1.6 3-.4 3.2" stroke="#c9614b" stroke-width="2.4" stroke-linecap="round"/><path d="M9 17l-4-3M9 20l-4 1M23 17l4-3M23 20l4 1" stroke="#c9614b" stroke-width="2" stroke-linecap="round"/><circle cx="13.5" cy="17" r="1.2" fill="#ffd166"/><circle cx="18.5" cy="17" r="1.2" fill="#ffd166"/></svg>`;
    case 'gargoyle':
      return `<svg viewBox="0 0 32 32" fill="none"><path d="M4 13l6-4 3 5-5 5-4-6zM28 13l-6-4-3 5 5 5 4-6z" fill="#6d6a75" stroke="#2f2c33" stroke-width="1.5"/><path d="M11 10l2-4 3 3 3-3 2 4v11l-5 4-5-4V10z" fill="#8d8996" stroke="#2f2c33" stroke-width="1.6"/><circle cx="13.8" cy="15" r="1.5" fill="#ff7b54"/><circle cx="18.2" cy="15" r="1.5" fill="#ff7b54"/></svg>`;
    case 'sentinel':
      return `<svg viewBox="0 0 32 32" fill="none"><path d="M16 4l9 5v9c0 5-4 8.5-9 10-5-1.5-9-5-9-10V9l9-5z" fill="#463b52" stroke="#b594d6" stroke-width="1.6"/><path d="M11 14h10M13 18h6" stroke="#e0aaff" stroke-width="2" stroke-linecap="round"/><circle cx="13" cy="12" r="1.4" fill="#ff5d8f"/><circle cx="19" cy="12" r="1.4" fill="#ff5d8f"/></svg>`;
    case 'boss_golem':
      return `<svg viewBox="0 0 32 32" fill="none"><path d="M6 10l4-6h12l4 6-2 15-8 4-8-4-2-15z" fill="#6b5139" stroke="#f5c973" stroke-width="1.8"/><path d="M10 12h12v4H10z" fill="#2b1e15"/><circle cx="13" cy="14" r="1.8" fill="#ff4d4d"/><circle cx="19" cy="14" r="1.8" fill="#ff4d4d"/><path d="M11 21h10M16 5v4" stroke="#f5c973" stroke-width="1.8" stroke-linecap="round"/></svg>`;
  }
}

export const ITEM_ICONS = {
  lock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/></svg>`,
  key: `<svg viewBox="0 0 32 32" fill="none"><circle cx="11" cy="13" r="5.5" fill="#f5c973" stroke="#7d5616" stroke-width="1.8"/><circle cx="11" cy="13" r="2" fill="#3a2c1e"/><path d="M16 15.5l10 8M22 20.5l3-2.5M24.5 22.8l2.5-2.2" stroke="#f5c973" stroke-width="2.6" stroke-linecap="round"/></svg>`,
  exitLocked: `<svg viewBox="0 0 32 32" fill="none"><path d="M7 27V13a9 9 0 0118 0v14H7z" fill="#3b3129" stroke="#8a7760" stroke-width="2"/><path d="M16 12v15M11 18h10" stroke="#70604e" stroke-width="1.8"/><circle cx="16" cy="18" r="2.3" fill="#a89074"/></svg>`,
  exitOpen: `<svg viewBox="0 0 32 32" fill="none"><path d="M7 27V13a9 9 0 0118 0v14H7z" fill="#1b3a4b" stroke="#f5c973" stroke-width="2.2"/><path d="M10.5 27V14.5a5.5 5.5 0 0111 0V27" fill="#4cc9f0" fill-opacity="0.35" stroke="#72efdd" stroke-width="1.6"/><circle cx="16" cy="16" r="2.6" fill="#fff3b0"/></svg>`,
  chest: `<svg viewBox="0 0 32 32" fill="none"><rect x="5" y="10" width="22" height="15" rx="2.5" fill="#8b5a2b" stroke="#f5c973" stroke-width="1.8"/><path d="M5 16h22" stroke="#f5c973" stroke-width="2"/><rect x="13.5" y="13.5" width="5" height="5" rx="1" fill="#ffd166" stroke="#5c3a16" stroke-width="1.2"/></svg>`,
  spring: `<svg viewBox="0 0 32 32" fill="none"><ellipse cx="16" cy="22" rx="10" ry="4.5" fill="#2a9d8f" stroke="#72efdd" stroke-width="1.6"/><path d="M16 7c-3.5 5-5.5 8-5.5 11a5.5 5.5 0 0011 0c0-3-2-6-5.5-11z" fill="#72efdd" fill-opacity="0.85" stroke="#e0fbfc" stroke-width="1.4"/></svg>`,
  monument: `<svg viewBox="0 0 32 32" fill="none"><path d="M10 26l1.5-17L16 5l4.5 4L22 26H10z" fill="#6e6357" stroke="#d8c3a5" stroke-width="1.6"/><path d="M16 10v10M13.5 14h5" stroke="#f5c973" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  entrance: `<svg viewBox="0 0 32 32" fill="none"><circle cx="16" cy="16" r="9" stroke="#a69076" stroke-width="1.6" stroke-dasharray="3 2"/><circle cx="16" cy="16" r="4" fill="#e5b35a" fill-opacity="0.45" stroke="#f5c973" stroke-width="1.4"/></svg>`,
};
