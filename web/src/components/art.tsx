/** Usora's illustration set. One coin character, one outline weight, six flat colours. */
import type { CSSProperties, ReactNode } from "react";

const C = {
  sun: "#ffc567",
  amber: "#ffa73f",
  bubble: "#fb7da8",
  tomato: "#fd5a46",
  grape: "#552cb7",
  leaf: "#00995e",
  sky: "#058cd7",
  blush: "#fde7e7",
  ink: "#000",
};
const line = { stroke: C.ink, strokeWidth: 4, strokeLinejoin: "round", strokeLinecap: "round" } as const;
const delay = (s: number): CSSProperties => ({ animationDelay: `${s}s` });

export type Mood = "happy" | "wink" | "sleepy" | "worried" | "cool";

/** The mascot, drawn around 0,0 with a radius of 60. */
export function Coin({ mood = "happy", fill = C.sun, limbs = true }: { mood?: Mood; fill?: string; limbs?: boolean }) {
  const mouth = {
    happy: "M-24 14Q0 42 24 14",
    wink: "M-20 18Q6 36 24 10",
    sleepy: "M-12 18Q0 28 12 18",
    worried: "M-18 28Q0 10 18 28",
    cool: "M-16 22Q8 32 24 14",
  }[mood];
  return (
    <g>
      {limbs && (
        <g fill="none" {...line} strokeWidth={5}>
          <path d="M-20 56V84h-12M18 56V84h12" />
          <path d={mood === "sleepy" ? "M-56 14q-18 14-14 32M62 14q18 14 14 32" : "M-56 6q-24-4-28-28M62 14q22 4 24 26"} />
        </g>
      )}
      <circle cx="7" cy="6" r="60" fill={C.tomato} {...line} />
      <circle r="60" fill={fill} {...line} />
      <circle r="49" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="5" strokeDasharray="46 262" strokeDashoffset="-168" strokeLinecap="round" />
      <circle cx="-34" cy="12" r="8" fill={C.bubble} />
      <circle cx="34" cy="12" r="8" fill={C.bubble} />
      {mood === "sleepy" ? (
        <path d="M-30-6q9 8 18 0M12-6q9 8 18 0" fill="none" {...line} />
      ) : mood === "cool" ? (
        <g>
          <path d="M-46-22H46v8q-2 22-22 22T2-12h-4q-2 20-22 20T-46-14z" fill={C.ink} {...line} />
          <path d="M-34-14l10 0M12-14l10 0" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
        </g>
      ) : (
        <g>
          <g className="an blink">
            <circle cx="-18" cy="-10" r="14" fill="#fff" {...line} />
            <circle cx="-14" cy="-10" r="6" />
          </g>
          {mood === "wink" ? (
            <path d="M8-8q10-12 22 0" fill="none" {...line} strokeWidth={5} />
          ) : (
            <g className="an blink">
              <circle cx="18" cy="-10" r="14" fill="#fff" {...line} />
              <circle cx="22" cy="-10" r="6" />
            </g>
          )}
        </g>
      )}
      <path d={mouth} fill="none" {...line} strokeWidth={5} />
      {mood === "worried" && <path d="M44-44q12 16 0 20-12-4 0-20" fill={C.sky} {...line} strokeWidth={3} />}
    </g>
  );
}

export function Spark({ x, y, s = 1, fill = C.blush, d = 0 }: { x: number; y: number; s?: number; fill?: string; d?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path className="an twinkle" style={delay(d)} d="M0-26Q3-3 26 0 3 3 0 26-3 3-26 0-3-3 0-26z" fill={fill} {...line} />
    </g>
  );
}

function Scene({ label, children, className = "" }: { label?: string; children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 320 300" className={className} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {children}
    </svg>
  );
}

