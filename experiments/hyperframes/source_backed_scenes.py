#!/usr/bin/env python3
"""Source-backed diagram compiler. Objects are registry assets, never drawings.

Private review only. Diagrams/labels/routes and illustrative data are authored
structure; every visible technology symbol resolves to a staged source asset.
"""
import html
import json
import re

from aws_plan_preview import LABELS
from render_adapter import require

CONCEPTS = {"generic:client", "kubernetes:pod", "kubernetes:service"}
POSITIONS = {"left": (240, 460), "center": (960, 460),
             "right": (1680, 460), "upper": (1680, 300), "lower": (1680, 650)}


def item(identifier, concept, position, label, detail):
    return {"id": identifier, "concept": concept, "position": position,
            "label": label, "detail": detail}


CLIENT = item("client", "generic:client", "left", "Client", "Read-only stock check")
SERVICE = item("service", "kubernetes:service", "center", "Service", "10.96.0.10")
OLD = item("old", "kubernetes:pod", "upper", "Pod A", "10.0.0.12")
NEW = item("new", "kubernetes:pod", "lower", "Pod B", "10.0.0.27")
SINGLE = item("old", "kubernetes:pod", "right", "Pod A", "10.0.0.12")
REPLACEMENT = item("new", "kubernetes:pod", "right", "Pod B", "10.0.0.27")
OLD_CENTER = item("old", "kubernetes:pod", "center", "Pod A", "10.0.0.12")


def scene(title, nodes, before, after, status_before, status_after, *, mode="graph",
          initial_route=(), final_route=(), inactive=(), show=(), data=None):
    return {"title": title, "mode": mode, "nodes": nodes, "before": before, "after": after,
            "statusBefore": status_before, "statusAfter": status_after,
            "initialRoute": list(initial_route), "finalRoute": list(final_route),
            "inactive": list(inactive), "show": list(show), "data": data}


# Exact pilot shot roster. The compiler below is independent of shot numbers.
# All addresses and results are explicitly illustrative, not live observations.
SCENES = (
    scene("A request disappears", [CLIENT,SINGLE], [("client","old")], [("client","old")],
          "Stock check request", "Connection failed", initial_route=("client","old"), inactive=("old",)),
    scene("A Pod can be replaced", [OLD_CENTER,REPLACEMENT], [], [],
          "Original Pod address", "Replacement has a different address", inactive=("old",),show=("new",)),
    scene("Why Kubernetes Services exist", [CLIENT,SERVICE,OLD,NEW],
          [("client","service"),("service","old")],[("client","service"),("service","new")],
          "Changing backends", "A stable destination", final_route=("client","service","new"), inactive=("old",)),
    scene("Direct Pod addressing", [CLIENT,SINGLE], [("client","old")],[("client","old")],
          "Client uses Pod IP", "Old address may stop working",initial_route=("client","old"),inactive=("old",)),
    scene("Stale addresses", [CLIENT,OLD,NEW], [("client","old")],[("client","old")],
          "Client caches one backend address", "New Pod has a different IP",inactive=("old",),show=("new",)),
    scene("Stable identity", [CLIENT,SERVICE,OLD,NEW], [("client","service"),("service","old")],
          [("client","service"),("service","new")],"Backend identity can change","Service address stays stable",
          inactive=("old",),final_route=("client","service","new")),
    scene("ClusterIP Service", [CLIENT,SERVICE,OLD,NEW], [("client","service"),("service","old")],
          [("client","service"),("service","new")],"One virtual address","Same Service IP, different backend",
          inactive=("old",),final_route=("client","service","new")),
    scene("EndpointSlice conditions", [OLD,NEW], [], [],
          "Illustrative endpoint records","One endpoint is no longer ready",mode="table",inactive=("old",),
          data=[["10.0.0.12","true","false"],["10.0.0.27","true","true"]]),
    scene("A network abstraction", [CLIENT,SERVICE,NEW], [("client","service"),("service","new")],
          [("client","service"),("service","new")],"Logical route, not a Service process","Traffic to eligible endpoint",
          final_route=("client","service","new")),
    scene("Routing updates take time", [CLIENT,SERVICE,OLD,NEW], [("client","service"),("service","old")],
          [("client","service"),("service","new")],"Endpoint membership changes","Routing can converge",
          inactive=("old",)),
    scene("Two separate requests", [CLIENT,SERVICE,OLD,NEW],[("client","service"),("service","old")],
          [("client","service"),("service","new")],"Request A fails","New request B reaches eligible Pod",
          initial_route=("client","service","old"),final_route=("client","service","new"),inactive=("old",)),
    scene("Application resilience", [CLIENT,SERVICE,OLD,NEW],[("client","service"),("service","old")],
          [("client","service"),("service","new")],"Read-only request fails","A separate safe retry may succeed",
          initial_route=("client","service","old"),final_route=("client","service","new"),inactive=("old",)),
    scene("Back to the stock check", [CLIENT,SERVICE,NEW],[("client","service"),("service","new")],
          [("client","service"),("service","new")],"Subsequent stock check","Example result: in stock",
          final_route=("client","service","new")),
    scene("A map, not a guarantee", [item("service","kubernetes:service","center","Stable address","Service"),item("new","kubernetes:pod","lower","Availability","Depends on healthy backends")], [], [],
          "Stable Service address","Availability still depends on backends",mode="comparison"),
    scene("A more stable destination", [CLIENT,SERVICE,OLD,NEW],[("client","service"),("service","old")],
          [("client","service"),("service","new")],"One Service, changing backends","Clients keep the stable destination",
          inactive=("old",),final_route=("client","service","new")),
)


