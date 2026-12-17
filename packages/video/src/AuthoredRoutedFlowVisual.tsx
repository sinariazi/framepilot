import { routedFlowLayoutInput, type RoutedFlowDetail, type ObjectDiagramProps, type Theme, type VideoFormat } from "@framepilot/schemas";
import { useMemo } from "react";
import { DiagramObjectGlyph } from "./DiagramObjectGlyph.tsx";
import { StandardArchitectureArtwork } from "./StandardArchitectureArtwork.tsx";
import { semanticPalette } from "./AuthoredStateSequenceVisual.tsx";
import { flowFrame } from "./AuthoredFlowVisual.tsx";
import { pointAlongPolyline, type Point } from "./geometry.ts";
import { layoutObjectDiagram, type DiagramRect, type ObjectDiagramLayout } from "./object-diagram-layout.ts";
import { objectRouteArrow } from "./ObjectDiagramVisual.tsx";
import { themeTokens } from "./layout.ts";

type Window = { startFrame: number; endFrame: number };

// Remove the layout engine's unused outer viewport, not any graph geometry.
// Bounds include groups, every routed point and generous stroke/arrow margin.
export function routedFlowViewBox(layout: ObjectDiagramLayout): DiagramRect {
  const rects = [...layout.nodes, ...layout.groups].map(item => item.rect);
  const points = [
    ...rects.flatMap(r => [{x:r.x,y:r.y},{x:r.x+r.width,y:r.y+r.height}]),
    ...layout.edges.flatMap(e => e.points),
  ];
  if (!points.length) throw Error("Empty routed flow layout.");
  const pad = Math.max(12, 16 * layout.scale);
  const x = Math.min(...points.map(p=>p.x))-pad;
  const y = Math.min(...points.map(p=>p.y))-pad;
  return {x,y,width:Math.max(...points.map(p=>p.x))+pad-x,
    height:Math.max(...points.map(p=>p.y))+pad-y};
}

