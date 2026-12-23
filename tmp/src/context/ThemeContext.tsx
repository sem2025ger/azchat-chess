import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';

import { BOARD_THEMES, PIECE_STYLES } from '../lib/chessThemes';
import type { BoardTheme, PieceTheme } from '../lib/chessThemes';

import { premiumInterfaceThemes, type PremiumInterfaceTheme } from '../lib/interfaceThemes';

// Defines the options
export type BackgroundTheme = 'Void Black' | 'Deep Space' | 'Velvet Gold' | 'Champagne Light' | 'Coffee Brown' | 'Walnut Dark' | 'Emerald Night' | 'Royal Blue' | 'Royal Violet' | 'Obsidian Gold' | PremiumInterfaceTheme;
export type SoundTheme = 'Default' | 'Soft' | 'Soft Full' | 'Soft Deep' | 'Soft Smooth' | 'Classic' | 'Wood' | 'Wood Soft' | 'Wood Crisp' | 'Crystal' | 'Muted / Off';
const SOUND_THEMES = new Set<string>(['Default', 'Soft', 'Soft Full', 'Soft Deep', 'Soft Smooth', 'Classic', 'Wood', 'Wood Soft', 'Wood Crisp', 'Crystal', 'Muted / Off'] satisfies SoundTheme[]);

interface ThemeContextType {
  specialThemesEnabled: boolean;
  setSpecialThemesEnabled: (val: boolean) => void;
  background: BackgroundTheme;
  setBackground: (val: BackgroundTheme) => void;
  pieceTheme: PieceTheme;
  setPieceTheme: (val: PieceTheme) => void;
  boardTheme: BoardTheme;
  setBoardTheme: (val: BoardTheme) => void;
  sound: SoundTheme;
  setSound: (val: SoundTheme) => void;
  confirmMobileMoves: boolean;
  setConfirmMobileMoves: (val: boolean) => void;
}

const DEFAULT_PIECE_THEME: PieceTheme = 'neo';
const VALID_PIECE_THEMES = new Set<string>(PIECE_STYLES.filter((style) => style.id === 'neo' || style.id === 'tournament').map((style) => style.id));

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [specialThemesEnabled, setSpecialThemesEnabled] = useState(() => {
    const saved = localStorage.getItem('chess_specialThemesEnabled');
    return saved !== null ? JSON.parse(saved) : true;
  });
  
  const [background, setBackground] = useState<BackgroundTheme>(() => {
    const saved = localStorage.getItem('chess_background');
    if (saved === 'Standard') return 'Void Black';
    if (saved === 'Game Room') return 'Deep Space';
    if (saved === 'Velvet Gold Background') return 'Velvet Gold';
    const validThemes = ['Void Black', 'Deep Space', 'Velvet Gold', 'Champagne Light', 'Coffee Brown', 'Walnut Dark', 'Emerald Night', 'Royal Blue', 'Royal Violet', 'Obsidian Gold'];
    if (saved && (validThemes.includes(saved) || premiumInterfaceThemes.some(theme => theme.id === saved))) return saved as BackgroundTheme;
    return 'Soft Graphite';
  });
  
  const [pieceTheme, setPieceTheme] = useState<PieceTheme>(() => {
    const saved = localStorage.getItem('chess_pieceTheme');
    if (saved && VALID_PIECE_THEMES.has(saved)) {
      return saved as PieceTheme;
    }
    return DEFAULT_PIECE_THEME;
  });
  
  const [boardTheme, setBoardTheme] = useState<BoardTheme>(() => {
    const saved = localStorage.getItem('chess_boardTheme');
    return saved && Object.hasOwn(BOARD_THEMES, saved) ? saved as BoardTheme : 'Classic Wood';
  });
  
  const [sound, setSound] = useState<SoundTheme>(() => {
    const saved = localStorage.getItem('chess_sound');
    return saved && SOUND_THEMES.has(saved) ? saved as SoundTheme : 'Soft';
  });

  const [confirmMobileMoves, setConfirmMobileMoves] = useState(() => localStorage.getItem('chess_confirmMobileMoves') === 'true');

  useEffect(() => { localStorage.setItem('chess_confirmMobileMoves', String(confirmMobileMoves)); }, [confirmMobileMoves]);
  useEffect(() => { localStorage.setItem('chess_specialThemesEnabled', JSON.stringify(specialThemesEnabled)); }, [specialThemesEnabled]);
  useEffect(() => { localStorage.setItem('chess_background', background); }, [background]);
  useEffect(() => { localStorage.setItem('chess_pieceTheme', pieceTheme); }, [pieceTheme]);
  useEffect(() => { localStorage.setItem('chess_boardTheme', boardTheme); }, [boardTheme]);
  useEffect(() => { localStorage.setItem('chess_sound', sound); }, [sound]);

  return (
    <ThemeContext.Provider value={{
      specialThemesEnabled, setSpecialThemesEnabled,
      background, setBackground,
      pieceTheme, setPieceTheme,
      boardTheme, setBoardTheme,
      sound, setSound,
      confirmMobileMoves, setConfirmMobileMoves
    }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useThemeContext() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useThemeContext must be used within ThemeProvider");
  return context;
}
