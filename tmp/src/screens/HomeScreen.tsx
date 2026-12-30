import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Chess } from 'chess.js';
import '@fontsource/bodoni-moda/700.css';
import arenaFontCyrillic from '@fontsource/cormorant-garamond/files/cormorant-garamond-cyrillic-700-italic.woff2?inline';
import arenaFontLatinExt from '@fontsource/cormorant-garamond/files/cormorant-garamond-latin-ext-700-italic.woff2?inline';
import arenaFontLatin from '@fontsource/cormorant-garamond/files/cormorant-garamond-latin-700-italic.woff2?inline';
import ChessBoard from '../components/ChessBoard';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import MyTournamentCard from '../components/teamTournaments/MyTournamentCard';
import './HomeMotto.css';

export default function HomeScreen() {
  const { t } = useLanguage();
  useAuth();
  const homeUnifiedCard = import.meta.env.VITE_HOME_UNIFIED_CARD === 'true';
  const homeChessComPieces = import.meta.env.VITE_HOME_CHESSCOM_PIECES === 'true';

  const mobileBrandRef = useRef<HTMLHeadingElement>(null);
  const mobileEngravingRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const brand = mobileBrandRef.current;
    const engraving = mobileEngravingRef.current;
    const name = brand?.querySelector('.mobile-home-brand-name')?.firstChild;
    const king = brand?.querySelector('.mobile-home-king');
    if (!brand || !engraving || !name || name.nodeType !== Node.TEXT_NODE || !king) return;

    const initial = document.createRange();
    initial.setStart(name, 0);
    initial.setEnd(name, 1);

    const alignTips = () => {
      const strip = engraving.getBoundingClientRect();
      if (!strip.width || !brand.getClientRects().length) return;
      const letter = initial.getBoundingClientRect();
      const kingBox = king.getBoundingClientRect();
      const center = strip.left + strip.width / 2;
      const innerGap = 28.14215; // Same center-to-line distance as the SVG sweep.
      const left = center - innerGap - letter.left;
      const right = kingBox.right - (center + innerGap);
      engraving.style.setProperty('--engraving-left-rest', `${Math.max(0, left)}px`);
      engraving.style.setProperty('--engraving-right-rest', `${Math.max(0, right)}px`);
    };

    alignTips();
    const observer = new ResizeObserver(alignTips);
    observer.observe(brand);
    observer.observe(engraving);
    return () => observer.disconnect();
  }, []);

  // Independent desktop Home move history; mobile board state stays untouched.
  const [desktopReview, setDesktopReview] = useState<HomeBoardReview>({ moves: [], index: 0 });
  const desktopGame = useMemo(() => {
    const position = new Chess();
    for (const move of desktopReview.moves.slice(0, desktopReview.index)) position.move(move);
    return position;
  }, [desktopReview]);

  const handleDesktopMove = (from: string, to: string, promotion = 'q') => {
    const next = new Chess();
    const moves = desktopReview.moves.slice(0, desktopReview.index);
    for (const move of moves) next.move(move);
    try {
      const played = next.move({ from, to, promotion });
      if (!played) return false;
      setDesktopReview({ moves: [...moves, played.san], index: moves.length + 1 });
      return true;
    } catch {
      return false;
    }
  };

  const goToDesktopMove = (index: number) =>
    setDesktopReview(current => ({
      ...current,
      index: Math.max(0, Math.min(current.moves.length, index)),
    }));

  // User preferences applied automatically via ThemeContext

  return (
    <div className="flex flex-col min-h-full xl:h-full w-full xl:overflow-hidden items-center justify-start xl:justify-center bg-transparent transition-all relative home-screen-root">
      {homeUnifiedCard && (
        <style>{`
          /* Self-contained italic slogan faces: no external request or late font swap. */
          @font-face {
            font-family: 'Cormorant Garamond';
            font-style: italic;
            font-weight: 700;
            font-display: block;
            src: url('${arenaFontCyrillic}') format('woff2');
            unicode-range: U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116;
          }
          @font-face {
            font-family: 'Cormorant Garamond';
            font-style: italic;
            font-weight: 700;
            font-display: block;
            src: url('${arenaFontLatinExt}') format('woff2');
            unicode-range: U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF;
          }
          @font-face {
            font-family: 'Cormorant Garamond';
            font-style: italic;
            font-weight: 700;
            font-display: block;
            src: url('${arenaFontLatin}') format('woff2');
            unicode-range: U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;
          }

          @media (min-width: 1280px) {
            .home-screen-root .home-unified-card .home-unified-slogan {
              display: flex;
              align-items: center;
              justify-content: center;
              gap: 9px;
              font-family: 'Cormorant Garamond', Georgia, serif;
              font-size: clamp(28px, 2.53vw, 36px);
              font-weight: 700;
              font-style: italic;
              line-height: 1.15;
              letter-spacing: 0.02em;
              overflow: visible;
              text-overflow: clip;
              text-shadow: none;
              margin-bottom: 6px;
            }
            .home-screen-root .home-unified-card .home-unified-slogan-part {
              display: inline-flex;
              align-items: center;
              gap: 9px;
              flex: none;
            }
            .home-screen-root .home-unified-card .home-unified-slogan-word {
              background: linear-gradient(180deg, #f4f6f8 0%, #cfd5db 50%, #9aa3ac 100%);
              background-clip: text;
              -webkit-background-clip: text;
              -webkit-text-fill-color: transparent;
              color: transparent;
              text-shadow: none;
              filter: drop-shadow(0 0 5px rgba(220,228,235,0.18));
            }
            .home-screen-root .home-unified-card .home-unified-slogan-diamond {
              display: inline-block;
              width: 6px;
              height: 6px;
              flex: 0 0 6px;
              transform: rotate(45deg);
              background: linear-gradient(135deg, #a07d4b, #7d6743 46%, #5f6266 54%, #45484c);
            }
          }
        `}</style>
      )}
      <style>{`
        /* Keep the existing mobile Home piece scaling; match Analysis on desktop. */
        @media (max-width: 767px) {
          .home-board img {
            transform: scale(1.16);
          }
        }
        /* Lighten black pieces on Home board — charcoal, not deep black */
        .home-board img[src$="bK.svg"],
        .home-board img[src$="bQ.svg"],
        .home-board img[src$="bR.svg"],
        .home-board img[src$="bB.svg"],
        .home-board img[src$="bN.svg"],
        .home-board img[src$="bP.svg"] {
          filter: brightness(3.0) drop-shadow(0 2px 4px rgba(0,0,0,0.4));
        }
        .home-board img[src^="/pieces/mobile/neo/"],
        .home-board img[src^="/pieces/mobile/tournament/"] {
          filter: none;
        }
        @media (max-width: 1024px) {
          .board-container {
            max-width: 95vw !important;
            padding: 0 !important;
          }
          .board-perspective {
            transform: none !important;
            rotate: 0 !important;
          }
          /* Force Wood/Brown board theme colors on mobile */
          .bg-\\[\\#ebecd0\\] { background-color: #f0d9b5 !important; }
          .bg-\\[\\#779556\\] { background-color: #b58863 !important; }
          .bg-\\[\\#ececd1\\] { background-color: #f0d9b5 !important; }
          .bg-\\[\\#739552\\] { background-color: #b58863 !important; }
          .text-\\[0\\.55rem\\] {
            font-size: 0.5rem !important;
            opacity: 0.6 !important;
            font-weight: 800 !important;
          }
        }
        /* Home-only black CBURNETT artwork retains a discreet shadow without
           brightening or recoloring its dark SVG details on desktop. */
        @media (min-width: 1280px) {
          .home-screen-root .home-board img[data-home-black-ink] {
            filter: drop-shadow(0 2px 3px rgba(0,0,0,.3)) !important;
          }
        }
        /* Approved desktop Home board only: fuller white and black pawns, unchanged squares. */
        @media (min-width: 1280px) {
          .home-screen-root .home-board img[alt="wP"],
          .home-screen-root .home-board img[alt="bP"] {
            transform: scale(1.055);
            transform-origin: center;
            filter: contrast(1.06) !important;
          }
        }
        /* Desktop-only Arena redesign: Dark Luxury graphite + Premium Gold. */
        @media (min-width: 1280px) {
          .home-screen-root .desktop-home-slogan {
            width: min(100%, 420px);
            min-height: 98px;
            padding: 24px 22px;
            border-radius: 9999px;
            border: 1px solid rgba(217, 182, 110, 0.38);
            background:
              radial-gradient(ellipse at 50% 0%, rgba(217, 182, 110, 0.1), transparent 65%),
              radial-gradient(ellipse at 85% 100%, rgba(139, 92, 246, 0.06), transparent 65%),
              linear-gradient(145deg, #111419 0%, #16181f 54%, #1B1B22 100%);
            box-shadow:
              0 18px 36px -18px rgba(0, 0, 0, 0.85),
              0 0 16px rgba(184, 138, 67, 0.08),
              inset 0 1px 0 rgba(244, 220, 156, 0.14),
              inset 0 -1px 0 rgba(0, 0, 0, 0.45);
          }
          .home-screen-root .desktop-home-slogan > svg {
            display: none;
          }
          .home-screen-root .desktop-home-slogan-text {
            display: block;
            width: 100%;
            text-align: center;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            /* Larger single-line Roman serif, inspired by the owner's golden reference. */
            font-family: Georgia, 'Times New Roman', serif;
            font-size: clamp(1.36rem, 1.7vw, 1.57rem);
            font-style: normal;
            font-weight: 500;
            letter-spacing: -0.014em;
            line-height: 1.2;
            color: #E7C47F;
            text-shadow: 0 1px 1px rgba(0, 0, 0, 0.95), 0 0 8px rgba(173, 118, 46, 0.14);
          }
          .home-screen-root .desktop-home-arena {
            width: calc(100% + 12px);
            margin-inline: -6px;
            min-height: 242px;
            padding: 36px 28px;
            gap: 26px;
            border: 1px solid rgba(200, 157, 89, 0.58);
            box-shadow:
              0 24px 48px -22px rgba(0, 0, 0, 0.88),
              0 0 14px rgba(168, 113, 49, 0.11),
              inset 0 1px 0 rgba(222, 186, 117, 0.14),
              inset 0 -18px 38px rgba(0, 0, 0, 0.42);
            transition: border-color 280ms ease, box-shadow 280ms ease;
          }
          .home-screen-root .desktop-home-arena.home-unified-card {
            background:
              radial-gradient(120% 70% at 30% 0%, rgba(205,215,230,0.07) 0%, rgba(205,215,230,0) 55%),
              linear-gradient(150deg, #28292b 0%, #332c25 30%, #192923 68%, #0b1a15 100%);
          }
          .home-screen-root .desktop-home-arena::before {
            border-color: rgba(209, 168, 96, 0.34);
            box-shadow: inset 0 0 14px rgba(193, 144, 65, 0.035), 0 0 10px rgba(160, 108, 46, 0.07);
          }
          .home-screen-root .desktop-home-arena::after {
            border-color: rgba(194, 147, 72, 0.2);
            box-shadow: inset 0 0 18px rgba(168, 109, 42, 0.04);
          }
          .home-screen-root .desktop-home-arena h1 {
            /* Center the wordmark within the rounded Arena card and optically lift it. */
            width: 100%;
            margin: 0;
            text-align: center;
            white-space: nowrap;
            position: relative;
            top: -3px;
            font-size: clamp(2.65rem, 3.4vw, 3.25rem);
            line-height: 1.08;
            /* Reference-inspired classical upright Roman serif lettering. */
            font-family: Georgia, 'Times New Roman', serif;
            font-style: normal;
            font-weight: 700;
            letter-spacing: 0.015em;
            -webkit-text-stroke: 0.35px rgba(116, 68, 21, 0.46);
            filter: drop-shadow(0 2px 1px rgba(0, 0, 0, 0.85)) drop-shadow(0 -1px 0 rgba(255, 222, 146, 0.13));
            background-image: linear-gradient(
              180deg,
              #E9E0C9 0%,
              #D9C9A5 26%,
              #D9D6CF 39%,
              #C9BCA6 46%,
              #B69C72 57%,
              #DDC9A0 77%,
              #947D5D 100%
            );
            background-size: 220% 100%;
            background-position: 0% 50%;
            -webkit-background-clip: text;
            background-clip: text;
            -webkit-text-fill-color: transparent;
            color: transparent;
            text-shadow: none;
          }
          .home-screen-root .desktop-home-arena h1 .text-chess-active {
            font-family: inherit;
            font-style: inherit;
            font-weight: inherit;
            letter-spacing: inherit;
            color: inherit;
            -webkit-text-fill-color: transparent;
          }
          .home-screen-root .desktop-home-play {
            width: 63%;
            min-height: 55px;
            padding: 10px 8px;
            border: 1px solid #C9A45F;
            background: linear-gradient(115deg, #B88A45 0%, #E4C782 42%, #DABC78 58%, #C9A45F 100%);
            color: #15171C;
            box-shadow:
              0 9px 20px -12px rgba(0, 0, 0, 0.75),
              inset 0 1px 0 rgba(255, 244, 211, 0.5),
              inset 0 -1px 0 rgba(103, 73, 30, 0.22);
            transition: transform 200ms ease, border-color 200ms ease, box-shadow 200ms ease;
          }
          .home-screen-root .desktop-home-play > div {
            display: none;
          }
          .home-screen-root .desktop-home-play::before,
          .home-screen-root .desktop-home-play::after {
            content: none;
            animation: none;
            opacity: 0;
          }
          .home-screen-root .desktop-home-play::after {
            /* Full-surface color crossfade; no moving streak, scale or positional animation. */
            content: '';
            position: absolute;
            inset: 0;
            pointer-events: none;
            z-index: 1;
            background: linear-gradient(145deg, #1B1713 0%, #332618 32%, #67461F 61%, #211911 100%);
            opacity: 0;
          }
          .home-screen-root .desktop-home-play .text-shadow-cycle {
            color: #15171C;
            font-size: clamp(0.75rem, 0.9vw, 0.875rem);
            letter-spacing: 0.025em;
            white-space: nowrap;
            text-shadow: none;
          }
          .home-screen-root .desktop-home-play:hover {
            transform: translateY(-2px);
            border-color: #E4C782;
            box-shadow:
              0 12px 24px -12px rgba(0, 0, 0, 0.8),
              inset 0 1px 0 rgba(255, 244, 211, 0.65),
              inset 0 -1px 0 rgba(103, 73, 30, 0.22);
          }
          .home-screen-root .desktop-home-play:active {
            transform: translateY(0) scale(0.99);
            border-color: #B88A45;
            box-shadow: 0 4px 10px -8px rgba(0, 0, 0, 0.75), inset 0 2px 4px rgba(103, 73, 30, 0.2);
          }
          .home-screen-root .desktop-home-play:focus-visible {
            outline: 2px solid #E4C782;
            outline-offset: 4px;
          }
        }
        @media (min-width: 1280px) and (prefers-reduced-motion: no-preference) {
          .home-screen-root .desktop-home-arena h1 {
            animation: desktopArenaGoldShimmer 8.5s ease-in-out infinite alternate;
          }
          @keyframes desktopArenaGoldShimmer {
            0% {
              background-position: 0% 50%;
            }
            100% {
              background-position: 100% 50%;
            }
          }
          .home-screen-root .desktop-home-play::after {
            animation: desktopArenaMetalColorBlend 9s ease-in-out infinite;
          }
          .home-screen-root .desktop-home-play .text-shadow-cycle {
            animation: desktopArenaMetalLabelBlend 9s ease-in-out infinite;
          }
          @keyframes desktopArenaMetalColorBlend {
            0%, 100% { opacity: 0; }
            45%, 55% { opacity: 0.97; }
          }
          @keyframes desktopArenaMetalLabelBlend {
            0%, 100% {
              color: #15171C;
              text-shadow: none;
            }
            45%, 55% {
              color: #F8DEAB;
              text-shadow: 0 1px 2px rgba(0, 0, 0, 0.55);
            }
          }
        }
        @media (min-width: 1280px) and (prefers-reduced-motion: reduce) {
          .home-screen-root .desktop-home-arena,
          .home-screen-root .desktop-home-play,
          .home-screen-root .desktop-home-play .text-shadow-cycle,
          .home-screen-root .desktop-home-play::after {
            transition: none;
          }
          .home-screen-root .desktop-home-play::after,
          .home-screen-root .desktop-home-play .text-shadow-cycle {
            animation: none;
          }
          .home-screen-root .desktop-home-play::after {
            opacity: 0;
          }
          .home-screen-root .desktop-home-play:hover,
          .home-screen-root .desktop-home-play:active {
            transform: none;
          }
          .home-screen-root .desktop-home-arena h1 {
            animation: none;
            background-position: 35% 50%;
          }
        }
        @media (max-width: 767px) {
          .home-screen-root .board-container {
            max-width: calc(100vw - 4px) !important;
          }
          /* On mobile Home, render black pieces with their original SVG colors,
             exactly as on Analysis. Preserve the existing desktop filter. */
          .home-screen-root .home-board img[src$="bK.svg"],
          .home-screen-root .home-board img[src$="bQ.svg"],
          .home-screen-root .home-board img[src$="bR.svg"],
          .home-screen-root .home-board img[src$="bB.svg"],
          .home-screen-root .home-board img[src$="bN.svg"],
          .home-screen-root .home-board img[src$="bP.svg"] {
            filter: none;
          }
        }
        /* Desktop Home only: restrained Chess.com-like white and graphite pieces. */
        @media (min-width: 1280px) {
          .home-screen-root .home-board img[data-home-chesscom-piece="w"] {
            filter: contrast(.8) brightness(1.08) !important;
          }
          .home-screen-root .home-board img[data-home-chesscom-piece="b"][alt="bP"] {
            filter: grayscale(1) contrast(.42) brightness(.61) brightness(1.10) !important;
          }
          /* Match non-pawn black figures to the existing satin graphite pawns.
             Preserve the original piece paths and highlights; never affect CBURNETT. */
          .home-screen-root .home-board img[data-home-graphite-set="classic"] {
            filter: grayscale(1) contrast(.83) brightness(.90) drop-shadow(0 -1px 1px rgba(250,250,245,.12)) drop-shadow(0 2px 3px rgba(0,0,0,.34)) !important;
          }
          .home-screen-root .home-board img[data-home-graphite-set="neo"],
          .home-screen-root .home-board img[data-home-graphite-set="tournament"] {
            filter: grayscale(1) contrast(1.02) brightness(.90) drop-shadow(0 -1px 1px rgba(250,250,245,.12)) drop-shadow(0 2px 3px rgba(0,0,0,.34)) !important;
          }
        }
      `}</style>

      {/* 2-Column Layout */}
      <div data-mobile-home-stack className="w-full max-w-[85rem] flex flex-col xl:flex-row items-center justify-center gap-5 xl:gap-6 z-10 h-full px-2 sm:px-8 md:px-12 xl:px-7 py-2 xl:py-0 overflow-y-auto xl:overflow-visible max-md:px-1 max-md:gap-8 max-md:justify-start">

        {/* LEFT: Chessboard */}
        <div className="flex flex-col items-center xl:items-end w-full xl:w-[60%] max-w-[320px] md:max-w-[600px] xl:max-w-[min(630px,calc(100dvh-120px))] shrink-0 relative perspective-1000 board-container home-board-column xl:-mt-10">
          <div className="relative w-full aspect-square rounded-[1rem] md:rounded-[2rem] xl:p-3 overflow-hidden shadow-[0_18px_42px_-18px_rgba(0,0,0,0.9)] ring-2 ring-white/10 xl:ring-0 group transform-gpu transition-transform duration-1000 board-perspective home-board home-board-frame max-md:hidden">
            <div className="absolute inset-0 bg-gradient-to-tr from-white/[0.06] to-transparent pointer-events-none z-10" />
            <ChessBoard game={desktopGame} onMove={handleDesktopMove} overrideBoardTheme="Classic Wood" homeBlackInk homeChessComPalette={homeChessComPieces} className="!border-none !p-1 md:!p-3 xl:!p-0" />
          </div>
          <MobileHomeBoard />
          {/* Desktop move controls sit below the board without affecting its vertical position. */}
          <div className="hidden xl:block absolute inset-x-0 top-full mt-3 z-20 home-desktop-controls">
            <HomeMoveControls review={desktopReview} goTo={goToDesktopMove} className="grid" />
          </div>
        </div>

        {/* RIGHT: Premium Dashboard Container */}
        <div className="flex-1 w-full flex flex-col justify-center items-center xl:items-stretch max-w-2xl xl:max-w-[420px] z-20 gap-2 md:gap-4 mb-4 xl:mb-0 -mt-6 md:-mt-0 xl:-mt-10 xl:ml-8 max-md:order-first max-md:flex-none max-md:mt-0 max-md:mb-0 max-md:px-1 home-dashboard-column">
          
          {/* Premium Flags / Desktop Slogan Block */}
          <div className={`desktop-home-slogan flex items-center justify-center gap-2 md:gap-7 py-2 md:py-5 px-5 md:px-12 rounded-[1.5rem] md:rounded-[2.2rem] bg-[linear-gradient(135deg,rgba(6,182,212,0.10),rgba(7,15,17,0.98)_42%,rgba(7,15,17,0.98))] border-[2px] border-cyan-500/[0.34] transition-colors shadow-[0_0_12px_rgba(6,182,212,0.08)] self-center w-auto shrink-0 z-30 mb-0 md:mb-2 scale-[0.8] md:scale-100 max-md:hidden${homeUnifiedCard ? " xl:hidden" : ""}`}>
             <GermanyFlag />
             <AzerbaijanFlag />
             <TurkeyFlag />
             <span className="desktop-home-slogan-text hidden">{t('home.slogan')}</span>
          </div>

          <div ref={mobileEngravingRef} className="mobile-home-engraving hidden" aria-hidden="true">
            <svg className="mobile-home-engraving-art" width="100%" height="30" focusable="false">
              <defs>
                <linearGradient id="home-engraving-line-metal">
                  <stop className="mobile-home-engraving-tip" stopColor="#9A805D" stopOpacity=".14" />
                  <stop offset=".19" stopColor="#333231" stopOpacity=".48" />
                  <stop offset=".3" stopColor="#655846" />
                  <stop offset=".45" stopColor="#9A805D" />
                  <stop offset=".58" stopColor="#363532" />
                  <stop offset=".74" stopColor="#292827" />
                  <stop offset=".88" stopColor="#8B7456" />
                  <stop offset="1" stopColor="#B29A73" />
                </linearGradient>
                <linearGradient id="home-engraving-line-metal-mirror" href="#home-engraving-line-metal" x1="100%" x2="0%" />
                <linearGradient id="home-engraving-fill" x1="0%" y1="63%" x2="100%" y2="37%">
                  <stop stopColor="#090c13" /><stop offset=".27" stopColor="#19202b" /><stop offset=".51" stopColor="#332719" /><stop offset=".74" stopColor="#171827" /><stop offset="1" stopColor="#0a0d15" />
                </linearGradient>
                <linearGradient id="home-engraving-metal" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop stopColor="#B8B8B8" /><stop offset=".26" stopColor="#959595" /><stop offset=".63" stopColor="#747474" /><stop offset="1" stopColor="#575757" />
                </linearGradient>
                <radialGradient id="home-engraving-glint">
                  <stop stopColor="#F6E2CF" /><stop offset="1" stopColor="#E2BFA0" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="home-engraving-highlight">
                  <stop offset=".43" stopColor="#F6E2CF" stopOpacity="0" /><stop offset=".5" stopColor="#F6E2CF" stopOpacity=".55" /><stop offset=".57" stopColor="#F6E2CF" stopOpacity="0" />
                </linearGradient>
                <mask id="home-engraving-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="30" style={{ maskType: 'alpha' }}>
                  <use href="#home-engraving-shapes" />
                </mask>
              </defs>
              <g id="home-engraving-shapes">
                <rect className="mobile-home-engraving-line mobile-home-engraving-left" y="14.5" height="1" fill="url(#home-engraving-line-metal)" />
                <svg x="50%" y="15" width="1" height="1" overflow="visible">
                  <g className="mobile-home-engraving-diamond" transform="rotate(45)">
                    <path fill="url(#home-engraving-metal)" fillRule="evenodd" d="M-10 -10H10V10H-10Z M-8.5 -8.5H8.5V8.5H-8.5Z" />
                    <path fill="url(#home-engraving-fill)" d="M-8.5 -8.5H0V0H-8.5Z M0 0H8.5V8.5H0Z" />
                  </g>
                </svg>
                <rect className="mobile-home-engraving-line mobile-home-engraving-right" y="14.5" height="1" fill="url(#home-engraving-line-metal-mirror)" />
              </g>
              <g mask="url(#home-engraving-mask)">
                <rect className="mobile-home-engraving-sheen" width="100%" height="30" fill="url(#home-engraving-highlight)" />
              </g>
              <svg x="50%" y="15" width="1" height="1" overflow="visible">
                <circle className="mobile-home-engraving-glint" cx="0" cy="0" r="2.5" fill="url(#home-engraving-glint)" />
              </svg>
            </svg>
          </div>

          {/* Premium Dashboard Card */}
          <div className={`mobile-home-arena desktop-home-arena w-full flex flex-col justify-center gap-2 max-md:gap-0 md:gap-4 p-3 max-md:py-5 max-md:px-4 md:p-6 rounded-[2rem] max-md:rounded-[1.75rem] md:rounded-[2.5rem] border-[2px] border-cyan-500/[0.18] border-b-[4px] border-b-cyan-500/[0.11] transition-colors relative shadow-[0_16px_34px_-18px_rgba(0,0,0,0.75)]${homeUnifiedCard ? " home-unified-card" : ""}`}>


          {homeUnifiedCard && (
            <span className="desktop-home-slogan-text home-unified-slogan hidden">
              {t('home.slogan').split(/\s*[•·]\s*/u).map((part, index, parts) => {
                const offset = parts.slice(0, index).reduce((count, word) => count + Array.from(word).length + 1, 0);
                return (
                  <span key={part + index} className="home-unified-slogan-part">
                    {index > 0 && <span className="home-unified-slogan-diamond" aria-hidden="true" style={{ '--motto-letter': offset - 1 } as React.CSSProperties} />}
                    <span className="home-motto-word-slot">
                      <span className="home-unified-slogan-word">{part}</span>
                      <span className="home-motto-letters" aria-hidden="true">
                        {Array.from(part).map((letter, letterIndex) => <span className="home-motto-letter" key={letterIndex} style={{ '--motto-letter': offset + letterIndex } as React.CSSProperties}>{letter}</span>)}
                      </span>
                    </span>
                  </span>
                );
              })}
            </span>
          )}

          {/* 1. Hero Brand Header */}
          <div className="flex flex-col">
            <h1 className="hidden md:block text-[2.2rem] md:text-[2.5rem] xl:text-[2.9rem] font-black text-glow-cycle leading-[0.95] tracking-[-0.03em] italic">
              Chess<span className="text-chess-active"> Arena</span>
            </h1>
            <h1 ref={mobileBrandRef} className="chess-arena-reference-title md:hidden" aria-label="Chessaz.de">
              <span className="mobile-home-wordmark whitespace-nowrap">
                <span className="mobile-home-brand-name">Chessaz</span><span className="mobile-home-brand-domain"><span className="mobile-home-brand-dot">.</span>de</span>
              </span>
              <span className="mobile-home-king relative shrink-0" aria-hidden="true">
                <img src="/brand/sidebar-king.svg" alt="" width="38" height="76" className="absolute inset-0 h-full w-full object-fill" />
                <span className="sidebar-king-sheen pointer-events-none absolute inset-0" />
              </span>
            </h1>
          </div>

          {import.meta.env.VITE_CLUBS_NRW_ENABLED === 'true' && (
            <Link to="/region/nrw" className="mx-auto mt-2 flex min-h-11 items-center text-sm font-semibold text-[#D2C3AF] underline underline-offset-4 md:hidden">
              NRW – Schach
            </Link>
          )}

          {/* M3 HOME CARD START */}
          {import.meta.env.VITE_TEAM_TOURNAMENTS_ENABLED === 'true' &&
            import.meta.env.VITE_TEAM_TOURNAMENTS_M3_ENABLED === 'true' && <MyTournamentCard />}
          {/* M3 HOME CARD END */}

          {/* Text-only play action, shared with the mobile Arena. */}
          <Link
            to="/play"
            className="hidden md:flex mobile-home-play desktop-home-play group relative items-center justify-center gap-0 px-4 py-2.5 md:py-3 min-h-[52px] md:min-h-[56px] btn-glow-cycle border border-white/20 text-black rounded-[0.875rem] md:rounded-2xl hover:-translate-y-[2px] active:translate-y-0 active:scale-[0.99] transition-all duration-200 transform-gpu overflow-hidden w-[94%] self-center"
          >
            <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/[0.12] to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-700 ease-in-out pointer-events-none" />
            <span className="relative z-10 w-full text-center font-extrabold text-[clamp(1rem,4.6vw,1.125rem)] tracking-[0.05em] uppercase not-italic leading-tight text-shadow-cycle">{t('home.playChessNow')}</span>
          </Link>
        </div>
      </div>
    </div>
    </div>
  );
}

