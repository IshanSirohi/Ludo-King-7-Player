import {
  PALETTE,
  type BoardTheme,
  type ColorIndex,
  type ColorPaletteEntry,
  type DiceSkin,
} from '@ludo/shared';

export type ColorblindShape =
  | 'circle'
  | 'triangle'
  | 'square'
  | 'diamond'
  | 'star'
  | 'cross'
  | 'hexagon';

export interface PlayerColorSpec extends ColorPaletteEntry {
  highlight: string;
  rim: string;
  mutedFill: string;
  mutedLight: string;
  symbol: ColorblindShape;
  symbolLabel: string;
}

/**
 * Exact high-contrast 7-player Ludo King palette with 3D highlight/rim shades
 * and distinct colorblind geometric symbols.
 */
export const PLAYER_COLORS: Record<ColorIndex, PlayerColorSpec> = {
  0: {
    ...PALETTE[0], // Red: #E53935 / #FFCDD2 / #8E0000
    highlight: '#FF8A80',
    rim: '#B71C1C',
    mutedFill: '#B46967',
    mutedLight: '#E8D5D5',
    symbol: 'circle',
    symbolLabel: 'Circle',
  },
  1: {
    ...PALETTE[1], // Green: #43A047 / #C8E6C9 / #1B5E20
    highlight: '#81C784',
    rim: '#2E7D32',
    mutedFill: '#749E76',
    mutedLight: '#DCE8DC',
    symbol: 'triangle',
    symbolLabel: 'Triangle',
  },
  2: {
    ...PALETTE[2], // Yellow: #FDD835 / #FFF9C4 / #F57F17
    highlight: '#FFF59D',
    rim: '#F9A825',
    mutedFill: '#CBB865',
    mutedLight: '#F3EED4',
    symbol: 'square',
    symbolLabel: 'Square',
  },
  3: {
    ...PALETTE[3], // Blue: #1E88E5 / #BBDEFB / #0D47A1
    highlight: '#64B5F6',
    rim: '#1565C0',
    mutedFill: '#6793BA',
    mutedLight: '#D4E2EE',
    symbol: 'diamond',
    symbolLabel: 'Diamond',
  },
  4: {
    ...PALETTE[4], // Purple: #8E24AA / #E1BEE7 / #4A148C
    highlight: '#BA68C8',
    rim: '#6A1B9A',
    mutedFill: '#966BA2',
    mutedLight: '#E5D8E9',
    symbol: 'star',
    symbolLabel: 'Star',
  },
  5: {
    ...PALETTE[5], // Orange: #FB8C00 / #FFE0B2 / #E65100
    highlight: '#FFB74D',
    rim: '#EF6C00',
    mutedFill: '#C29158',
    mutedLight: '#EFE1CF',
    symbol: 'cross',
    symbolLabel: 'Cross',
  },
  6: {
    ...PALETTE[6], // Cyan: #00ACC1 / #B2EBF2 / #006064
    highlight: '#4DD0E1',
    rim: '#00838F',
    mutedFill: '#5E9CA3',
    mutedLight: '#D3E9EC',
    symbol: 'hexagon',
    symbolLabel: 'Hexagon',
  },
};

export function getPlayerColor(colorIndex: ColorIndex): PlayerColorSpec {
  return PLAYER_COLORS[colorIndex] ?? PLAYER_COLORS[0];
}

export interface BoardThemeConfig {
  id: BoardTheme;
  name: string;
  subtitle: string;
  isDark: boolean;
  backdropCss: string;
  backdropColors: readonly [string, string, string];
  outerFrameStops: readonly [string, string, string];
  outerFrameStroke: string;
  goldRimStops: readonly [string, string, string, string];
  goldRimStroke: string;
  boardBedFill: string;
  boardBedStroke: string;
  tileFill: string;
  tileAltFill: string;
  tileSafeFill: string;
  tileStroke: string;
  tileInnerHighlight: string;
  starFill: string;
  starStroke: string;
  starInnerFill: string;
  yardCardFill: string;
  yardSlotFill: string;
  yardSlotStroke: string;
  centerBackdrop: string;
  centerSeamStroke: string;
  crownStyle: 'royal' | 'disco' | 'jungle' | 'egypt';
  crownColors: {
    fill: string;
    highlight: string;
    stroke: string;
    jewelA: string;
    jewelB: string;
  };
  padlockColors: {
    body: string;
    shackle: string;
    stroke: string;
    keyhole: string;
  };
  accentHex: string;
  previewSwatches: readonly [string, string, string];
}

