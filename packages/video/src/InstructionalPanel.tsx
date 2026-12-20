import type { ExtendedComparisonDetail } from "@framepilot/schemas";
import { fitText } from "./layout.ts";

type Panel = Extract<
  ExtendedComparisonDetail["phases"][number]["panels"][number],
  { type: "code" | "statement" }
>;

const keywords = new Set(
  "select from where join on as create index insert into values update set delete returning begin commit rollback and or not null if else elif for while return def class import from const let var function async await try catch throw new true false none with yield except in is pass break continue".split(
    " ",
  ),
);

// A bounded, display-only lexical treatment; no parser, execution or HTML injection.
export function instructionalTokens(line: string, language: string) {
  const supported =
    /^(sql|python|py|javascript|js|typescript|ts|pseudocode)$/i.test(language);
  if (!supported) return [{ text: line, kind: "plain" as const }];
  return (
    line.match(
      /'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|--.*$|\/\/.*$|#.*$|[A-Za-z_][A-Za-z_0-9]*|\d+(?:\.\d+)?|\s+|./g,
    ) ?? []
  ).map((text) => ({
    text,
    kind: /^['"]/.test(text)
      ? ("string" as const)
      : /^(--|\/\/|#)/.test(text)
        ? ("comment" as const)
        : keywords.has(text.toLowerCase())
          ? ("keyword" as const)
          : /^\d/.test(text)
            ? ("number" as const)
            : ("plain" as const),
  }));
}

export function instructionalGeometry(
  width: number,
  height: number,
  lineCount: number,
) {
  const inset = 24;
  const rowH = Math.min(86, (height - 72) / Math.max(1, lineCount));
  return {
    inset,
    rowH,
    fontSize: Math.min(45, rowH * 0.64, (width - 2 * inset - 66) / (34 * 0.68)),
  };
}

// Scene-wide slot and character maxima preserve alignment and avoid shrinking
// later phases. The code box is sized to the reserved rows, not the viewport.
export function compactInstructionalGeometry(
  width: number,
  height: number,
  lineSlots: number,
  chars: number,
) {
  const inset = 10;
  const rowH = Math.min(93, (height - 64) / Math.max(1, lineSlots));
  const fontSize = Math.min(
    61,
    rowH * 0.72,
    (width - 2 * inset - 80) / (Math.max(1, chars) * 0.68),
  );
  return {
    inset,
    rowH,
    fontSize,
    boxHeight: Math.min(height, lineSlots * rowH + 64),
  };
}

export function InstructionalPanel({
  panel,
  x,
  y,
  width,
  height,
  foreground,
  background,
  accent,
  fontFamily,
  lineSlots = 1,
  compactChars,
}: {
  panel: Panel;
  x: number;
  y: number;
  width: number;
  height: number;
  foreground: string;
  background: string;
  accent: string;
  fontFamily: string;
  lineSlots?: number;
  compactChars?: number;
}) {
  if (panel.type === "statement") {
    const size = fitText(
      panel.body,
      width - 104,
      height - 52,
      width < 1000 ? 58 : 68,
      1.22,
    );
    return (
      <g data-instructional-panel="statement">
        <rect
          x={x + 24}
          y={y + 12}
          width={8}
          height={height - 24}
          rx={4}
          fill={accent}
        />
        <foreignObject
          x={x + 58}
          y={y + 12}
          width={width - 104}
          height={height - 24}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              height: "100%",
              fontFamily,
              fontSize: size,
              fontWeight: 700,
              lineHeight: 1.22,
              color: foreground,
              overflowWrap: "anywhere",
            }}
          >
            {panel.body}
          </div>
        </foreignObject>
      </g>
    );
  }
  const geometry =
    compactChars === undefined
      ? {
          ...instructionalGeometry(width, height, lineSlots),
          boxHeight: height,
        }
      : compactInstructionalGeometry(width, height, lineSlots, compactChars);
  const { inset, rowH, fontSize, boxHeight } = geometry;
  const boxY = compactChars === undefined ? y : y + (height - boxHeight) / 2;
  const dark = "#111827",
    ink = "#f1f5f9";
  const colors = {
    plain: ink,
    keyword: "#93c5fd",
    string: "#86efac",
    number: "#fcd34d",
    comment: "#bac8d8",
  };
  const top =
    compactChars === undefined
      ? y + Math.max(54, (height - lineSlots * rowH) / 2)
      : boxY + 46;
  return (
    <g data-instructional-panel="code" data-code-language={panel.language}>
      <rect
        x={x + inset}
        y={boxY + 4}
        width={width - 2 * inset}
        height={boxHeight - 8}
        rx={16}
        fill={dark}
        stroke={background === dark ? foreground : accent}
        strokeWidth={2}
      />
      <text
        x={x + inset + 24}
        y={boxY + 34}
        fontFamily={fontFamily}
        fontSize={23}
        fill={ink}
      >
        {panel.language} · display only
      </text>
      {panel.lines.map((line, i) => {
        const selected = panel.highlightLines.includes(i + 1),
          ry = top + i * rowH;
        return (
          <g
            key={i}
            data-code-line={i + 1}
            data-evidence-highlight={selected ? "true" : undefined}
          >
            {selected && (
              <rect
                x={x + inset + 8}
                y={ry}
                width={width - 2 * inset - 16}
                height={rowH - 3}
                rx={5}
                fill="#253b54"
                stroke="#93c5fd"
              />
            )}
            <text
              x={x + inset + 20}
              y={ry + rowH * 0.69}
              fill="#bac8d8"
              fontFamily="monospace"
              fontSize={fontSize * 0.7}
            >
              {i + 1}
            </text>
            <text
              x={x + inset + 64}
              y={ry + rowH * 0.69}
              fontFamily="monospace"
              fontSize={fontSize}
              xmlSpace="preserve"
            >
              {instructionalTokens(line, panel.language).map((token, j) => (
                <tspan key={j} fill={colors[token.kind]}>
                  {token.text}
                </tspan>
              ))}
            </text>
          </g>
        );
      })}
    </g>
  );
}