type HomeBoardReview = { moves: string[]; index: number };

function HomeMoveControls({
  review,
  goTo,
  className,
  compactMobile = false,
}: {
  review: HomeBoardReview;
  goTo: (index: number) => void;
  className: string;
  compactMobile?: boolean;
}) {
  const { t } = useLanguage();
  const premiumButtonClass =
    'group flex min-h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-xl border border-[#CDA35A]/60 ' +
    'bg-[linear-gradient(135deg,#42321E_0%,#201B15_48%,#352818_100%)] px-3 py-2 ' +
    'text-[0.8125rem] font-extrabold tracking-[0.055em] text-[#F4D69A] ' +
    'shadow-[inset_0_1px_0_rgba(255,227,161,0.23),0_6px_18px_rgba(0,0,0,0.37)] ' +
    'transition-[border-color,box-shadow,color,filter] duration-150 ' +
    'hover:border-[#F8D791] hover:text-[#FFF2D5] hover:shadow-[inset_0_1px_0_rgba(255,227,161,0.3),0_0_18px_rgba(205,163,90,0.24)] ' +
    'active:brightness-110 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:shadow-none ' +
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F8D791]';

  return (
    <nav aria-label={t('home.board.moveNavigation')} className={`w-full px-1 ${compactMobile ? 'grid-cols-[minmax(0,0.8fr)_minmax(0,2fr)_minmax(0,0.8fr)] gap-2' : 'grid-cols-2 gap-2.5'} ${className}`}>
      <button
        type="button"
        className={compactMobile ? `${premiumButtonClass} !min-h-[50px] !px-1 !gap-0` : `${premiumButtonClass} disabled:!opacity-70`}
        aria-label={t('home.board.previousMove')}
        title={t('home.board.previousMove')}
        onClick={() => goTo(review.index - 1)}
        disabled={review.index === 0}
      >
        <ChevronLeft size={compactMobile ? 24 : 21} strokeWidth={2.5} aria-hidden="true" />
        <span className={compactMobile ? 'sr-only' : undefined}>{t('home.board.previousMove')}</span>
      </button>
      {compactMobile && (
        <Link
          to="/play"
          className="mobile-home-play group relative flex min-h-[50px] min-w-0 items-center justify-center overflow-hidden rounded-xl border border-white/20 btn-glow-cycle px-2 py-2 text-black shadow-[0_8px_18px_-10px_rgba(0,0,0,0.45)] transition-[transform,box-shadow] duration-200 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200/80"
        >
          <span className="relative z-10 w-full text-center font-extrabold text-[clamp(0.85rem,3.75vw,1.01rem)] leading-tight tracking-[0.005em] uppercase text-shadow-cycle">
            {t('home.playNow')}
          </span>
        </Link>
      )}
      <button
        type="button"
        className={compactMobile ? `${premiumButtonClass} !min-h-[50px] !px-1 !gap-0` : `${premiumButtonClass} disabled:!opacity-70`}
        aria-label={t('home.board.nextMove')}
        title={t('home.board.nextMove')}
        onClick={() => goTo(review.index + 1)}
        disabled={review.index === review.moves.length}
      >
        <span className={compactMobile ? 'sr-only' : undefined}>{t('home.board.nextMove')}</span>
        <ChevronRight size={compactMobile ? 24 : 21} strokeWidth={2.5} aria-hidden="true" />
      </button>
    </nav>
  );
}