// Presentation of the same finite flow projection on the existing
// obstacle-aware diagram layout. Groups are explanatory, not runtime domains.
export function AuthoredRoutedFlowVisual({diagram,detail,theme,format,frame,windows}:{
  diagram:ObjectDiagramProps; detail:RoutedFlowDetail; theme:Theme;
  format:VideoFormat; frame:number; windows?:readonly Window[];
}) {
  const {background,foreground,accent,fontFamily}=themeTokens(theme);
  const palette=semanticPalette(background,foreground,accent);
  const portrait=format.height>format.width;
  const w=portrait?900:1600,h=portrait?1320:900;
  const layout=useMemo(()=>layoutObjectDiagram(routedFlowLayoutInput(detail,diagram),format,"animated"),[detail,diagram,format]);
  const bounds=routedFlowViewBox(layout);
  const state=flowFrame(detail,windows,frame);
  const phase=detail.phases[state.active];
  const byId=new Map(layout.nodes.map(n=>[n.id,n.rect]));
  const tileSize=Math.min(...layout.nodes.map(n=>Math.min(n.rect.width/4.5,n.rect.height/5.5)),38);
  const slot=(rect:DiagramRect,i:number):Point=>({
    x:rect.x+rect.width/2+((i%3)-1)*tileSize*1.25,
    y:rect.y+rect.height*.69+Math.floor(i/3)*tileSize*1.2,
  });
  const label=(x:number,y:number,value:string,size:number,max:number,color=foreground)=>
    <text x={x} y={y} textAnchor="middle" fill={color} fontFamily={fontFamily} fontWeight="600"
      fontSize={Math.min(size,max/Math.max(1,value.length)/.62)}>{value}</text>;
  const tile=(id:string,p:Point,moving=false)=>{
    const token=detail.tokens.find(t=>t.id===id)!;
    return <g key={id} transform={`translate(${p.x} ${p.y})`} data-flow-token={id}
      data-flow-moving={moving?"true":undefined}>
      <rect x={-tileSize/2} y={-tileSize/2} width={tileSize} height={tileSize} rx={tileSize*.12}
        fill={background} stroke={accent} strokeWidth={moving?2.5:1.5}/>
      {label(0,tileSize*.19,token.label,tileSize*.60,tileSize*.88,accent)}
    </g>;
  };
  return <div style={{position:"absolute",inset:0,background}}>
    <svg viewBox={`0 0 ${w} ${h}`} style={{width:"100%",height:"100%"}} role="img"
      aria-label={diagram.title} data-conceptual-composition="flow-v2" data-flow-stage={state.active}>
      {label(w/2,58,diagram.title,58,w-100)}
      {label(w/2,132,detail.intro,38,w-100)}
      <svg x="40" y="165" width={w-80} height={portrait?905:480}
        viewBox={`${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`} data-flow-viewport="fitted">
        {layout.groups.map(g=><g key={g.id} data-flow-group={g.id}>
          <rect {...g.rect} rx={8*layout.scale} stroke={palette.group} strokeWidth="2"
            strokeDasharray="5 3" fill={palette.group} fillOpacity=".06"/>
          {label(g.header.x+g.header.width/2,g.header.y+g.header.height*.72,g.label,
            Math.min(20*layout.scale,g.header.height*.74),g.header.width-4,palette.group)}
        </g>)}
        {layout.edges.map(e=>{
          const active=state.movements.some(m=>m.from===e.from&&m.to===e.to);
          const color=active?accent:foreground;
          const arrow=objectRouteArrow(e.points,10*layout.scale);
          return <g key={e.id} data-flow-route={e.id} data-flow-route-active={active?"true":undefined}>
            <polyline points={e.points.map(p=>p.x+","+p.y).join(" ")} fill="none" stroke={color}
              strokeOpacity={active?1:.45} strokeWidth={active?3:1.5} strokeLinejoin="round"/>
            {arrow?<polygon points={arrow} fill={color}/>:null}
          </g>;
        })}
        {layout.nodes.map(node=>{
          const actor=detail.actors.find(a=>a.nodeId===node.id)!;
          const r=node.rect,cx=r.x+r.width/2;
          const color=palette[actor.tone];
          const asset=diagram.artworkPresentation?.nodes.find(a=>a.nodeId===node.id);
          const glyphSize=Math.min(r.height*.24,r.width*.21);
          return <g key={node.id} data-flow-actor={node.id}>
            <rect {...r} rx={Math.min(12,r.width*.05)} fill={background} stroke={color} strokeWidth="2"/>
            {asset?<g transform={`translate(${r.x+r.width*.11} ${r.y+r.height*.12})`} data-architecture-artwork={asset.assetId}>
              <StandardArchitectureArtwork assetId={asset.assetId} kind={node.kind} size={Math.min(r.width*.14,r.height*.19)}/>
            </g>:null}
            {label(cx,r.y+r.height*.14,actor.role,r.height*.12,r.width*.72,color)}
            <DiagramObjectGlyph kind={node.kind} x={cx-glyphSize/2} y={r.y+r.height*.19} size={glyphSize} color={color}/>
            {label(cx,r.y+r.height*.53,node.label,r.height*.13,r.width*.90)}
            {detail.tokens.map((t,i)=>state.locations.get(t.id)===node.id?tile(t.id,slot(r,i)):null)}
          </g>;
        })}
        {state.movements.map(m=>{
          const i=detail.tokens.findIndex(t=>t.id===m.id);
          const edge=layout.edges.find(e=>e.from===m.from&&e.to===m.to)!;
          return tile(m.id,pointAlongPolyline([slot(byId.get(m.from)!,i),...edge.points,slot(byId.get(m.to)!,i)],m.progress),true);
        })}
      </svg>
      {phase?label(w/2,portrait?1120:690,phase.summary,42,w-100,accent):null}
      {phase?label(w/2,portrait?1190:760,phase.note,31,w-100):null}
      {label(w/2,portrait?1260:835,windows?"Illustrative tokens and groups · not measured work or capacity":"Draft preview · measured motion pending",25,w-100)}
    </svg>
  </div>;
}