const At = ({ x, y, s = 1, r = 0, children }: { x: number; y: number; s?: number; r?: number; children: ReactNode }) => (
  <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`}>{children}</g>
);

/** Coin in sunglasses on a slow sunburst. */
export function HeroArt({ className }: { className?: string }) {
  return (
    <Scene className={className}>
      <At x={160} y={150}>
        <g className="an turn">
          {Array.from({ length: 12 }, (_, i) => (
            <path key={i} d="M0 0L-19-146H19z" transform={`rotate(${i * 30})`} fill={i % 2 ? C.bubble : C.tomato} {...line} strokeWidth={3} />
          ))}
        </g>
      </At>
      <At x={156} y={148} s={1.28}>
        <g className="an bob">
          <Coin mood="cool" />
        </g>
      </At>
      <Spark x={46} y={62} s={0.9} />
      <Spark x={280} y={86} s={1.1} d={0.7} />
      <Spark x={268} y={250} s={0.7} d={1.3} />
    </Scene>
  );
}

/** Money leaps out of a phone. */
export function SendArt({ className }: { className?: string }) {
  return (
    <Scene className={className}>
      <At x={104} y={176} r={-10}>
        <rect x="-54" y="-94" width="124" height="204" rx="24" fill={C.ink} {...line} />
        <rect x="-62" y="-100" width="124" height="204" rx="24" fill={C.grape} {...line} />
        <rect x="-48" y="-80" width="96" height="136" rx="10" fill={C.leaf} {...line} />
        <path d="M-48-36H48M-48 8H48M-16-80V56M16-80V56" stroke="#fff" strokeOpacity=".25" strokeWidth="3" />
        <circle cx="0" cy="80" r="12" fill={C.tomato} {...line} />
        <path d="M0 32V-34M-26-10L0-38 26-10" fill="none" stroke={C.ink} strokeWidth="18" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M0 32V-34M-26-10L0-38 26-10" fill="none" stroke={C.sun} strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
      </At>
      <path d="M128 92Q160 30 214 62" fill="none" {...line} strokeDasharray="12 14" className="march" />
      <At x={226} y={122} s={0.95} r={10}>
        <g className="an bob">
          <Coin />
        </g>
      </At>
      <path d="M196 226l-14 24M226 234l-6 28M256 226l4 24" {...line} strokeWidth={6} />
      <Spark x={286} y={40} s={0.8} />
      <Spark x={34} y={52} s={0.9} d={0.8} />
    </Scene>
  );
}

/** Coin winking out of an envelope. */
export function AcceptArt({ className }: { className?: string }) {
  return (
    <Scene className={className}>
      <path d="M50 136L160 40l110 96z" fill={C.tomato} {...line} />
      <At x={160} y={112} s={1.02}>
        <g className="an bob">
          <Coin mood="wink" limbs={false} />
        </g>
      </At>
      <path d="M58 140h224v126a14 14 0 0 1-14 14H72a14 14 0 0 1-14-14z" fill={C.ink} />
      <path d="M50 132l110 84 110-84v128a14 14 0 0 1-14 14H64a14 14 0 0 1-14-14z" fill={C.sky} {...line} />
      <path d="M54 270l82-72M266 270l-82-72" {...line} fill="none" />
      <At x={160} y={226}>
        <circle r="26" fill={C.leaf} {...line} />
        <path d="M-12 0l8 9 16-18" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      </At>
      <Spark x={44} y={70} s={0.9} />
      <Spark x={280} y={62} s={1.1} d={0.9} />
    </Scene>
  );
}

/** The coin asks, with a speech bubble. */
export function AskArt({ className }: { className?: string }) {
  return (
    <Scene className={className}>
      <At x={196} y={92}>
        <path d="M-78-66H86a20 20 0 0 1 20 20V34a20 20 0 0 1-20 20H-20L-62 92l4-38h-20a20 20 0 0 1-20-20V-46a20 20 0 0 1 20-20z" fill={C.ink} transform="translate(8 8)" />
        <path d="M-78-66H86a20 20 0 0 1 20 20V34a20 20 0 0 1-20 20H-20L-62 92l4-38h-20a20 20 0 0 1-20-20V-46a20 20 0 0 1 20-20z" fill="#fff" {...line} />
        {[-50, 4, 58].map((x, i) => (
          <g key={x} transform={`translate(${x} -6)`}>
            <g className="an bob" style={delay(i * 0.2)}>
              <circle r="21" fill={[C.leaf, C.sun, C.bubble][i]} {...line} />
              <path d="M0-10V10M-10 0H10" {...line} strokeWidth={6} transform={i === 1 ? "" : "scale(.8)"} />
            </g>
          </g>
        ))}
      </At>
      <At x={96} y={218} s={0.98} r={-6}>
        <g className="an bob">
          <Coin mood="happy" />
        </g>
      </At>
      <Spark x={36} y={90} s={0.9} />
      <Spark x={246} y={236} s={1.1} d={0.8} />
    </Scene>
  );
}

/** A calendar that stamps itself while the coin walks home. */
export function ReturnArt({ className }: { className?: string }) {
  return (
    <Scene className={className}>
      <rect x="46" y="52" width="186" height="196" rx="20" fill={C.ink} />
      <rect x="38" y="44" width="186" height="196" rx="20" fill="#fff" {...line} />
      <path d="M38 92V64a20 20 0 0 1 20-20h146a20 20 0 0 1 20 20v28z" fill={C.tomato} {...line} />
      <path d="M82 28v30M180 28v30" stroke={C.ink} strokeWidth="14" strokeLinecap="round" />
      <path d="M82 30v26M180 30v26" stroke={C.sun} strokeWidth="6" strokeLinecap="round" />
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const x = 78 + (i % 3) * 53;
        const y = 130 + Math.floor(i / 3) * 62;
        return (
          <g key={i} transform={`translate(${x} ${y})`}>
            <circle r="20" fill={C.blush} {...line} strokeWidth={3} strokeDasharray="5 7" />
            <g className="an stamp" style={delay(i * 0.32)}>
              <circle r="21" fill={i % 2 ? C.sky : C.leaf} {...line} />
              <path d="M-9 0l6 7 12-14" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
            </g>
          </g>
        );
      })}
      <At x={244} y={204} s={0.72}>
        <g className="an bob">
          <Coin />
        </g>
      </At>
      <Spark x={274} y={70} s={1} />
      <Spark x={26} y={262} s={0.7} d={0.8} />
    </Scene>
  );
}

/** Nothing here yet. */
export function SleepyArt({ className }: { className?: string }) {
  return (
    <Scene className={className}>
      <ellipse cx="160" cy="258" rx="96" ry="14" fill={C.ink} opacity=".15" />
      <At x={154} y={164} s={1.05}>
        <Coin mood="sleepy" />
      </At>
      <g fill="none" {...line} strokeWidth={7}>
        <path className="an drift" d="M226 92h22l-22 26h22" />
        <path className="an drift" style={delay(0.8)} d="M262 44h28l-28 32h28" />
      </g>
    </Scene>
  );
}

/** Wearing the crown: fully repaid. */
export function CrownArt({ className }: { className?: string }) {
  return (
    <Scene className={className}>
      <At x={156} y={172} s={1.2}>
        <g className="an bob">
          <Coin mood="happy" />
          <path d="M-40-50l-8-44 26 18L0-104l22 28 26-18-8 44q-40-18-80 0z" fill={C.bubble} {...line} />
          <circle cx="0" cy="-70" r="6" fill={C.sky} {...line} strokeWidth={3} />
        </g>
      </At>
      <Spark x={48} y={96} />
      <Spark x={282} y={88} s={1.2} d={0.6} />
      <Spark x={52} y={236} s={0.7} d={1.2} />
    </Scene>
  );
}

export function WorriedArt({ className }: { className?: string }) {
  return (
    <Scene className={className}>
      <At x={156} y={150} s={1.25}>
        <Coin mood="worried" />
      </At>
    </Scene>
  );
}

/** Face only, for the logo, avatars and loading. */
export function CoinFace({ className, mood = "happy", fill }: { className?: string; mood?: Mood; fill?: string }) {
  return (
    <svg viewBox="-66 -66 138 138" className={className} aria-hidden>
      <Coin mood={mood} fill={fill} limbs={false} />
    </svg>
  );
}

/** The toy-box scenery around the app on wide screens. */
export function Backdrop() {
  return (
    <div aria-hidden className="grid-paper fixed inset-0 hidden overflow-hidden bg-sun md:block">
      <svg viewBox="-150 -150 300 300" className="drift absolute -left-10 top-[6%] w-72 lg:left-[7%]">
        <g transform="rotate(-14)">
          <rect x="-72" y="-112" width="160" height="236" rx="28" fill={C.ink} />
          <rect x="-80" y="-120" width="160" height="236" rx="28" fill={C.grape} {...line} />
          <rect x="-58" y="-98" width="116" height="100" rx="12" fill={C.leaf} {...line} />
          <path d="M-30-24v-24h24v-24h24v48z" fill={C.sun} {...line} />
          <path d="M-46 46h14v-14h16v14h14v16h-14v14h-16V62h-14z" fill={C.sun} {...line} />
          <circle cx="26" cy="66" r="12" fill={C.tomato} {...line} />
          <circle cx="54" cy="42" r="12" fill={C.bubble} {...line} />
        </g>
      </svg>
      <svg viewBox="-150 -110 300 220" className="drift absolute -right-10 top-[10%] w-80 lg:right-[6%]" style={delay(-2)}>
        <g transform="rotate(10)">
          <rect x="-112" y="-62" width="240" height="150" rx="18" fill={C.ink} />
          <rect x="-120" y="-70" width="240" height="150" rx="18" fill={C.bubble} {...line} />
          <rect x="-98" y="-50" width="196" height="76" rx="10" fill="#fff" {...line} />
          <path d="M-98-28H98" stroke={C.tomato} strokeWidth="10" />
          <circle cx="-46" cy="0" r="18" fill={C.sky} {...line} />
          <circle cx="46" cy="0" r="18" fill={C.sky} {...line} />
          <path d="M-70 80l14-34H56l14 34z" fill={C.sun} {...line} />
        </g>
      </svg>
      <svg viewBox="-110 -110 220 220" className="drift absolute -left-16 bottom-[4%] w-64 lg:left-[10%]" style={delay(-4)}>
        <circle cx="6" cy="6" r="92" fill={C.ink} />
        <circle r="92" fill={C.sky} {...line} />
        <circle r="40" fill={C.sun} {...line} />
        <path d="M-66-40A77 77 0 0 1-30-71" stroke="#fff" strokeWidth="9" strokeLinecap="round" fill="none" />
      </svg>
      <svg viewBox="-150 -150 300 300" className="drift absolute -right-12 bottom-[3%] w-72 lg:right-[8%]" style={delay(-1)}>
        <g transform="rotate(12)">
          <Coin mood="wink" fill={C.bubble} />
        </g>
        <Spark x={-96} y={-86} />
        <Spark x={104} y={70} s={0.8} d={0.9} />
      </svg>
    </div>
  );
}