export const BOARD_THEMES: Record<BoardTheme, BoardThemeConfig> = {
  'classic-royal': {
    id: 'classic-royal',
    name: 'Classic Royal',
    subtitle: 'Iconic royal blue & polished gold',
    isDark: false,
    backdropCss: 'radial-gradient(circle at 50% 35%, #104E9E 0%, #0A2A66 55%, #051438 100%)',
    backdropColors: ['#104E9E', '#0A2A66', '#051438'],
    outerFrameStops: ['#5A2D12', '#3B1B09', '#220E04'],
    outerFrameStroke: '#1A0902',
    goldRimStops: ['#FFF3A1', '#FFD000', '#D98A00', '#8A5200'],
    goldRimStroke: '#7A4700',
    boardBedFill: '#F7F1E1',
    boardBedStroke: '#B89548',
    tileFill: '#FFFFFF',
    tileAltFill: '#FAF6EB',
    tileSafeFill: '#FFF9DF',
    tileStroke: '#C7B89B',
    tileInnerHighlight: 'rgba(255, 255, 255, 0.85)',
    starFill: '#FFD54F',
    starStroke: '#B27A00',
    starInnerFill: '#FFF8CC',
    yardCardFill: '#FFFFFF',
    yardSlotFill: '#F8F4EA',
    yardSlotStroke: '#D5C9B1',
    centerBackdrop: '#FFFDF7',
    centerSeamStroke: '#D4A438',
    crownStyle: 'royal',
    crownColors: {
      fill: '#FFD000',
      highlight: '#FFF6B3',
      stroke: '#8A5500',
      jewelA: '#E53935',
      jewelB: '#1E88E5',
    },
    padlockColors: {
      body: '#FFD000',
      shackle: '#E5E7EB',
      stroke: '#6B4200',
      keyhole: '#451A03',
    },
    accentHex: '#FFD000',
    previewSwatches: ['#104E9E', '#FFD000', '#FFFFFF'],
  },
  'night-disco': {
    id: 'night-disco',
    name: 'Night Disco',
    subtitle: 'Midnight neon synth & chrome',
    isDark: true,
    backdropCss: 'radial-gradient(circle at 50% 35%, #2D105A 0%, #12082E 55%, #050212 100%)',
    backdropColors: ['#2D105A', '#12082E', '#050212'],
    outerFrameStops: ['#261C4D', '#151030', '#0A071A'],
    outerFrameStroke: '#05030D',
    goldRimStops: ['#80FFEA', '#00E5FF', '#FF2A85', '#7C3AED'],
    goldRimStroke: '#3B0764',
    boardBedFill: '#0D0E21',
    boardBedStroke: '#4C1D95',
    tileFill: '#171A38',
    tileAltFill: '#1D2145',
    tileSafeFill: '#24235A',
    tileStroke: '#3F4485',
    tileInnerHighlight: 'rgba(130, 240, 255, 0.16)',
    starFill: '#00F5D4',
    starStroke: '#0891B2',
    starInnerFill: '#CCFFF6',
    yardCardFill: '#12142B',
    yardSlotFill: '#1D2044',
    yardSlotStroke: '#4F56A3',
    centerBackdrop: '#101228',
    centerSeamStroke: '#00E5FF',
    crownStyle: 'disco',
    crownColors: {
      fill: '#00F5D4',
      highlight: '#E0FFFA',
      stroke: '#0E7490',
      jewelA: '#FF2A85',
      jewelB: '#FFD60A',
    },
    padlockColors: {
      body: '#FF2A85',
      shackle: '#80FFEA',
      stroke: '#4A044E',
      keyhole: '#FFFFFF',
    },
    accentHex: '#00F5D4',
    previewSwatches: ['#2D105A', '#00F5D4', '#FF2A85'],
  },
  'nature-jungle': {
    id: 'nature-jungle',
    name: 'Nature Jungle',
    subtitle: 'Carved teakwood & emerald canopy',
    isDark: false,
    backdropCss: 'radial-gradient(circle at 50% 35%, #16653B 0%, #0C3B22 55%, #04190E 100%)',
    backdropColors: ['#16653B', '#0C3B22', '#04190E'],
    outerFrameStops: ['#7C4B23', '#522E12', '#301907'],
    outerFrameStroke: '#1D0E03',
    goldRimStops: ['#F7E08B', '#D9A738', '#9F7018', '#5C3D07'],
    goldRimStroke: '#4D3205',
    boardBedFill: '#EFE4CA',
    boardBedStroke: '#9A7842',
    tileFill: '#FBF6E8',
    tileAltFill: '#F4ECD6',
    tileSafeFill: '#ECF5DC',
    tileStroke: '#B8A074',
    tileInnerHighlight: 'rgba(255, 252, 240, 0.8)',
    starFill: '#F4C430',
    starStroke: '#8C6208',
    starInnerFill: '#FFF5C0',
    yardCardFill: '#FCF8ED',
    yardSlotFill: '#EFE6CE',
    yardSlotStroke: '#BFA77A',
    centerBackdrop: '#F8F0DC',
    centerSeamStroke: '#A57C32',
    crownStyle: 'jungle',
    crownColors: {
      fill: '#E5B22A',
      highlight: '#FFF0A8',
      stroke: '#6D4A08',
      jewelA: '#10B981',
      jewelB: '#F59E0B',
    },
    padlockColors: {
      body: '#D9A738',
      shackle: '#D6D3D1',
      stroke: '#452806',
      keyhole: '#291704',
    },
    accentHex: '#4ADE80',
    previewSwatches: ['#16653B', '#7C4B23', '#FBF6E8'],
  },
  'egypt-gold': {
    id: 'egypt-gold',
    name: 'Egypt Gold',
    subtitle: 'Pharaoh sandstone & lapis lazuli',
    isDark: false,
    backdropCss: 'radial-gradient(circle at 50% 35%, #2D235A 0%, #161133 55%, #070514 100%)',
    backdropColors: ['#2D235A', '#161133', '#070514'],
    outerFrameStops: ['#D49B27', '#9A670B', '#5C3A03'],
    outerFrameStroke: '#382201',
    goldRimStops: ['#FFF8BD', '#FCD34D', '#D97706', '#78350F'],
    goldRimStroke: '#5E2A04',
    boardBedFill: '#F3DFB2',
    boardBedStroke: '#A17421',
    tileFill: '#FDF4DC',
    tileAltFill: '#F7E7C0',
    tileSafeFill: '#FFF7CE',
    tileStroke: '#C59C54',
    tileInnerHighlight: 'rgba(255, 249, 224, 0.85)',
    starFill: '#F59E0B',
    starStroke: '#78350F',
    starInnerFill: '#FEF3C7',
    yardCardFill: '#FEF8E8',
    yardSlotFill: '#F5E7C4',
    yardSlotStroke: '#C69D52',
    centerBackdrop: '#FDF5DF',
    centerSeamStroke: '#B45309',
    crownStyle: 'egypt',
    crownColors: {
      fill: '#FBBF24',
      highlight: '#FEF3C7',
      stroke: '#78350F',
      jewelA: '#1D4ED8',
      jewelB: '#DC2626',
    },
    padlockColors: {
      body: '#F59E0B',
      shackle: '#FDE68A',
      stroke: '#5C2B04',
      keyhole: '#291202',
    },
    accentHex: '#FBBF24',
    previewSwatches: ['#2D235A', '#FBBF24', '#FDF4DC'],
  },
};

