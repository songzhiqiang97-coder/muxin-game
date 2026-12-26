import { BASE_TEMPLE_MAP } from './baseTemple';
import type { MapTheme } from './types';

const UPCOMING_MAPS: MapTheme[] = [
  {
    id: 'mechanism_shrine',
    name: '机关神庙',
    subtitle: '规划中 · 机关特色地图',
    description: '包含齿轮开关、压力石板与定时箭塔，可利用遗迹机关反杀怪物或解开密室。',
    unlocked: false,
    featureTags: ['齿轮机关', '联动开关', '即将推出'],
    monsters: BASE_TEMPLE_MAP.monsters,
    bossPool: BASE_TEMPLE_MAP.bossPool,
    getBoardSize: BASE_TEMPLE_MAP.getBoardSize,
  },
  {
    id: 'mist_ruins',
    name: '迷雾遗迹',
    subtitle: '规划中 · 迷雾特色地图',
    description: '浓厚战争迷雾笼罩神庙，需点燃古代火盆或借助视野技能看清怪物与线索。',
    unlocked: false,
    featureTags: ['战争迷雾', '古代火盆', '即将推出'],
    monsters: BASE_TEMPLE_MAP.monsters,
    bossPool: BASE_TEMPLE_MAP.bossPool,
    getBoardSize: BASE_TEMPLE_MAP.getBoardSize,
  },
  {
    id: 'venom_cavern',
    name: '剧毒沼窟',
    subtitle: '规划中 · 中毒特色地图',
    description: '遍布诅咒与毒雾石板，每翻板会叠加环境毒素，考验净化节奏与毒系反制。',
    unlocked: false,
    featureTags: ['毒雾石板', '环境叠毒', '即将推出'],
    monsters: BASE_TEMPLE_MAP.monsters,
    bossPool: BASE_TEMPLE_MAP.bossPool,
    getBoardSize: BASE_TEMPLE_MAP.getBoardSize,
  },
];

export const ALL_MAPS: MapTheme[] = [BASE_TEMPLE_MAP, ...UPCOMING_MAPS];

export function getMapTheme(mapId: string): MapTheme {
  return ALL_MAPS.find((m) => m.id === mapId) ?? BASE_TEMPLE_MAP;
}