def validate_scene(value, available):
    require(type(value) is dict and set(value)=={"title","mode","nodes","before","after","statusBefore",
            "statusAfter","initialRoute","finalRoute","inactive","show","data"},"Invalid scene schema")
    require(value["mode"] in ("graph","table","comparison"),"Unknown scene mode")
    require(type(value["nodes"]) is list and 1<=len(value["nodes"])<=6,"Invalid object count")
    ids={}
    positions=set()
    for node in value["nodes"]:
        require(type(node) is dict and set(node)=={"id","concept","position","label","detail"},"Invalid object")
        identifier=node["id"]
        require(type(identifier) is str and re.fullmatch(r"[a-z][a-z0-9_]{0,23}",identifier)
                and identifier not in ids,"Invalid object ID")
        require(node["concept"] in LABELS and node["concept"] in available,
                "Missing source-backed object: "+str(node["concept"]))
        require(node["position"] in POSITIONS and node["position"] not in positions,"Invalid or duplicate position")
        positions.add(node["position"])
        ids[identifier]=node
        for key in ("label","detail"):
            require(type(node[key]) is str and 0<len(node[key])<=80,"Invalid object text")
    for key in ("title","statusBefore","statusAfter"):
        require(type(value[key]) is str and 0<len(value[key])<=100,"Invalid scene text")
    for key in ("before","after"):
        require(type(value[key]) is list and len(value[key])<=10,"Invalid relationship roster")
        pairs=set()
        for edge in value[key]:
            require(type(edge) in (tuple,list) and len(edge)==2 and all(x in ids for x in edge)
                    and edge[0]!=edge[1] and tuple(edge) not in pairs,"Invalid relationship")
            pairs.add(tuple(edge))
    for key,edges in (("initialRoute","before"),("finalRoute","after")):
        path=value[key]
        require(type(path) is list and len(path)<=6 and all(x in ids for x in path),"Unknown route object")
        require(not path or len(path)>=2,"Invalid route")
        require(all((a,b) in [tuple(e) for e in value[edges]] for a,b in zip(path,path[1:])),
                "Packet route is not a displayed relationship")
    for key in ("inactive","show"):
        require(type(value[key]) is list and len(set(value[key]))==len(value[key])
                and all(x in ids for x in value[key]),"Invalid object state change")
    require(not set(value["inactive"]) & set(value["show"]),"Conflicting object states")
    if value["mode"]=="table":
        require(type(value["data"]) is list and 1<=len(value["data"])<=6
                and all(type(row) is list and len(row)==3 and type(row[0]) is str
                        and row[1] in ("true","false") and row[2] in ("true","false")
                        for row in value["data"]),"Invalid illustrative endpoint data")
    else:
        require(value["data"] is None,"Unexpected table data")
    if value["mode"]=="comparison":
        require(len(value["nodes"])==2,"Comparison requires exactly two sourced objects")
    return value


