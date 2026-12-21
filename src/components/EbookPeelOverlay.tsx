import React, { useImperativeHandle, useLayoutEffect, useRef } from 'react';
import type { EbookFontFamily, EbookTheme } from '../types/comic';

export interface EbookPeelHandle {
  renderFrame: (progress: number, pointerYRatio: number) => void;
  getResolvedTargetSubPage: () => number;
}

export interface EbookPeelSession {
  side: 'left' | 'right';
  currentHtml: string;
  currentSubPage: number;
  targetHtml: string;
  targetSubPage: number; // -1 means last sub-page of target chapter
  targetChapterIndex: number;
  isCrossChapter: boolean;
  initialProgress: number;
  initialPointerY: number;
}

interface EbookPeelOverlayProps {
  session: EbookPeelSession;
  theme: EbookTheme;
  fontFamily: EbookFontFamily;
  fontSize: number;
  lineHeight: number;
  brightness: number;
}

const THEME_PEEL_COLORS: Record<
  EbookTheme,
  { bg: string; flapBg: string; isDark: boolean; edgeStroke: string }
> = {
  paper: {
    bg: '#F7F4EC',
    flapBg: '#EAE2D1',
    isDark: false,
    edgeStroke: 'rgba(255, 252, 244, 0.85)',
  },
  light: {
    bg: '#FFFFFF',
    flapBg: '#EFEFF3',
    isDark: false,
    edgeStroke: 'rgba(255, 255, 255, 0.9)',
  },
  dark: {
    bg: '#121215',
    flapBg: '#1E1E25',
    isDark: true,
    edgeStroke: 'rgba(255, 255, 255, 0.16)',
  },
  amoled: {
    bg: '#000000',
    flapBg: '#111116',
    isDark: true,
    edgeStroke: 'rgba(255, 255, 255, 0.12)',
  },
};

const CURVE_STEPS = 8;

function sampleQuadBezier(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  t: number
): [number, number] {
  const mt = 1 - t;
  const x = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
  const y = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
  return [x, y];
}

function fmtPct(px: number, max: number): string {
  return `${((px / Math.max(1, max)) * 100).toFixed(2)}%`;
}

