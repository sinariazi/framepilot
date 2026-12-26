import type { EditorialActivity } from "./editorial-rig-v1.ts";
export function EditorialEnvironment({
  activity,
}: {
  activity: EditorialActivity;
}) {
  const garden = activity === "walking",
    kitchen = activity === "cooking",
    study = activity === "writing";
  return (
    <g data-environment={activity}>
      <rect
        x={-1000}
        y={-1000}
        width={3000}
        height={2500}
        fill={
          garden
            ? "#dce4ce"
            : kitchen
              ? "#e3d8bd"
              : study
                ? "#d7c8b3"
                : "#e9dcc8"
        }
        stroke="none"
      />
      {garden ? (
        <>
          <circle cx={760} cy={95} r={55} fill="#e9b875" stroke="none" />
          {[0, 1, 2].map((i) => (
            <path
              key={i}
              d={`M-1000 ${280 + i * 55}Q-100 ${80 + i * 85} 400 ${245 + i * 55}T2000 ${220 + i * 60}V1500H-1000Z`}
              fill={["#bdc9b0", "#92aa8d", "#728f77"][i]}
              stroke="none"
            />
          ))}
          <path
            d="M-100 600Q350 340 650 320H740Q540 410 1200 600Z"
            fill="#d5b68b"
            stroke="none"
          />
          {[70, 210, 810, 960].map((x, i) => (
            <g key={x} transform={`translate(${x} ${280 + (i % 2) * 45})`}>
              <path
                d="M0 90V-75M0 -15L-35 -50M0 5L35 -35"
                stroke="#79664e"
                strokeWidth={12}
              />
              <ellipse cy={-80} rx={58} ry={75} fill="#6c9075" stroke="none" />
            </g>
          ))}
        </>
      ) : (
        <>
          <path d="M-1000 350H2000V1500H-1000Z" fill="#b99e82" stroke="none" />
          {Array.from({ length: 9 }, (_, i) => (
            <path
              key={i}
              d={`M${i * 170 - 180} 350L${i * 330 - 800} 700`}
              opacity={0.15}
            />
          ))}
          <rect
            x={650}
            y={30}
            width={280}
            height={235}
            fill="#a9c5c6"
            stroke="#94795f"
            strokeWidth={9}
          />
          <path d="M790 30V265M650 147H930" stroke="#94795f" strokeWidth={7} />
          <path
            d="M655 230L735 175 820 225 925 170V260H655Z"
            fill="#91a68d"
            stroke="none"
          />
          {kitchen ? (
            <>
              <rect x={25} y={205} width={295} height={140} fill="#84968a" />
              <path d="M25 205H320M120 210V345M220 210V345" strokeWidth={7} />
              <rect x={40} y={65} width={265} height={105} fill="#f2e7d2" />
              <path d="M130 65V170M220 65V170" />
              <path d="M75 110H95M165 110H185M255 110H275" strokeWidth={5} />
            </>
          ) : (
            <>
              <rect x={45} y={70} width={230} height={245} fill="#a88b6d" />
              <path d="M45 145H275M45 225H275" strokeWidth={7} />
              {Array.from({ length: 12 }, (_, i) => (
                <rect
                  key={i}
                  x={60 + (i % 6) * 31}
                  y={i < 6 ? 91 : 170}
                  width={20}
                  height={45}
                  fill={["#829a89", "#b76e59", "#d7ad72"][i % 3]}
                />
              ))}
              <path
                d="M850 340V285M850 310Q805 260 800 295Q825 325 850 310M850 300Q900 250 910 285Q880 320 850 300"
                fill="#6d8d72"
              />
              <path d="M820 340H880L870 385H830Z" fill="#b16e55" />
            </>
          )}
        </>
      )}
    </g>
  );
}
export function EditorialInsert({
  shot,
  cut,
  frame,
  fps,
  x,
  y,
  width,
  height,
}: {
  shot: string;
  cut: boolean;
  frame: number;
  fps: number;
  x: number;
  y: number;
  width: number;
  height: number;
}) {
  const t = frame / fps;
  return (
    <g
      data-insert={shot}
      transform={`translate(${x} ${y}) scale(${Math.min(width / 800, height / 450)})`}
    >
      <rect
        x={-2000}
        y={-2000}
        width={4000}
        height={4000}
        fill="#efe4d0"
        stroke="none"
      />
      {shot === "phone" ? (
        <g transform="rotate(-8)">
          <rect
            x={-95}
            y={-190}
            width={190}
            height={380}
            rx={26}
            fill="#39434a"
          />
          <rect
            x={-82}
            y={-169}
            width={164}
            height={330}
            rx={15}
            fill="#f7f0e2"
          />
          <path d="M-58 -100H45Q60 -100 60 -85V-42H-58Z" fill="#83a69a" />
          <path d="M-42 -82H43M-42 -64H25" stroke="#f7f0e2" strokeWidth={5} />
          <circle cy={40} r={35} fill="none" stroke="#a88b6d" strokeWidth={4} />
          <path
            d={`M0 40L${Math.sin(t) * 23} ${40 - Math.cos(t) * 23}`}
            strokeWidth={4}
          />
        </g>
      ) : shot === "writing" ? (
        <>
          <path
            d="M-290 -145L0 -125 290 -145 310 150 0 170 -310 150Z"
            fill="#fff7e6"
          />
          <path d="M0 -125V170" stroke="#ad9276" strokeWidth={4} />
          {Array.from({ length: 8 }, (_, i) => (
            <path
              key={i}
              d={`M-255 ${-95 + i * 28}H-35M35 ${-95 + i * 28}H255`}
              stroke="#b6a58d"
              opacity={0.6}
            />
          ))}
          {Array.from({ length: Math.min(7, Math.floor(t * 2)) }, (_, i) => (
            <path
              key={i}
              d={`M-245 ${-90 + i * 28}q25 -12 50 0t50 0t50 0`}
              stroke="#a86655"
              fill="none"
              strokeWidth={4}
            />
          ))}
        </>
      ) : (
        <>
          <circle r={72} fill="#c9d6c1" />
          <path
            d="M-30 0Q-65 -50 -15 -55Q0 -85 20 -55Q65 -55 35 0Q65 45 15 55Q-15 80 -35 40Q-65 25 -30 0Z"
            fill="#a7bba4"
          />
          {[-1, 1].map((side) => (
            <g key={side}>
              <path
                d={`M${side * 75} 0Q${side * 140} -95 ${side * 230} -70Q${side * 315} 0 ${side * 230} 70Q${side * 140} 95 ${side * 75} 0`}
                fill="none"
                stroke="#a86655"
                strokeWidth={5}
              />
              <circle
                cx={side * (150 + 55 * Math.sin(t * 2))}
                cy={-55}
                r={13}
                fill="#a86655"
              />
            </g>
          ))}
        </>
      )}
      {cut && <circle cx={330} cy={-175} r={8} fill="#a86655" />}
    </g>
  );
}
