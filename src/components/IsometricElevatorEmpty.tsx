import { useCallback, useMemo, useRef, useState } from 'react';

interface IsoPoint {
  x: number;
  y: number;
}

const ORIGIN_X = 26;
const ORIGIN_Y = 172;
const COS30 = 0.866;
const SIN30 = 0.5;

function iso(u: number, v: number, z: number): IsoPoint {
  return {
    x: Number((ORIGIN_X + (u + v) * COS30).toFixed(2)),
    y: Number((ORIGIN_Y + (u - v) * SIN30 - z).toFixed(2)),
  };
}

/** Builds a closed SVG path with smooth rounded corners from polygon vertices. */
function roundedPolygonPath(points: IsoPoint[], radius: number): string {
  const n = points.length;
  if (n < 3) return '';
  const cmds: string[] = [];

  for (let i = 0; i < n; i += 1) {
    const prev = points[(i - 1 + n) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];

    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const len1 = Math.hypot(v1x, v1y) || 1;

    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len2 = Math.hypot(v2x, v2y) || 1;

    const r1 = Math.min(radius, len1 * 0.42);
    const r2 = Math.min(radius, len2 * 0.42);

    const pStart = {
      x: Number((curr.x + (v1x / len1) * r1).toFixed(2)),
      y: Number((curr.y + (v1y / len1) * r1).toFixed(2)),
    };
    const pEnd = {
      x: Number((curr.x + (v2x / len2) * r2).toFixed(2)),
      y: Number((curr.y + (v2y / len2) * r2).toFixed(2)),
    };

    if (i === 0) {
      cmds.push(`M ${pStart.x} ${pStart.y}`);
    } else {
      cmds.push(`L ${pStart.x} ${pStart.y}`);
    }
    cmds.push(`Q ${curr.x} ${curr.y} ${pEnd.x} ${pEnd.y}`);
  }
  cmds.push('Z');
  return cmds.join(' ');
}

function isoPrismSidePath(pts: IsoPoint[], thickness: number, indices: number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < indices.length - 1; i += 1) {
    const a = pts[indices[i]];
    const b = pts[indices[i + 1]];
    parts.push(
      `M ${a.x} ${a.y} L ${b.x} ${b.y} L ${b.x} ${(b.y + thickness).toFixed(2)} L ${a.x} ${(a.y + thickness).toFixed(2)} Z`
    );
  }
  return parts.join(' ');
}

const FLOOR_Z_LEVELS = [20, 48, 76, 104] as const;
const FLOOR_STEP = 28;
const FLOOR_SCREEN_CENTERS_Y = [138, 110, 82, 54] as const;

export interface IsometricElevatorEmptyProps {
  /** Default resting floor index (0 = bottom 1F .. 3 = top 4F). */
  defaultFloor?: 0 | 1 | 2 | 3;
  /** Semantic accent token for active floor highlight. */
  accentTone?: 'accent' | 'ok' | 'warn' | 'muted';
  /** Compact sizing for narrow Kanban columns vs wider single-stage / table views. */
  size?: 'compact' | 'regular';
  /** Optional interactive floor click callback. */
  onFloorClick?: (floorIndex: 0 | 1 | 2 | 3) => void;
}

/**
 * Interactive isometric architectural elevator & 4-tier cantilevered rack SVG.
 * Moving the mouse pointer vertically across the illustration (or hovering individual
 * platforms) smoothly glides the elevator cab, counter-moves the counterweight,
 * turns the pulley wheel, and highlights the corresponding floor deck.
 */
