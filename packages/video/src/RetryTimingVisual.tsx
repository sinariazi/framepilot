import type {
  ObjectDiagramProps, ObjectAnimationPlan, RetryTimingDetail, Theme, VideoFormat,
} from "@framepilot/schemas";
import { StandardArchitectureArtwork } from "./StandardArchitectureArtwork.tsx";
import { conceptualFocus } from "./ConceptualArchitectureDiagram.tsx";
import { IllustrativeTimeline, type TimelineRow } from "./IllustrativeTimeline.tsx";
import { themeTokens } from "./layout.ts";

type Window = { startFrame: number; endFrame: number };
type Timing = { backoff: Window; cap: Window; jitter: Window; scheduler: Window };
export function retryTimingPhase(timing: Timing | undefined, frame: number) {
  if (!timing) return "backoff";
  if (frame >= timing.scheduler.startFrame) return "scheduler";
  if (frame >= timing.jitter.startFrame) return "jitter";
  if (frame >= timing.cap.startFrame) return "cap";
  return "backoff";
}
const amber = "#F2BB65", green = "#6FD19A", red = "#F07888", muted = "#9BAAB5", panel = "#19232C";
const aligned = [0.12, 0.47, 0.82] as const;
// All schedules share a relative-time axis and the same illustrative
// attempt count. These normalized positions are not system retry settings.
export function retryIllustrativePositions(kind: "fixed" | "increasing" | "capped") {
  const positions = [0.04];
  for (let i = 0; i < 4; i++) {
    const gap = kind === "fixed" ? 0.17 :
      kind === "capped" ? Math.min(0.06 * 2 ** i, 0.18) :
      0.06 * 2 ** i;
    positions.push(positions[positions.length - 1]! + gap);
  }
  return positions;
}