function MobileHomeBoard() {
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width: 767px)').matches);
  const [review, setReview] = useState<HomeBoardReview>({ moves: [], index: 0 });

  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');
    const update = () => setIsMobile(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  const game = useMemo(() => {
    const position = new Chess();
    for (const move of review.moves.slice(0, review.index)) position.move(move);
    return position;
  }, [review]);

  const onMove = (from: string, to: string, promotion = 'q') => {
    const next = new Chess();
    const moves = review.moves.slice(0, review.index);
    for (const move of moves) next.move(move);
    try {
      const move = next.move({ from, to, promotion });
      if (!move) return false;
      setReview({ moves: [...moves, move.san], index: moves.length + 1 });
      return true;
    } catch { return false; }
  };

  const goTo = (index: number) =>
    setReview(current => ({ ...current, index: Math.max(0, Math.min(current.moves.length, index)) }));

  if (!isMobile) return null;

  return (
    <div className="md:hidden w-full min-w-0 space-y-2">
      <div className="home-board mobile-home-board-frame w-full aspect-square overflow-hidden rounded-lg shadow-[0_18px_42px_-18px_rgba(0,0,0,0.9)]">
        <ChessBoard game={game} onMove={onMove} overrideBoardTheme="Classic Wood" className="!border-none !p-0" />
      </div>
      <HomeMoveControls review={review} goTo={goTo} className="grid" compactMobile />
    </div>
  );
}