export const THEME_LIST: readonly BoardThemeConfig[] = [
  BOARD_THEMES['classic-royal'],
  BOARD_THEMES['night-disco'],
  BOARD_THEMES['nature-jungle'],
  BOARD_THEMES['egypt-gold'],
];

export function getThemeConfig(theme?: string | null): BoardThemeConfig {
  if (theme && Object.hasOwn(BOARD_THEMES, theme)) {
    return BOARD_THEMES[theme as BoardTheme];
  }
  return BOARD_THEMES['classic-royal'];
}

export interface DiceSkinConfig {
  id: DiceSkin;
  name: string;
  faceGradient: string;
  faceBorder: string;
  pipColor: string;
  sixPipColor: string;
  pipShadow: string;
  innerSheen: string;
}

export const DICE_SKINS: Record<DiceSkin, DiceSkinConfig> = {
  classic: {
    id: 'classic',
    name: 'Ivory Royal',
    faceGradient: 'linear-gradient(145deg, #FFFFFF 0%, #F3EFE2 62%, #DDD5BE 100%)',
    faceBorder: '#D4C7A3',
    pipColor: '#1E293B',
    sixPipColor: '#DC2626',
    pipShadow: 'inset 0 1px 2px rgba(0, 0, 0, 0.45)',
    innerSheen: 'rgba(255, 255, 255, 0.9)',
  },
  gold: {
    id: 'gold',
    name: 'Crown Gold',
    faceGradient: 'linear-gradient(145deg, #FFF7B2 0%, #FFD54F 52%, #D48B06 100%)',
    faceBorder: '#B46900',
    pipColor: '#451A03',
    sixPipColor: '#991B1B',
    pipShadow: 'inset 0 1px 2px rgba(69, 26, 3, 0.5)',
    innerSheen: 'rgba(255, 251, 214, 0.85)',
  },
  emerald: {
    id: 'emerald',
    name: 'Royal Emerald',
    faceGradient: 'linear-gradient(145deg, #6EE7B7 0%, #10B981 55%, #065F46 100%)',
    faceBorder: '#047857',
    pipColor: '#FFFBEB',
    sixPipColor: '#FDE047',
    pipShadow: 'inset 0 1px 2px rgba(2, 44, 34, 0.55)',
    innerSheen: 'rgba(209, 250, 229, 0.55)',
  },
  neon: {
    id: 'neon',
    name: 'Cyber Neon',
    faceGradient: 'linear-gradient(145deg, #272257 0%, #151136 60%, #09061C 100%)',
    faceBorder: '#00F5D4',
    pipColor: '#00F5D4',
    sixPipColor: '#FF2A85',
    pipShadow: '0 0 6px rgba(0, 245, 212, 0.85)',
    innerSheen: 'rgba(125, 249, 255, 0.28)',
  },
};

export function getDiceSkinConfig(skin?: DiceSkin | null): DiceSkinConfig {
  return DICE_SKINS[skin ?? 'classic'] ?? DICE_SKINS.classic;
}