export function RetryTimingVisual({ diagram, detail, theme, format, frame, timing, plan }: {
  diagram: ObjectDiagramProps;
  detail: RetryTimingDetail;
  theme: Theme;
  format: VideoFormat;
  frame: number;
  timing?: Timing;
  plan?: ObjectAnimationPlan;
}) {
  const { background, foreground, accent, fontFamily } = themeTokens(theme);
  const portrait = format.height > format.width;
  const w = portrait ? 900 : 1600;
  const h = portrait ? 1320 : 900;
  const phase = retryTimingPhase(timing, frame);
  const focus = conceptualFocus(plan, frame);
  const current = timing?.[phase];
  const reveal = current ? Math.max(0, Math.min(1, (frame-current.startFrame+1) / Math.max(1, Math.min(current.endFrame-current.startFrame, format.fps*1.2)))) : 1;
  const label = (x: number, y: number, value: string, size: number, maxWidth: number, color = foreground) =>
    <text x={x} y={y} textAnchor="middle" fill={color} fontFamily={fontFamily} fontWeight="600"
      fontSize={Math.min(size, maxWidth / Math.max(1,value.length) / .62)}>{value}</text>;
  const actors = [detail.brokerId, detail.workerId, detail.dependencyId].map(id => diagram.nodes.find(n => n.id === id)!);
  const positions = actors.map((_,i) => w * (.19 + .31*i));
  const cardW = w*.25;
  const route = (from: string, to: string) => {
    const a=actors.findIndex(n=>n.id===from), b=actors.findIndex(n=>n.id===to);
    const x1=positions[a]!, x2=positions[b]!;
    const reverse = a>b, direction=reverse?-1:1;
    const y = reverse?174:150;
    const start=x1+direction*cardW/2, end=x2-direction*cardW/2;
    return <g key={from+":"+to} data-retry-route={from+":"+to}>
      <line x1={start} y1={y} x2={end} y2={y} stroke={muted} strokeWidth="2"/>
      <path d={`M${end-direction*9} ${y-5} L${end} ${y} L${end-direction*9} ${y+5}`} fill="none" stroke={muted} strokeWidth="2"/>
    </g>;
  };
  const top = 260;
  const margin = 52;
  const panelW = w-2*margin;
  const rows = (staggered: boolean): TimelineRow[] => [
    {label:"Worker A",positions:staggered?[.09,.36,.78]:aligned,color:staggered?accent:red},
    {label:"Worker B",positions:staggered?[.18,.53,.88]:aligned,color:staggered?green:red},
    {label:"Worker C",positions:staggered?[.27,.62,.94]:aligned,color:staggered?amber:red},
  ];
  const comparison = (x:number,y:number,width:number,height:number,title:string,values:TimelineRow[],color:string) =>
    <g>
      <rect x={x} y={y} width={width} height={height} rx="18" fill={panel} stroke={color} strokeOpacity=".7" strokeWidth="2"/>
      {label(x+width/2,y+49,title,36,width-48,color)}
      <IllustrativeTimeline x={x+30} y={y+105} width={width-60} rowHeight={portrait?78:75}
        rows={values} ink={foreground} muted={muted} fontFamily={fontFamily} reveal={reveal}/>
      {label(x+width/2,y+height-24,"Relative time →",24,width-48,muted)}
    </g>;
  return <div style={{position:"absolute",inset:0,background}}>
    <svg viewBox={`0 0 ${w} ${h}`} style={{width:"100%",height:"100%"}} role="img"
      aria-label={diagram.title} data-conceptual-composition="retry-timing-v1" data-retry-phase={phase}>
      {label(w/2,65,diagram.title,58,w-100)}
      {diagram.edges.map(e=>route(e.from,e.to))}
      {actors.map((node,i)=>{
        const x=positions[i]!;
        const asset=diagram.artworkPresentation?.nodes.find(a=>a.nodeId===node.id);
        return <g key={node.id} data-retry-actor={node.id}>
          <rect x={x-cardW/2} y="112" width={cardW} height="100" rx="14" fill={panel}
            stroke={focus.has(node.id)?accent:muted} strokeWidth={focus.has(node.id)?4:2}/>
          {asset?<g transform={`translate(${x-cardW/2+27} 135)`} data-architecture-artwork={asset.assetId}>
            <StandardArchitectureArtwork assetId={asset.assetId} kind={node.kind} size={36}/>
          </g>:null}
          {label(x,148,["BROKER","WORKER","DEPENDENCY"][i]!,24,cardW-65,accent)}
          {label(x,185,node.label,32,cardW-24)}
        </g>;
      })}
      {phase==="backoff"||phase==="cap"?
        <>
          <rect x={margin} y={top} width={panelW} height={portrait?655:430} rx="20" fill={panel} stroke={muted} strokeWidth="2"/>
          {label(w/2,top+55,phase==="cap"?"Increase the delay, then cap it":"Give the dependency time to recover",43,panelW-60,accent)}
          <IllustrativeTimeline x={margin+42} y={top+155} width={panelW-84} rowHeight={portrait?165:125}
            rows={[{label:"Fixed delay",positions:retryIllustrativePositions("fixed"),color:muted},{label:phase==="cap"?"Bounded backoff":"Increasing delay",positions:retryIllustrativePositions(phase==="cap"?"capped":"increasing"),color:amber}]}
            ink={foreground} muted={muted} fontFamily={fontFamily} reveal={reveal}/>
          {label(w/2,top+(portrait?570:365),phase==="cap"?"Later gaps stop growing at the configured maximum.":"Later attempts are spaced farther apart.",34,panelW-60)}
          {label(w/2,top+(portrait?620:406),"Relative time →",24,panelW-60,muted)}
        </>
      :phase==="jitter"?
        portrait?<>
          {comparison(margin,top,panelW,390,"Aligned retries",rows(false),red)}
          {comparison(margin,top+415,panelW,390,"Staggered retries with jitter",rows(true),green)}
        </>:<>
          {comparison(margin,top,(panelW-24)/2,430,"Aligned retries",rows(false),red)}
          {comparison(margin+(panelW+24)/2,top,(panelW-24)/2,430,"Staggered retries with jitter",rows(true),green)}
        </>
      :<>
        {label(w/2,top+58,"Who schedules the next attempt?",48,panelW-50,accent)}
        {(["Broker delayed delivery","Application retry scheduler"] as const).map((title,i)=>{
          const cw=portrait?panelW:(panelW-30)/2;
          const x=portrait?margin:margin+i*(cw+30);
          const y=portrait?top+110+i*300:top+110;
          return <g key={title} opacity={Math.min(1,reveal*2-(i===1?Math.min(1,reveal):0))}>
            <rect x={x} y={y} width={cw} height="245" rx="18" fill={panel} stroke={i===0?amber:accent} strokeWidth="2"/>
            {label(x+cw/2,y+70,title,39,cw-40,i===0?amber:accent)}
            <circle cx={x+cw/2} cy={y+133} r="29" fill="none" stroke={foreground} strokeWidth="3"/>
            <path d={`M${x+cw/2} ${y+115} v18 l14 8`} stroke={foreground} fill="none" strokeWidth="3" strokeLinecap="round"/>
            {label(x+cw/2,y+207,i===0?"If supported by the broker":"If the application owns scheduling",28,cw-40)}
          </g>;
        })}
      </>}
      {label(w/2,portrait?1135:750,phase==="jitter"?"Jitter reduces synchronization; it does not eliminate collisions.":phase==="scheduler"?"Choose scheduling based on the broker and application.":"Backoff limits retry pressure, not dependency failures.",34,panelW-30)}
      {label(w/2,portrait?1240:830,timing?"Illustrative schedules · no measured delays or retry limits":"Draft preview · measured motion pending",25,panelW-30,muted)}
    </svg>
  </div>;
}