function GermanyFlag() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="62" height="44" viewBox="0 0 5 3" className="rounded-md shrink-0 ring-1 ring-white/10 shadow-lg premium-flag-glow premium-flag-1 transition-all duration-500">
      <rect width="5" height="3" y="0" x="0" fill="#000"/>
      <rect width="5" height="2" y="1" x="0" fill="#D00"/>
      <rect width="5" height="1" y="2" x="0" fill="#FFCE00"/>
    </svg>
  );
}

function TurkeyFlag() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="62" height="44" viewBox="0 0 1200 800" className="rounded-md shrink-0 ring-1 ring-white/10 shadow-lg premium-flag-glow premium-flag-2 transition-all duration-500">
      <rect width="1200" height="800" fill="#E30A17"/>
      <circle cx="425" cy="400" r="200" fill="#fff"/>
      <circle cx="475" cy="400" r="160" fill="#E30A17"/>
      <polygon points="709.84,203.21 644.39,404.54 815.82,279.99 603.86,279.99 775.29,404.54" fill="#fff"/>
    </svg>
  );
}

function AzerbaijanFlag() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="62" height="44" viewBox="0 0 1200 600" className="rounded-md shrink-0 ring-1 ring-white/10 shadow-lg premium-flag-glow premium-flag-3 transition-all duration-500">
      <rect width="1200" height="200" fill="#00b5e2"/>
      <rect width="1200" height="200" y="200" fill="#ef3340"/>
      <rect width="1200" height="200" y="400" fill="#509e2f"/>
      <circle cx="560" cy="300" r="75" fill="#fff"/>
      <circle cx="585" cy="300" r="60" fill="#ef3340"/>
      <path fill="#fff" d="M660,260 L665,285 L690,280 L675,300 L690,320 L665,315 L660,340 L650,315 L625,320 L640,300 L625,280 L650,285 Z" />
    </svg>
  );
}