export function IsometricElevatorEmpty({
  defaultFloor = 1,
  accentTone = 'accent',
  size = 'compact',
  onFloorClick,
}: IsometricElevatorEmptyProps) {
  const [hoveredFloor, setHoveredFloor] = useState<0 | 1 | 2 | 3 | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const activeFloor = hoveredFloor ?? defaultFloor;

  const accentStroke =
    accentTone === 'ok'
      ? 'var(--t-ok)'
      : accentTone === 'warn'
      ? 'var(--t-warn)'
      : accentTone === 'muted'
      ? 'var(--t-text)'
      : 'var(--t-accent)';

  const accentSoftFill =
    accentTone === 'ok'
      ? 'var(--t-ok-soft)'
      : accentTone === 'warn'
      ? 'var(--t-warn-soft)'
      : accentTone === 'muted'
      ? 'var(--t-elevated)'
      : 'var(--t-accent-soft)';

  const geometry = useMemo(() => {
    // 1. Base plinth (u: 0..54, v: 0..96, z: 0)
    const basePts = [
      iso(0, 0, 0),
      iso(54, 0, 0),
      iso(54, 96, 0),
      iso(0, 96, 0),
    ];
    const baseTop = roundedPolygonPath(basePts, 5);
    const baseExtrude = roundedPolygonPath(
      basePts.map((p) => ({ x: p.x, y: p.y + 4.5 })),
      5
    );

    // 2. Shaft rear & side frame aligned to cap slab (u: 5..46, v: 5..35, z: 1..132)
    const sBL = iso(6, 6, 1);
    const sBR = iso(46, 6, 1);
    const sTL = iso(6, 6, 132);
    const sTR = iso(46, 6, 132);
    const sBackRTop = iso(6, 34, 132);
    const sBackRBot = iso(6, 34, 1);

    const capPts = [
      iso(4, 4, 132),
      iso(48, 4, 132),
      iso(48, 36, 132),
      iso(4, 36, 132),
    ];
    const capTop = roundedPolygonPath(capPts, 4);
    const capExtrude = roundedPolygonPath(
      capPts.map((p) => ({ x: p.x, y: p.y + 3.2 })),
      4
    );

    // 3. Top motor box + spoked pulley wheel
    const motorTop = [
      iso(18, 12, 146),
      iso(34, 12, 146),
      iso(34, 24, 146),
      iso(18, 24, 146),
    ];
    const wheelCenter = iso(31, 18, 149);

    // 4. Twin vertical guide rails along front +u edge of shaft
    const rail1Top = iso(41, 14, 131);
    const rail1Bot = iso(41, 14, 2);
    const rail2Top = iso(41, 30, 131);
    const rail2Bot = iso(41, 30, 2);

    const cwCableTop = iso(16, 14, 132);
    const cwCableBot = iso(16, 14, 12);
    const cabCableLeftTop = iso(26, 22, 132);
    const cabCableRightTop = iso(34, 26, 132);

    // 5. Cantilevered platforms + interleaved pillar segments
    const makePlatform = (z: number) => {
      const pts = [
        iso(28, 36, z), // arm tip back-left
        iso(40, 36, z), // arm tip front-left
        iso(40, 56, z), // inner shoulder front
        iso(48, 60, z), // wide deck front-left
        iso(48, 91, z), // wide deck front-right
        iso(13, 91, z), // wide deck back-right
        iso(13, 60, z), // wide deck back-left
        iso(28, 56, z), // inner shoulder back
      ];
      const dots = [0, 1, 2, 3].map((dotIdx) => iso(34, 41 + dotIdx * 3.5, z + 0.5));
      return {
        topPath: roundedPolygonPath(pts, 4.2),
        extrudePath: roundedPolygonPath(
          pts.map((p) => ({ x: p.x, y: p.y + 3 })),
          4.2
        ),
        dots,
        pillarBackTop: iso(19, 82, z),
        pillarFrontTop: iso(42, 74, z),
      };
    };

    const platforms = FLOOR_Z_LEVELS.map((z) => makePlatform(z));
    const pillarBackBase = iso(19, 82, 0.5);
    const pillarFrontBase = iso(42, 74, 0.5);

    // 6. Elevator cab geometry drawn at base floor z=20 (translated dynamically via CSS)
    const cabZ = FLOOR_Z_LEVELS[0];
    const cabH = 22;
    const cabTopPts = [
      iso(20, 16, cabZ + cabH),
      iso(38, 16, cabZ + cabH),
      iso(38, 31, cabZ + cabH),
      iso(20, 31, cabZ + cabH),
    ];
    const cabBotPts = [
      iso(20, 16, cabZ),
      iso(38, 16, cabZ),
      iso(38, 31, cabZ),
      iso(20, 31, cabZ),
    ];
    const cabBodyLeft = `M ${cabTopPts[0].x} ${cabTopPts[0].y} L ${cabTopPts[3].x} ${cabTopPts[3].y} L ${cabBotPts[3].x} ${cabBotPts[3].y} L ${cabBotPts[0].x} ${cabBotPts[0].y} Z`;
    const cabBodyFront = `M ${cabTopPts[3].x} ${cabTopPts[3].y} L ${cabTopPts[2].x} ${cabTopPts[2].y} L ${cabBotPts[2].x} ${cabBotPts[2].y} L ${cabBotPts[3].x} ${cabBotPts[3].y} Z`;
    const cabBodyRight = `M ${cabTopPts[2].x} ${cabTopPts[2].y} L ${cabTopPts[1].x} ${cabTopPts[1].y} L ${cabBotPts[1].x} ${cabBotPts[1].y} L ${cabBotPts[2].x} ${cabBotPts[2].y} Z`;

    const doorTopPts = [iso(23, 31.1, cabZ + cabH - 3), iso(35, 31.1, cabZ + cabH - 3)];
    const doorBotPts = [iso(23, 31.1, cabZ + 2), iso(35, 31.1, cabZ + 2)];
    const cabDoorPath = `M ${doorTopPts[0].x} ${doorTopPts[0].y} L ${doorTopPts[1].x} ${doorTopPts[1].y} L ${doorBotPts[1].x} ${doorBotPts[1].y} L ${doorBotPts[0].x} ${doorBotPts[0].y} Z`;

    const winTopPts = [iso(38.1, 19, cabZ + cabH - 3.5), iso(38.1, 28, cabZ + cabH - 3.5)];
    const winBotPts = [iso(38.1, 19, cabZ + 3), iso(38.1, 28, cabZ + 3)];
    const cabSideWinPath = `M ${winTopPts[0].x} ${winTopPts[0].y} L ${winTopPts[1].x} ${winTopPts[1].y} L ${winBotPts[1].x} ${winBotPts[1].y} L ${winBotPts[0].x} ${winBotPts[0].y} Z`;

    const cabRoofBar = [iso(24, 18, cabZ + cabH + 2.5), iso(34, 28, cabZ + cabH + 2.5)];

    // 7. Counterweight box (centered at z=68)
    const cwZ = 68;
    const cwTop = [
      iso(13, 11, cwZ + 14),
      iso(19, 11, cwZ + 14),
      iso(19, 17, cwZ + 14),
      iso(13, 17, cwZ + 14),
    ];
    const cwBot = [
      iso(13, 11, cwZ),
      iso(19, 11, cwZ),
      iso(19, 17, cwZ),
      iso(13, 17, cwZ),
    ];
    const cwLeft = `M ${cwTop[0].x} ${cwTop[0].y} L ${cwTop[3].x} ${cwTop[3].y} L ${cwBot[3].x} ${cwBot[3].y} L ${cwBot[0].x} ${cwBot[0].y} Z`;
    const cwFront = `M ${cwTop[3].x} ${cwTop[3].y} L ${cwTop[2].x} ${cwTop[2].y} L ${cwBot[2].x} ${cwBot[2].y} L ${cwBot[3].x} ${cwBot[3].y} Z`;

    return {
      baseTop,
      baseExtrude,
      shaftSidePanel: `M ${sBL.x} ${sBL.y} L ${sTL.x} ${sTL.y} L ${sTR.x} ${sTR.y} L ${sBR.x} ${sBR.y} Z`,
      shaftBackPanel: `M ${sBL.x} ${sBL.y} L ${sBackRBot.x} ${sBackRBot.y} L ${sBackRTop.x} ${sBackRTop.y} L ${sTL.x} ${sTL.y} Z`,
      capTop,
      capExtrude,
      motorTopPath: roundedPolygonPath(motorTop, 1.5),
      motorSideLeft: isoPrismSidePath(motorTop, 13, [0, 3]),
      motorSideFront: isoPrismSidePath(motorTop, 13, [3, 2]),
      wheelCenter,
      rail1Top,
      rail1Bot,
      rail2Top,
      rail2Bot,
      cwCableTop,
      cwCableBot,
      cabCableLeftTop,
      cabCableRightTop,
      platforms,
      pillarBackBase,
      pillarFrontBase,
      cabTopPath: roundedPolygonPath(cabTopPts, 2),
      cabBodyLeft,
      cabBodyFront,
      cabBodyRight,
      cabDoorPath,
      cabSideWinPath,
      cabRoofBar,
      cabTopCenter: iso(29, 23.5, cabZ + cabH),
      cwTopPath: roundedPolygonPath(cwTop, 1),
      cwLeft,
      cwFront,
    };
  }, []);

  const handleMouseMove = useCallback((e: React.MouseEvent<SVGSVGElement>) => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const rect = svgEl.getBoundingClientRect();
    if (rect.height <= 0) return;

    const svgY = ((e.clientY - rect.top) / rect.height) * 216;
    let closest: 0 | 1 | 2 | 3 = 0;
    let bestDist = Infinity;
    for (let idx = 0; idx < FLOOR_SCREEN_CENTERS_Y.length; idx += 1) {
      const dist = Math.abs(svgY - FLOOR_SCREEN_CENTERS_Y[idx]);
      if (dist < bestDist) {
        bestDist = dist;
        closest = idx as 0 | 1 | 2 | 3;
      }
    }
    setHoveredFloor(closest);
  }, []);

  const cabShiftY = -activeFloor * FLOOR_STEP;
  const cwShiftY = (activeFloor - 1.5) * 16;
  const wheelAngle = activeFloor * 52;

  const sizeClass = size === 'compact' ? 'w-[144px] h-[172px]' : 'w-[164px] h-[196px]';

  const renderPillarSegment = (
    x: number,
    yStart: number,
    yEnd: number,
    widthOuter: number,
    widthInner: number
  ) => (
    <g>
      <line
        x1={x}
        y1={yStart}
        x2={x}
        y2={yEnd}
        stroke="var(--t-border-strong)"
        strokeWidth={widthOuter}
        strokeLinecap="round"
      />
      <line
        x1={x}
        y1={yStart}
        x2={x}
        y2={yEnd}
        stroke="var(--t-surface)"
        strokeWidth={widthInner}
        strokeLinecap="round"
      />
    </g>
  );

  return (
    <div className="relative inline-flex items-center justify-center select-none">
      <svg
        ref={svgRef}
        viewBox="0 0 180 216"
        fill="none"
        data-testid="isometric-elevator-svg"
        data-active-floor={activeFloor}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoveredFloor(null)}
        className={`${sizeClass} cursor-ns-resize touch-pan-y overflow-visible`}
        role="img"
        aria-label="立体升降架交互空状态插画"
      >
        {/* Ambient isometric ground shadow */}
        <ellipse
          cx="92"
          cy="168"
          rx="58"
          ry="24"
          fill="var(--t-border-strong)"
          fillOpacity="0.14"
        />

        {/* 1. Base Plinth */}
        <path
          d={geometry.baseExtrude}
          fill="var(--t-elevated)"
          stroke="var(--t-border-strong)"
          strokeWidth="1"
        />
        <path
          d={geometry.baseTop}
          fill="var(--t-surface)"
          stroke="var(--t-border-strong)"
          strokeWidth="1"
        />

        {/* 2. Shaft Back & Side Walls */}
        <path
          d={geometry.shaftBackPanel}
          fill="var(--t-subtle)"
          fillOpacity="0.7"
          stroke="var(--t-border)"
          strokeWidth="0.9"
        />
        <path
          d={geometry.shaftSidePanel}
          fill="var(--t-surface)"
          fillOpacity="0.82"
          stroke="var(--t-border-strong)"
          strokeWidth="0.95"
        />

        {/* Counterweight Track & Moving Counterweight */}
        <line
          x1={geometry.cwCableTop.x}
          y1={geometry.cwCableTop.y}
          x2={geometry.cwCableBot.x}
          y2={geometry.cwCableBot.y}
          stroke="var(--t-border-strong)"
          strokeWidth="0.85"
          strokeDasharray="1.5 2"
        />
        <g
          style={{
            transform: `translateY(${cwShiftY}px)`,
            transition: 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <path
            d={geometry.cwLeft}
            fill="var(--t-elevated)"
            stroke="var(--t-border-strong)"
            strokeWidth="0.9"
          />
          <path
            d={geometry.cwFront}
            fill="var(--t-surface)"
            stroke="var(--t-border-strong)"
            strokeWidth="0.9"
          />
          <path
            d={geometry.cwTopPath}
            fill="var(--t-surface)"
            stroke="var(--t-border-strong)"
            strokeWidth="0.9"
          />
        </g>

        {/* Dynamic Cab Hoist Cables */}
        <line
          x1={geometry.cabCableLeftTop.x}
          y1={geometry.cabCableLeftTop.y}
          x2={geometry.cabCableLeftTop.x}
          y2={geometry.cabTopCenter.y + cabShiftY}
          stroke="var(--t-border-strong)"
          strokeWidth="0.85"
        />
        <line
          x1={geometry.cabCableRightTop.x}
          y1={geometry.cabCableRightTop.y}
          x2={geometry.cabCableRightTop.x}
          y2={geometry.cabTopCenter.y + cabShiftY}
          stroke="var(--t-border-strong)"
          strokeWidth="0.85"
        />

        {/* 3. Moving Elevator Cab */}
        <g
          data-testid="elevator-cab"
          style={{
            transform: `translateY(${cabShiftY}px)`,
            transition: 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <path
            d={geometry.cabBodyLeft}
            fill="var(--t-elevated)"
            stroke="var(--t-border-strong)"
            strokeWidth="1"
          />
          <path
            d={geometry.cabBodyRight}
            fill="var(--t-surface)"
            stroke="var(--t-border-strong)"
            strokeWidth="1"
          />
          <path
            d={geometry.cabBodyFront}
            fill="var(--t-surface)"
            stroke="var(--t-border-strong)"
            strokeWidth="1"
          />
          <path
            d={geometry.cabTopPath}
            fill="var(--t-surface)"
            stroke="var(--t-border-strong)"
            strokeWidth="1"
          />
          <path
            d={geometry.cabSideWinPath}
            fill={accentSoftFill}
            fillOpacity="0.95"
            stroke={accentStroke}
            strokeWidth="0.95"
            strokeOpacity="0.8"
          />
          <path
            d={geometry.cabDoorPath}
            fill="var(--t-elevated)"
            stroke="var(--t-border-strong)"
            strokeWidth="0.85"
          />
          <line
            x1={geometry.cabRoofBar[0].x}
            y1={geometry.cabRoofBar[0].y}
            x2={geometry.cabRoofBar[1].x}
            y2={geometry.cabRoofBar[1].y}
            stroke={accentStroke}
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </g>

        {/* 4. Interleaved 4-Tier Cantilevered Platforms & Pillars (Bottom -> Top) */}
        {geometry.platforms.map((platform, idx) => {
          const floorIdx = idx as 0 | 1 | 2 | 3;
          const isActive = activeFloor === floorIdx;
          const prevBackY =
            idx === 0
              ? geometry.pillarBackBase.y
              : geometry.platforms[idx - 1].pillarBackTop.y - 1;
          const prevFrontY =
            idx === 0
              ? geometry.pillarFrontBase.y
              : geometry.platforms[idx - 1].pillarFrontTop.y - 1;

          return (
            <g key={floorIdx}>
              {/* Support pillar segments rising from below to this floor */}
              {renderPillarSegment(
                platform.pillarBackTop.x,
                prevBackY,
                platform.pillarBackTop.y + 3,
                4.2,
                2.4
              )}
              {renderPillarSegment(
                platform.pillarFrontTop.x,
                prevFrontY,
                platform.pillarFrontTop.y + 3,
                4.6,
                2.7
              )}

              <g
                data-testid={`elevator-floor-${floorIdx}`}
                onMouseEnter={() => setHoveredFloor(floorIdx)}
                onClick={() => {
                  setHoveredFloor(floorIdx);
                  onFloorClick?.(floorIdx);
                }}
                className="cursor-pointer"
              >
                <path
                  d={platform.extrudePath}
                  fill={isActive ? accentSoftFill : 'var(--t-elevated)'}
                  stroke={isActive ? accentStroke : 'var(--t-border-strong)'}
                  strokeWidth={isActive ? '1.3' : '0.9'}
                  style={{ transition: 'stroke 180ms ease, fill 180ms ease' }}
                />
                <path
                  d={platform.topPath}
                  fill="var(--t-surface)"
                  stroke={isActive ? accentStroke : 'var(--t-border-strong)'}
                  strokeWidth={isActive ? '1.45' : '0.9'}
                  style={{ transition: 'stroke 180ms ease' }}
                />
                {isActive && (
                  <path
                    d={platform.topPath}
                    fill={accentStroke}
                    fillOpacity="0.06"
                    pointerEvents="none"
                  />
                )}
                {platform.dots.slice(0, floorIdx + 1).map((dot, dotIdx) => (
                  <circle
                    key={dotIdx}
                    cx={dot.x}
                    cy={dot.y}
                    r={isActive ? 1.25 : 0.95}
                    fill={isActive ? accentStroke : 'var(--t-muted)'}
                    fillOpacity={isActive ? 0.95 : 0.45}
                    style={{ transition: 'fill 180ms ease' }}
                  />
                ))}
              </g>
            </g>
          );
        })}

        {/* 5. Front Vertical Guide Rails */}
        <line
          x1={geometry.rail1Top.x}
          y1={geometry.rail1Top.y}
          x2={geometry.rail1Bot.x}
          y2={geometry.rail1Bot.y}
          stroke="var(--t-border-strong)"
          strokeWidth="1.45"
          strokeLinecap="round"
        />
        <line
          x1={geometry.rail2Top.x}
          y1={geometry.rail2Top.y}
          x2={geometry.rail2Bot.x}
          y2={geometry.rail2Bot.y}
          stroke="var(--t-border-strong)"
          strokeWidth="1.45"
          strokeLinecap="round"
        />

        {/* 6. Top Shaft Cap, Motor Block & Spoked Pulley Wheel */}
        <path
          d={geometry.capExtrude}
          fill="var(--t-elevated)"
          stroke="var(--t-border-strong)"
          strokeWidth="1"
        />
        <path
          d={geometry.capTop}
          fill="var(--t-surface)"
          stroke="var(--t-border-strong)"
          strokeWidth="1"
        />
        <path
          d={geometry.motorSideLeft}
          fill="var(--t-elevated)"
          stroke="var(--t-border-strong)"
          strokeWidth="0.9"
        />
        <path
          d={geometry.motorSideFront}
          fill="var(--t-surface)"
          stroke="var(--t-border-strong)"
          strokeWidth="0.9"
        />
        <path
          d={geometry.motorTopPath}
          fill="var(--t-surface)"
          stroke="var(--t-border-strong)"
          strokeWidth="0.9"
        />

        {/* Spoked Pulley Wheel */}
        <g transform={`translate(${geometry.wheelCenter.x}, ${geometry.wheelCenter.y})`}>
          <circle
            cx="0"
            cy="0"
            r="9.5"
            fill="var(--t-surface)"
            stroke="var(--t-border-strong)"
            strokeWidth="1.05"
          />
          <circle
            cx="0"
            cy="0"
            r="7.4"
            fill="none"
            stroke="var(--t-border)"
            strokeWidth="0.8"
          />
          <g
            style={{
              transform: `rotate(${wheelAngle}deg)`,
              transition: 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            {[0, 60, 120].map((deg) => (
              <line
                key={deg}
                x1="-7"
                y1="0"
                x2="7"
                y2="0"
                transform={`rotate(${deg})`}
                stroke="var(--t-border-strong)"
                strokeWidth="0.9"
                strokeLinecap="round"
              />
            ))}
          </g>
          <circle
            cx="0"
            cy="0"
            r="2.1"
            fill="var(--t-surface)"
            stroke="var(--t-border-strong)"
            strokeWidth="1"
          />
        </g>
      </svg>
    </div>
  );
}
