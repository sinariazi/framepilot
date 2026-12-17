import type {
  ObjectDiagramProps, CommitRedeliveryDetail, Theme, VideoFormat,
} from "@framepilot/schemas";
import { StandardArchitectureArtwork } from "./StandardArchitectureArtwork.tsx";
import { IllustrativeStateSequence, type SequenceRow } from "./IllustrativeStateSequence.tsx";
import { themeTokens } from "./layout.ts";

type Window = { startFrame: number; endFrame: number };
type Timing = { commit: Window; crash: Window; redelivery: Window; duplicates: Window };
export function commitRedeliveryStage(timing: Timing | undefined, frame: number) {
  if (!timing) return -1;
  if (frame >= timing.duplicates.startFrame) return 3;
  if (frame >= timing.redelivery.startFrame) return 2;
  if (frame >= timing.crash.startFrame) return 1;
  if (frame >= timing.commit.startFrame) return 0;
  return -1;
}
const green="#6FD19A", amber="#F2BB65", red="#F07888", muted="#9BAAB5", panel="#19232C";
const steps=["1 · Commit","2 · Crash","3 · Possible retry","4 · Handle duplicate"];

export function CommitRedeliveryVisual({diagram,detail,theme,format,frame,timing}:{
  diagram:ObjectDiagramProps;
  detail:CommitRedeliveryDetail;
  theme:Theme;
  format:VideoFormat;
  frame:number;
  timing?:Timing;
}) {
  const {background,foreground,accent,fontFamily}=themeTokens(theme);
  const portrait=format.height>format.width;
  const w=portrait?900:1600, h=portrait?1320:900;
  const active=commitRedeliveryStage(timing,frame);
  const label=(x:number,y:number,text:string,size:number,max:number,color=foreground)=>
    <text x={x} y={y} textAnchor="middle" fill={color} fontFamily={fontFamily}
      fontWeight="600" fontSize={Math.min(size,max/Math.max(1,text.length)/.60)}>{text}</text>;
  const makeRow=(id:string,cells:SequenceRow["cells"]):SequenceRow=>{
    const node=diagram.nodes.find(n=>n.id===id)!;
    const asset=diagram.artworkPresentation?.nodes.find(a=>a.nodeId===id);
    return {id,label:node.label,cells,badge:asset?<g data-architecture-artwork={asset.assetId}>
      <StandardArchitectureArtwork assetId={asset.assetId} kind={node.kind} size={34}/>
    </g>:undefined};
  };
  const rows=[
    makeRow(detail.brokerId,[
      {text:"ACK pending",color:amber},{text:"ACK not received",color:amber},
      {text:"May redeliver",color:amber},{text:"Same logical message",color:amber}]),
    makeRow(detail.workerId,[
      {text:"Transaction succeeds",color:green},{text:"Crashed before ACK",color:red},
      {text:"Possible new attempt",color:amber},{text:"Tolerate duplicates",color:accent}]),
    makeRow(detail.databaseId,[
      {text:"Result committed",color:green},{text:"Result still committed",color:green},
      {text:"Result still committed",color:green},{text:"Avoid repeated effects",color:accent}]),
  ];
  const summary=active<0?"A commit and an acknowledgement are separate outcomes.":
    ["The business transaction succeeds.",
     "The worker crashes before acknowledging.",
     "The broker may deliver the same message again.",
     "A durable result does not guarantee removal from the queue."][active]!;
  return <div style={{position:"absolute",inset:0,background}}>
    <svg viewBox={`0 0 ${w} ${h}`} style={{width:"100%",height:"100%"}} role="img"
      aria-label={diagram.title} data-conceptual-composition="commit-redelivery-v1" data-commit-stage={active}>
      {label(w/2,65,diagram.title,58,w-100)}
      {label(w/2,139,"Broker → Worker ↔ Database",40,w-100,muted)}
      {label(w/2,212,summary,40,w-100,active===1?red:active===0?green:accent)}
      <IllustrativeStateSequence rows={rows} steps={steps} active={active} portrait={portrait}
        ink={foreground} muted={muted} panel={panel} fontFamily={fontFamily}/>
      {label(w/2,portrait?1020:746,active>=2?"Redelivery is possible, not guaranteed.":"Database commit ≠ message acknowledgement",34,w-100)}
      {label(w/2,portrait?1120:815,timing?"Illustrative sequence · not measured transaction data":"Draft preview · measured motion pending",25,w-100,muted)}
    </svg>
  </div>;
}
