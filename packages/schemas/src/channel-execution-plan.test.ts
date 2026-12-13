import { describe, expect, it } from "vitest";
import { ChannelExecutionPlanV1Schema, compileChannelExecutionPlanV1, compileExecutionTimeline, type ChannelExecutionPlanV1 } from "./channel-execution-plan.ts";
import { semanticSource } from "./channel-semantic-plan.fixture.ts";

function fixture(mode: "sync" | "async" = "async") {
  const source = structuredClone(semanticSource);
  const c = source.captions;
  const plan: ChannelExecutionPlanV1 = {
    version:1,kind:"channel-execution",title:"Illustrative request handling",
    actors:[
      {id:"client",label:"Client",kind:"client"},
      {id:"service",label:"API",kind:"service"},
      ...(mode==="async"?[
        {id:"queue",label:"Queue",kind:"queue" as const},
        {id:"worker",label:"Worker",kind:"worker" as const},
      ]:[{id:"dependency",label:"Dependency",kind:"dependency" as const}]),
    ],
    routes:[
      {from:"client",to:"service"},{from:"service",to:"client"},
      ...(mode==="async"?[{from:"service",to:"queue"},{from:"queue",to:"worker"}]:[{from:"service",to:"dependency"}]),
    ],
    requests:[{id:"a",label:"Request A",mode,client:"client",service:"service",
      target:mode==="async"?"worker":"dependency",queue:mode==="async"?"queue":null}],
    operations:[
      {id:"receive",actor:"service",text:"receive(request)"},
      {id:"dispatch",actor:"service",text:mode==="async"?"enqueue(job)":"await dependency()"},
      {id:"reply",actor:"service",text:mode==="async"?"return accepted":"return result"},
      {id:"process",actor:mode==="async"?"worker":"service",text:"process(job)"},
    ],
    events:[
      {request:"a",action:"send",operation:null,captionId:c[0]!.id},
      {request:"a",action:"accept",operation:"receive",captionId:c[0]!.id},
      {request:"a",action:mode==="async"?"enqueue":"call",operation:"dispatch",captionId:c[1]!.id},
      {request:"a",action:mode==="async"?"acknowledge":"wait",operation:mode==="async"?"reply":"dispatch",captionId:c[2]!.id},
      ...(mode==="async"?[{request:"a",action:"start-work" as const,operation:"process",captionId:c[3]!.id}]:[]),
      {request:"a",action:"complete",operation:"process",captionId:c[4]!.id},
      ...(mode==="sync"?[{request:"a",action:"reply" as const,operation:"reply",captionId:c[5]!.id}]:[]),
    ],
  };
  return {source,plan};
}
const compile = ({source,plan}=fixture())=>compileChannelExecutionPlanV1(source,plan);