export const EbookPeelOverlay = React.forwardRef<EbookPeelHandle, EbookPeelOverlayProps>(
  ({ session, theme, fontFamily, fontSize, lineHeight, brightness }, ref) => {
    const rootRef = useRef<HTMLDivElement | null>(null);
    const underViewportRef = useRef<HTMLDivElement | null>(null);
    const underTrackRef = useRef<HTMLDivElement | null>(null);
    const underScrimRef = useRef<HTMLDivElement | null>(null);
    const frontLayerRef = useRef<HTMLDivElement | null>(null);
    const frontTrackRef = useRef<HTMLDivElement | null>(null);
    const frontShadowRef = useRef<HTMLDivElement | null>(null);
    const flapOuterRef = useRef<HTMLDivElement | null>(null);
    const flapSurfaceRef = useRef<HTMLDivElement | null>(null);
    const flapGhostTrackRef = useRef<HTMLDivElement | null>(null);
    const flapHighlightRef = useRef<HTMLDivElement | null>(null);
    const flapEdgeLineRef = useRef<SVGPathElement | null>(null);
    const resolvedTargetSubRef = useRef<number>(
      session.targetSubPage >= 0 ? session.targetSubPage : 0
    );

    const palette = THEME_PEEL_COLORS[theme];
    const fontClass = fontFamily === 'serif' ? 'font-serif' : 'font-sans';

    const applyFrame = (rawProgress: number, rawYRatio: number) => {
      const root = rootRef.current;
      const frontLayer = frontLayerRef.current;
      const frontShadow = frontShadowRef.current;
      const underScrim = underScrimRef.current;
      const flapOuter = flapOuterRef.current;
      const flapSurface = flapSurfaceRef.current;
      const flapHighlight = flapHighlightRef.current;
      const flapEdgeLine = flapEdgeLineRef.current;
      const flapGhostTrack = flapGhostTrackRef.current;

      if (!root || !frontLayer || !underScrim || !flapOuter || !flapSurface) return;

      const W = root.clientWidth;
      const H = root.clientHeight;
      if (W <= 0 || H <= 0) return;

      const p = Math.max(0.002, Math.min(0.998, rawProgress));
      const sinP = Math.sin(p * Math.PI);
      const yBias = (Math.max(0.08, Math.min(0.92, rawYRatio)) - 0.5) * 2;
      const foldDist = p * W;
      const cornerTilt =
        yBias * (1 - Math.pow(p, 1.55)) * Math.min(W * 0.54, foldDist * 0.78 + 22);
      const arch = sinP * (W * 0.08);
      const isRight = session.side === 'right';

      let creaseTopX: number;
      let creaseBotX: number;
      let midCtrlX: number;

      if (isRight) {
        const baseCreaseX = W - foldDist;
        creaseTopX = baseCreaseX - cornerTilt * 0.5;
        creaseBotX = baseCreaseX + cornerTilt * 0.5;
        midCtrlX = (creaseTopX + creaseBotX) * 0.5 - arch;
      } else {
        const baseCreaseX = foldDist;
        creaseTopX = baseCreaseX + cornerTilt * 0.5;
        creaseBotX = baseCreaseX - cornerTilt * 0.5;
        midCtrlX = (creaseTopX + creaseBotX) * 0.5 + arch;
      }

      const midY = H * 0.5;
      const creaseMidX = (creaseTopX + creaseBotX) * 0.5;

      // 1) Front (current) page curved clip-path
      const frontPts: string[] = [];
      if (isRight) {
        frontPts.push('0% 0%');
        for (let i = 0; i <= CURVE_STEPS; i++) {
          const [cx, cy] = sampleQuadBezier(
            creaseTopX,
            0,
            midCtrlX,
            midY,
            creaseBotX,
            H,
            i / CURVE_STEPS
          );
          frontPts.push(`${fmtPct(cx, W)} ${fmtPct(cy, H)}`);
        }
        frontPts.push('0% 100%');
      } else {
        frontPts.push('100% 0%');
        for (let i = 0; i <= CURVE_STEPS; i++) {
          const [cx, cy] = sampleQuadBezier(
            creaseTopX,
            0,
            midCtrlX,
            midY,
            creaseBotX,
            H,
            i / CURVE_STEPS
          );
          frontPts.push(`${fmtPct(cx, W)} ${fmtPct(cy, H)}`);
        }
        frontPts.push('100% 100%');
      }
      const frontClip = `polygon(${frontPts.join(', ')})`;
      frontLayer.style.clipPath = frontClip;
      (frontLayer.style as CSSStyleDeclaration & { webkitClipPath?: string }).webkitClipPath =
        frontClip;

      // 2) Cast shadow along crease on front page
      if (frontShadow) {
        const shadowW = Math.max(18, W * 0.14 * sinP);
        if (isRight) {
          frontShadow.style.left = `${creaseMidX - shadowW}px`;
          frontShadow.style.width = `${shadowW}px`;
          frontShadow.style.background = `linear-gradient(to right, rgba(0,0,0,0), rgba(0,0,0,${
            (palette.isDark ? 0.34 : 0.12) * sinP
          }), rgba(0,0,0,${(palette.isDark ? 0.62 : 0.28) * sinP}))`;
        } else {
          frontShadow.style.left = `${creaseMidX}px`;
          frontShadow.style.width = `${shadowW}px`;
          frontShadow.style.background = `linear-gradient(to left, rgba(0,0,0,0), rgba(0,0,0,${
            (palette.isDark ? 0.34 : 0.12) * sinP
          }), rgba(0,0,0,${(palette.isDark ? 0.62 : 0.28) * sinP}))`;
        }
      }

      // 3) Underneath page reveal darkness
      const revealAlpha =
        Math.max(0, Math.pow(1 - p, 1.35)) * (palette.isDark ? 0.56 : 0.32);
      underScrim.style.opacity = revealAlpha.toFixed(3);

      // 4) Curled paper flap backface polygon
      const liftWidth = foldDist * 0.92;
      if (liftWidth < 1.5) {
        flapOuter.style.opacity = '0';
        if (flapEdgeLine) flapEdgeLine.setAttribute('d', '');
        return;
      }

      flapOuter.style.opacity = '1';
      const liftTopX = isRight ? creaseTopX - liftWidth : creaseTopX + liftWidth;
      const liftBotX = isRight ? creaseBotX - liftWidth : creaseBotX + liftWidth;
      const liftMidCtrlX = isRight
        ? midCtrlX - liftWidth * 1.04
        : midCtrlX + liftWidth * 1.04;
      const verticalLift = sinP * 14;
      const topLiftY = -verticalLift * (yBias < 0 ? 1.05 : 0.55);
      const botLiftY = H + verticalLift * (yBias > 0 ? 1.05 : 0.5);

      const flapPts: string[] = [];
      for (let i = 0; i <= CURVE_STEPS; i++) {
        const [cx, cy] = sampleQuadBezier(
          creaseTopX,
          0,
          midCtrlX,
          midY,
          creaseBotX,
          H,
          i / CURVE_STEPS
        );
        flapPts.push(`${fmtPct(cx, W)} ${fmtPct(cy, H)}`);
      }
      for (let i = CURVE_STEPS; i >= 0; i--) {
        const [lx, ly] = sampleQuadBezier(
          liftTopX,
          topLiftY,
          liftMidCtrlX,
          midY - verticalLift * 0.18,
          liftBotX,
          botLiftY,
          i / CURVE_STEPS
        );
        flapPts.push(`${fmtPct(lx, W)} ${fmtPct(ly, H)}`);
      }
      const flapClip = `polygon(${flapPts.join(', ')})`;
      flapSurface.style.clipPath = flapClip;
      (flapSurface.style as CSSStyleDeclaration & { webkitClipPath?: string }).webkitClipPath =
        flapClip;

      // Drop shadow following the flap shape via drop-shadow filter on wrapper
      const shadowShiftX = (isRight ? -10 : 10) * sinP + (isRight ? -2 : 2);
      const shadowBlur = Math.round(18 * sinP + 5);
      const shadowAlpha = (palette.isDark ? 0.72 : 0.38) * Math.min(1, sinP * 1.15);
      flapOuter.style.filter = `drop-shadow(${shadowShiftX.toFixed(1)}px ${(
        5 * sinP +
        1
      ).toFixed(1)}px ${shadowBlur}px rgba(0,0,0,${shadowAlpha.toFixed(2)}))`;

      // Cylindrical lighting gradient across the curled flap
      if (flapHighlight) {
        const xStart = creaseMidX;
        const xEnd = liftMidCtrlX;
        const leftEdge = Math.min(xStart, xEnd) - 24;
        const span = Math.abs(xEnd - xStart) + 48;
        flapHighlight.style.left = `${leftEdge}px`;
        flapHighlight.style.width = `${span}px`;
        const dir = isRight ? 'to left' : 'to right';
        if (palette.isDark) {
          flapHighlight.style.background = `linear-gradient(${dir}, rgba(0,0,0,0.48) 0%, rgba(255,255,255,0.12) 22%, rgba(255,255,255,0.05) 50%, rgba(0,0,0,0.18) 84%, rgba(0,0,0,0.42) 100%)`;
        } else {
          flapHighlight.style.background = `linear-gradient(${dir}, rgba(0,0,0,0.24) 0%, rgba(255,255,255,0.48) 20%, rgba(255,255,255,0.18) 48%, rgba(0,0,0,0.07) 82%, rgba(0,0,0,0.2) 100%)`;
        }
      }

      // Faint mirrored ghost text on the back of the paper for real-book feel
      if (flapGhostTrack) {
        const ghostX = isRight
          ? creaseMidX + (session.currentSubPage + 1) * W
          : creaseMidX + session.currentSubPage * W;
        flapGhostTrack.style.transform = `translate3d(${ghostX.toFixed(1)}px, 0, 0) scaleX(-1)`;
      }

      // Crisp curved highlight along the lifted paper edge
      if (flapEdgeLine) {
        const d = `M ${liftTopX.toFixed(1)} ${topLiftY.toFixed(1)} Q ${liftMidCtrlX.toFixed(
          1
        )} ${(midY - verticalLift * 0.18).toFixed(1)} ${liftBotX.toFixed(1)} ${botLiftY.toFixed(
          1
        )}`;
        flapEdgeLine.setAttribute('d', d);
      }
    };

    useLayoutEffect(() => {
      const root = rootRef.current;
      const underViewport = underViewportRef.current;
      const underTrack = underTrackRef.current;
      const frontTrack = frontTrackRef.current;
      if (!root || !underViewport || !underTrack || !frontTrack) return;

      const W = root.clientWidth;
      if (W <= 0) return;

      let targetSub = session.targetSubPage;
      if (targetSub < 0) {
        underTrack.style.transform = 'translate3d(0, 0, 0)';
        const proseEl = underTrack.firstElementChild as HTMLElement | null;
        const measuredW = proseEl ? proseEl.scrollWidth : underViewport.scrollWidth;
        const measuredPages = Math.max(1, Math.round(measuredW / W));
        targetSub = measuredPages - 1;
      }
      resolvedTargetSubRef.current = targetSub;

      underTrack.style.transform = `translate3d(${-targetSub * W}px, 0, 0)`;
      frontTrack.style.transform = `translate3d(${-session.currentSubPage * W}px, 0, 0)`;

      applyFrame(session.initialProgress, session.initialPointerY);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [session]);

    useImperativeHandle(ref, () => ({
      renderFrame: (progress: number, pointerYRatio: number) => {
        applyFrame(progress, pointerYRatio);
      },
      getResolvedTargetSubPage: () => resolvedTargetSubRef.current,
    }));

    const paddingClass =
      'pt-[calc(max(0.5rem,env(safe-area-inset-top))+58px)] pb-[calc(max(0.625rem,env(safe-area-inset-bottom))+64px)]';

    const proseStyle: React.CSSProperties = {
      fontSize: `${fontSize}px`,
      lineHeight,
      columnWidth: 'calc(100vw - 3rem)',
      columnGap: '3rem',
      columnFill: 'auto',
      height: '100%',
    };

    return (
      <div
        ref={rootRef}
        aria-hidden="true"
        className="absolute inset-0 z-[20] pointer-events-none overflow-hidden select-none"
        style={{ backgroundColor: palette.bg, filter: `brightness(${brightness}%)` }}
      >
        {/* 1) UNDERNEATH (TARGET) PAGE */}
        <div
          ref={underViewportRef}
          className={`absolute inset-0 overflow-hidden ${paddingClass}`}
          style={{ backgroundColor: palette.bg }}
        >
          <div
            ref={underTrackRef}
            className="h-full will-change-transform"
          >
            <div
              className={`ebook-prose h-full px-6 ${fontClass}`}
              style={proseStyle}
              dangerouslySetInnerHTML={{ __html: session.targetHtml }}
            />
          </div>
          <div
            ref={underScrimRef}
            className="absolute inset-0 bg-black pointer-events-none"
            style={{ opacity: 0.25 }}
          />
        </div>

        {/* 2) FRONT (CURRENT) PAGE BEING PEELED AWAY */}
        <div
          ref={frontLayerRef}
          className={`absolute inset-0 overflow-hidden will-change-[clip-path] ${paddingClass}`}
          style={{ backgroundColor: palette.bg }}
        >
          <div
            ref={frontTrackRef}
            className="h-full will-change-transform"
          >
            <div
              className={`ebook-prose h-full px-6 ${fontClass}`}
              style={proseStyle}
              dangerouslySetInnerHTML={{ __html: session.currentHtml }}
            />
          </div>
          <div
            ref={frontShadowRef}
            className="absolute top-0 bottom-0 pointer-events-none"
          />
        </div>

        {/* 3) CURLED PAPER FLAP (BACKFACE) */}
        <div
          ref={flapOuterRef}
          className="absolute inset-0 pointer-events-none will-change-[filter]"
          style={{ opacity: 0 }}
        >
          <div
            ref={flapSurfaceRef}
            className={`absolute inset-0 overflow-hidden will-change-[clip-path] ${paddingClass}`}
            style={{ backgroundColor: palette.flapBg }}
          >
            {/* Subtle mirrored text bleed-through like real book paper */}
            <div
              ref={flapGhostTrackRef}
              className="h-full origin-left will-change-transform"
              style={{ opacity: palette.isDark ? 0.05 : 0.085 }}
            >
              <div
                className={`ebook-prose h-full px-6 ${fontClass}`}
                style={proseStyle}
                dangerouslySetInnerHTML={{ __html: session.currentHtml }}
              />
            </div>

            {/* Cylindrical shading highlight & shadow */}
            <div
              ref={flapHighlightRef}
              className="absolute top-[-24px] bottom-[-24px] pointer-events-none"
            />
          </div>
        </div>

        {/* 4) CRISP CURVED EDGE LINE */}
        <svg className="absolute inset-0 w-full h-full pointer-events-none overflow-visible">
          <path
            ref={flapEdgeLineRef}
            fill="none"
            stroke={palette.edgeStroke}
            strokeWidth="1.25"
          />
        </svg>
      </div>
    );
  }
);

EbookPeelOverlay.displayName = 'EbookPeelOverlay';