def esc(value):
    return html.escape(value,quote=True)


def icon(node):
    # The concept has passed registry resolution; the filename is compiler-owned.
    return f'./icons/{node["concept"].replace(":", "-")}.svg'


def edge_points(nodes,edge):
    # Cut the line at the edges of the object cards, not through the artwork.
    a,b=(POSITIONS[nodes[x]["position"]] for x in edge)
    dx,dy=b[0]-a[0],b[1]-a[1]
    require(dx or dy,"Coincident graph nodes")
    ratio=min(150/abs(dx) if dx else float("inf"),108/abs(dy) if dy else float("inf"))
    return (a[0]+dx*ratio,a[1]+dy*ratio,b[0]-dx*ratio,b[1]-dy*ratio)


def graph(scene_value,index):
    nodes={n["id"]:n for n in scene_value["nodes"]}
    lines=[]
    for phase in ("before","after"):
        for edge in scene_value[phase]:
            x,y,X,Y=edge_points(nodes,edge)
            failed=" failed-edge" if phase=="after" and edge[1] in scene_value["inactive"] else ""
            lines.append(f'<path class="edge {phase}-edge{failed}" d="M{x} {y} L{X} {Y}" marker-end="url(#arrow-{index})"/>')
    cards=[]
    for n in nodes.values():
        x,y=POSITIONS[n["position"]]
        hidden=" initially-hidden" if n["id"] in scene_value["show"] else ""
        cards.append(f'<div class="object{hidden}" id="s{index}-{n["id"]}" style="left:{x-150}px;top:{y-108}px">'
                     f'<div class="symbol" style="background-image:url({icon(n)})"></div>'
                     f'<div class="object-label">{esc(n["label"])}</div><div class="detail">{esc(n["detail"])}</div></div>')
    return (f'<svg class="routes" viewBox="0 0 1920 1080"><defs><marker id="arrow-{index}" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0 0 L8 3 L0 6Z" fill="#287d91"/></marker></defs>'
            +"".join(lines)+"</svg>"+"".join(cards)
            +'<div class="packet packet-a">A</div><div class="packet packet-b">B</div>')


def table(value,index):
    rows=[]
    for i,(address,before,after) in enumerate(value["data"]):
        rows.append(f'<tr><td>{esc(address)}</td><td id="s{index}-condition-{i}">{esc(before)}</td></tr>')
    pod=value["nodes"][0]
    return (f'<div class="table-wrap"><div class="table-heading"><div class="symbol" style="background-image:url({icon(pod)})"></div>'
            '<div>Endpoint addresses and readiness<br><small>Simplified example of EndpointSlice data</small></div></div>'
            '<table><thead><tr><th>Endpoint address</th><th>conditions.ready</th></tr></thead><tbody>'
            +"".join(rows)+"</tbody></table></div>")


def comparison(value,index):
    cards=[]
    for n in value["nodes"]:
        cards.append(f'<div class="comparison-card"><div class="symbol" style="background-image:url({icon(n)})"></div>'
                     f'<strong>{esc(n["label"])}</strong><span>{esc(n["detail"])}</span></div>')
    return '<div class="compare"> '+cards[0]+'<div class="neq">≠</div>'+cards[1]+'</div>'