describe("caption-anchored channel execution",()=>{
  it("acknowledges only after transfer arrival, then completes independent background work",()=>{
    const result=compile();
    const [send,accept,enqueue,ack,start,complete]=result.events;
    expect(result.at(send!.frame).items[0]).toMatchObject({client:"incoming",work:"not-started"});
    expect(result.at(accept!.frame).items[0]).toMatchObject({client:"pending",work:"accepted"});
    expect(result.at(enqueue!.frame).counts.queued).toBe(0);
    expect(result.at(enqueue!.endFrame-1).counts.queued).toBe(1);
    expect(result.at(ack!.frame).items[0]).toMatchObject({client:"pending",work:"queued"});
    const accepted=result.at(ack!.endFrame-1);
    expect(accepted.items[0]).toMatchObject({client:"acknowledged",work:"queued"});
    expect(accepted.activeOperations).toContain("reply");
    expect(result.at(start!.endFrame-1).items[0]).toMatchObject({client:"acknowledged",work:"running"});
    expect(result.at(complete!.frame).items[0]).toMatchObject({client:"acknowledged",work:"completed"});
    expect(result.at(complete!.frame).items[0]!.elapsedFrames).toBe(accepted.items[0]!.elapsedFrames);
    expect(result.at(complete!.frame).counts.completed).toBe(1);
  });

  it("keeps a synchronous client waiting until an explicit completed result arrives",()=>{
    const result=compile(fixture("sync"));
    const wait=result.events.find(e=>e.action==="wait")!;
    const reply=result.events.find(e=>e.action==="reply")!;
    expect(result.at(wait.endFrame-1).items[0]).toMatchObject({client:"pending",work:"waiting"});
    expect(result.at(wait.endFrame-1).activeOperations).toContain("dispatch");
    expect(result.at(reply.frame).items[0]).toMatchObject({client:"pending",work:"completed"});
    expect(result.at(reply.endFrame-1).items[0]).toMatchObject({client:"succeeded",work:"completed"});
  });

  it("distinguishes timeout, explicit work failure and client failure without changing acknowledged clients",()=>{
    const f=fixture("async");
    f.plan.events[5]!.action="fail-work";
    const failed=compile(f).at(f.source.durationInFrames-1);
    expect(failed.items[0]).toMatchObject({client:"acknowledged",work:"failed"});
    const sync=fixture("sync");
    sync.plan.events[4]!.action="fail-work";
    sync.plan.events[5]!.action="fail-request";
    expect(compile(sync).at(sync.source.durationInFrames-1).items[0]).toMatchObject({client:"failed",work:"failed"});
    const timeout=fixture("sync");
    timeout.plan.events=timeout.plan.events.slice(0,4);
    timeout.plan.events.push({request:"a",action:"timeout",operation:null,captionId:timeout.source.captions[4]!.id});
    expect(compile(timeout).at(timeout.source.durationInFrames-1).items[0]).toMatchObject({client:"timed-out",work:"waiting"});
  });

  it("conserves concurrent work and is independent of seek order and returned data mutation",()=>{
    const f=fixture();
    f.plan.requests.push({...f.plan.requests[0]!,id:"b",label:"Request B"});
    f.plan.events = f.plan.events.flatMap(e=>[e,{...e,request:"b"}]);
    const original=structuredClone(f);
    const result=compile(f);
    for(let frame=0;frame<f.source.durationInFrames;frame++){
      const s=result.at(frame);
      const {acknowledged,...work}=s.counts;
      expect(Object.values(work).reduce((a,b)=>a+b,0)).toBe(2);
      expect(acknowledged).toBeLessThanOrEqual(2);
      for(const transfer of s.transfers) expect(transfer.progress).toBeGreaterThanOrEqual(0);
    }
    const at=result.events.find(e=>e.action==="start-work")!.endFrame-1;
    const before=result.at(at);
    result.at(f.source.durationInFrames-1);
    result.at(0);
    result.graph.actors[0]!.label="Changed";
    result.at(at).items[0]!.label="Changed";
    expect(result.at(at)).toEqual(before);
    expect(f).toEqual(original);
  });

  it("rejects unbound identities, impossible outcomes, missing routes and authored frame coordinates",()=>{
    const invalid=fixture();
    invalid.plan.events[2]!.captionId="missing";
    expect(()=>compile(invalid)).toThrow(/caption/);
    const premature=fixture();
    premature.plan.events[2]!.action="acknowledge";
    premature.plan.events[2]!.operation=null;
    expect(()=>compile(premature)).toThrow(/Impossible/);
    const duplicate=fixture();
    duplicate.plan.events.push({...duplicate.plan.events.at(-1)!});
    expect(()=>compile(duplicate)).toThrow(/Impossible/);
    const missing=fixture();
    missing.plan.routes=missing.plan.routes.filter(r=>r.to!=="queue");
    expect(()=>compile(missing)).toThrow(/route/);
    const operation=fixture();
    operation.plan.events[2]!.operation="process";
    expect(()=>compile(operation)).toThrow(/participant/);
    const raw=fixture();
    expect(ChannelExecutionPlanV1Schema.safeParse({...raw.plan,events:raw.plan.events.map(e=>({...e,frame:1}))}).success).toBe(false);
    const wrong=fixture("sync");
    wrong.plan.requests[0]!.target="client";
    expect(()=>compile(wrong)).toThrow(/binding/);
    expect(()=>compile().at(-1)).toThrow(/frame/);
  });

  it("rejects overlapping transitions for the same request in legacy timeline input",()=>{
    const result=compile();
    const events=structuredClone(result.events);
    events[1]!.frame=events[0]!.endFrame-1;
    expect(()=>compileExecutionTimeline(result.graph,events,result.durationInFrames)).toThrow(/chronology/);
  });
});
