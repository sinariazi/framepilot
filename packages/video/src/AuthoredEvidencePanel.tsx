import type { EvidencePanel } from "@framepilot/schemas";
import { semanticPalette } from "./AuthoredStateSequenceVisual.tsx";

export function AuthoredEvidencePanel({panel,x,y,width,height,background,foreground,accent,fontFamily}:{
  panel:EvidencePanel;
  x:number;y:number;width:number;height:number;
  background:string;foreground:string;accent:string;fontFamily:string;
}) {
  const palette=semanticPalette(background,foreground,accent);
  const label=(px:number,py:number,value:string,size:number,max:number,color=foreground,align:"start"|"middle"="middle",mono=false)=>
    <text x={px} y={py} fill={color} fontFamily={mono?"monospace":fontFamily}
      fontWeight="600" textAnchor={align} xmlSpace={mono?"preserve":undefined}
      fontSize={Math.min(size,max/Math.max(1,value.length)/.65)}>{value}</text>;
  const left=x+32, span=width-64;
  if(panel.type==="code"){
    const rowH=Math.min(48,(height-60)/panel.lines.length);
    return <g data-evidence-type="code">
      {label(x+width/2,y+22,panel.language+" · display only",22,span,foreground)}
      {panel.lines.map((line,i)=>{
        const selected=panel.highlightLines.includes(i+1);
        const ry=y+35+i*rowH;
        return <g key={i} data-code-line={i+1} data-evidence-highlight={selected?"true":undefined}>
          <rect x={left} y={ry} width={span} height={rowH-3} rx="5"
            fill={selected?accent:foreground} fillOpacity={selected?.13:.035}
            stroke={selected?accent:"none"} strokeWidth="1.5"/>
          {label(left+24,ry+rowH*.68,String(i+1),22,30,foreground)}
          {label(left+52,ry+rowH*.68,line,28,span-70,selected?accent:foreground,"start",true)}
        </g>;
      })}
    </g>;
  }
  if(panel.type==="records"){
    const rowH=Math.min(58,(height-42)/(panel.rows.length+1));
    const colW=span/panel.columns.length;
    return <g data-evidence-type="records" data-record-provenance={panel.provenance.kind}>
      {panel.columns.map((column,i)=><g key={column}>{label(left+colW*(i+.5),y+rowH*.65,column,28,colW-18,accent)}</g>)}
      {panel.rows.map((row,i)=>{
        const ry=y+(i+1)*rowH;
        const selected=panel.highlightRows.includes(i+1);
        return <g key={i} data-record-row={i+1} data-evidence-highlight={selected?"true":undefined}>
          <rect x={left} y={ry} width={span} height={rowH-4} rx="5"
            fill={selected?accent:foreground} fillOpacity={selected?.13:.035}
            stroke={selected?accent:"none"} strokeWidth="1.5"/>
          {row.map((cell,j)=><g key={j}>{label(left+colW*(j+.5),ry+rowH*.66,cell,27,colW-18,foreground)}</g>)}
        </g>;
      })}
      {label(x+width/2,y+height-10,panel.provenance.kind==="illustrative"?
        "Illustrative records · not measured data":"Creator-provided, not independently verified · "+panel.provenance.source,21,span,foreground)}
    </g>;
  }
  const rowH=Math.min(140,height/panel.items.length);
  return <g data-evidence-type="metrics">
    {panel.items.map((item,i)=>{
      const ry=y+i*rowH;
      const color=palette[item.tone];
      const labelW=span*.36;
      return <g key={item.label} data-metric-label={item.label}>
        <rect x={left} y={ry} width={span} height={rowH-6} rx="9" stroke={color} strokeOpacity=".7"
          fill={color} fillOpacity=".06"/>
        {[{value:item.label,x:left+10,w:labelW-20,color,size:32},
          {value:item.meaning,x:left+labelW+10,w:span-labelW-20,color:foreground,size:30}].map((cell,j)=>
          <foreignObject key={j} x={cell.x} y={ry+6} width={cell.w} height={rowH-18}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"center",textAlign:"center",
              height:"100%",fontFamily,color:cell.color,fontWeight:600,lineHeight:1.15,
              fontSize:Math.min(cell.size,cell.w/Math.max(1,Math.ceil(cell.value.length/2))/.72,(rowH-18)/2.4),
              overflowWrap:"anywhere"}}>{cell.value}</div>
          </foreignObject>)}
      </g>;
    })}
  </g>;
}