def composition(spec, scenes, shots, cues, available):
    require(len(scenes)==len(shots)==3 and len(cues)==6,"Invalid chapter roster")
    for value in scenes:
        validate_scene(value,available)
    sections=[]
    data=[]
    for i,(value,timing) in enumerate(zip(scenes,shots)):
        require(0<=timing["start"]<timing["cue"]<timing["end"]<=spec.seconds,"Invalid scene timing")
        body={"graph":graph,"table":table,"comparison":comparison}[value["mode"]](value,i)
        sections.append(f'<section class="scene" id="scene-{i}"><div class="kicker">SYSTEMS OF TOMORROW · KUBERNETES</div>'
                        f'<h1>{esc(value["title"])}</h1>{body}<div class="state" id="state-{i}">{esc(value["statusBefore"])}</div>'
                        '<div class="example">Illustrative architecture and addresses · not live cluster telemetry</div></section>')
        nodes={n["id"]:n for n in value["nodes"]}
        data.append({"timing":timing,"mode":value["mode"],"status":value["statusAfter"],
                     "inactive":value["inactive"],"show":value["show"],
                     "initial": [edge_points(nodes,(a,b)) for a,b in zip(value["initialRoute"],value["initialRoute"][1:])],
                     "final": [edge_points(nodes,(a,b)) for a,b in zip(value["finalRoute"],value["finalRoute"][1:])],
                     "delay":value["statusBefore"]=="Endpoint membership changes",
                     "conditions":[r[2] for r in value["data"]] if value["data"] else []})
    # Serialize only data. Escape '<' to prevent closing the fixed script tag.
    script_data=json.dumps(data,ensure_ascii=True).replace("<","\\u003c")
    cue_data=json.dumps([{"start":c["startFrame"]/30,"end":c["endFrame"]/30} for c in cues])
    subs="".join(f'<div class="subtitle" id="sub-{i}">{esc(c["caption"])}</div>' for i,c in enumerate(cues))
    return """<!doctype html><html lang="en"><head><meta charset="utf-8"><script src="./gsap.min.js"></script><style>
*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif;background:#f4f7fa;color:#172d40}
#root{position:relative;width:1920px;height:1080px;overflow:hidden;background:#f4f7fa}
.scene{position:absolute;inset:0;opacity:0;overflow:hidden}#scene-0{opacity:1}
.kicker{position:absolute;left:100px;top:48px;font-size:26px;letter-spacing:4px;color:#287d91;font-weight:bold}
h1{position:absolute;left:100px;top:96px;margin:0;font-size:64px;letter-spacing:-1px}
.routes{position:absolute;inset:0;width:1920px;height:1080px;pointer-events:none}
.edge{fill:none;stroke:#287d91;stroke-width:6}.after-edge{opacity:0}.failed-edge{stroke:#a14d37;stroke-dasharray:12 9}
.object{position:absolute;width:300px;height:216px;background:white;border:2px solid #c0d0dc;border-radius:22px;text-align:center;padding:12px;box-shadow:0 12px 30px #19334a16}
.symbol{width:106px;height:106px;margin:0 auto 8px;background-size:contain;background-position:center;background-repeat:no-repeat}
.object-label{font-size:30px;font-weight:bold;line-height:1.2}.detail{font-size:23px;margin-top:8px;color:#37546c}
.initially-hidden{opacity:0}.packet{position:absolute;width:42px;height:42px;border-radius:50%;background:#116b7c;color:white;text-align:center;line-height:42px;font-size:25px;font-weight:bold;opacity:0;left:-21px;top:-21px}
.packet-a{background:#a14d37}.state{position:absolute;left:100px;right:100px;top:808px;text-align:center;font-size:39px;font-weight:bold;color:#17576b}
.example{position:absolute;left:100px;right:100px;top:865px;text-align:center;font-size:20px;color:#546a7c}
.subtitle{position:absolute;left:160px;right:160px;bottom:32px;text-align:center;background:#142b40;color:white;border-radius:14px;padding:18px 30px;font-size:37px;line-height:1.18;font-weight:600;opacity:0}
.table-wrap{position:absolute;left:300px;top:240px;width:1320px;padding:35px;background:white;border:2px solid #c0d0dc;border-radius:22px}
.table-heading{display:flex;align-items:center;gap:28px;font-size:38px;font-weight:bold;margin-bottom:25px}.table-heading .symbol{margin:0}.table-heading small{font-size:25px;color:#546a7c;font-weight:normal}
table{width:100%;border-collapse:collapse;font-size:36px}th,td{text-align:left;padding:26px 36px;border-bottom:2px solid #d5e0e9}th{background:#e7eef5;font-size:30px}
.compare{position:absolute;left:340px;top:290px;width:1240px;display:flex;align-items:center;justify-content:space-between}
.comparison-card{width:450px;background:white;border:2px solid #c0d0dc;border-radius:24px;padding:48px;text-align:center;font-size:40px}.comparison-card span{display:block;color:#546a7c;font-size:30px;margin-top:16px}.comparison-card .symbol{width:180px;height:180px}
.neq{font-size:110px;font-weight:bold;color:#a14d37}
</style></head><body>"""+f'<main id="root" data-composition-id="main" data-start="0" data-duration="{spec.seconds}" data-width="1920" data-height="1080">'+"".join(sections)+subs+"</main><script>\nconst scenes="+script_data+";\nconst cues="+cue_data+""";
const tl=gsap.timeline({paused:true});
function packet(selector,segments,start,duration){
 if(!segments.length)return;
 const step=duration/segments.length;
 segments.forEach((p,j)=>{
   tl.set(selector,{x:p[0],y:p[1],opacity:1},start+j*step);
   tl.to(selector,{x:p[2],y:p[3],duration:step,ease:"none"},start+j*step);
 });
 tl.set(selector,{opacity:0},start+duration);
}
scenes.forEach((d,i)=>{
 const s=d.timing,p="#scene-"+i+" ";
 if(i){tl.set("#scene-"+(i-1),{opacity:0},s.start);tl.set("#scene-"+i,{opacity:1},s.start);}
 const start=s.start+.15;
 const reveal=d.delay?s.cue+Math.min(1.8,(s.end-s.cue)/2):s.cue;
 if(d.initial.length&&s.cue>start)packet(p+".packet-a",d.initial,start,Math.min(1.7,(s.cue-start)*.8));
 tl.set("#state-"+i,{textContent:d.status},reveal);
 if(d.mode==="graph"){
   const oldEdges=document.querySelectorAll(p+".before-edge");
   const newEdges=document.querySelectorAll(p+".after-edge");
   if(oldEdges.length)tl.set(oldEdges,{opacity:0},reveal);
   if(newEdges.length)tl.set(newEdges,{opacity:1},reveal);
   d.inactive.forEach(id=>tl.to("#s"+i+"-"+id,{opacity:.42,duration:.3},s.cue));
   d.show.forEach(id=>tl.to("#s"+i+"-"+id,{opacity:1,duration:.3},s.cue));
   if(d.final.length&&s.end>reveal+.15)packet(p+".packet-b",d.final,reveal+.15,Math.min(2,(s.end-reveal-.15)*.85));
 }
 if(d.mode==="table")d.conditions.forEach((value,j)=>tl.set("#s"+i+"-condition-"+j,{textContent:value,color:value==="false"?"#a14d37":"#17576b"},s.cue));
});
cues.forEach((c,i)=>{tl.set("#sub-"+i,{opacity:1},c.start);tl.set("#sub-"+i,{opacity:0},c.end);});
window.__timelines=window.__timelines||{};window.__timelines.main=tl;
</script></body></html>"""
