// Exercise the actual journal, stage completion and eye-setting code in isolation.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../test/garden/index.html'), 'utf8');
function fn(name, required = true) {
  const match = source.match(new RegExp('^function ' + name + '\\([^\\n]*$', 'm'));
  if (!match && required) throw Error('Garden function missing: ' + name);
  return match?.[0] || '';
}
function driver(shared = new Map(), save = false) {
  const nodes = {};
  const context = {
    document,
    window: {localStorage: {getItem:k=>shared.get(k)??null,setItem:(k,v)=>shared.set(k,String(v)),removeItem:k=>shared.delete(k)}},
    $: id => nodes[id] ||= document.createElement(id === 'historyBody' ? 'tbody' : 'div'),
    HISTORY_KEY:'garden-journal-v1',HISTORY_OPT:'garden-journal-opt-v1',
    saveHistory:save,localRows:[],history:[],visitBests:new Map(),
    stage:1,xrActive:true,mode:'neutral',running:true,stageMs:1000,attempts:2,
    reverseReference:true,stageEyeMixed:false,timedRun:true,
    stageSummary:null,summaryMs:0,stageTick:null,challengeResult:null,backdropMenuOpen:false,
    now:()=>12345,draw:()=>{},backdropMenuUpdate:()=>{},
    settings:{red:'r',other:'g',lens:'default'},
  };
  vm.createContext(context);
  vm.runInContext([
    ...['setReverseReference','timeLabel','challengeKey','storage','validRow','loadHistory','persistHistory','pointsFor','renderHistory','finishStage'].map(name=>fn(name)),
    ...['journalBestEligible','journalTimeLabel'].map(name=>fn(name,false)),
    'globalThis.driver={setReverseReference,loadHistory,finishStage};'
  ].join('\n'),context);
  const d=context.driver;
  const finish=({ms=1000,mixed=false,untimed=false,display='stereo'}={})=>{
    context.xrActive=display==='stereo';context.mode=display==='stereo'?'neutral':display;
    context.stageMs=ms;context.attempts=2;context.timedRun=!untimed;context.stageEyeMixed=false;
    if (mixed) d.setReverseReference(!context.reverseReference);
    context.attempts=5;d.finishStage();context.stage++;
  };
  const rowTexts=()=>Array.from(nodes.historyBody.children).map(tr=>tr.textContent);
  return {finish,load:d.loadHistory,context,shared,best:()=>nodes.bestTotal?.textContent,rows:rowTexts,total:()=>nodes.stageTotal?.textContent,seedTotal:()=>nodes.seedTotal?.textContent};
}
const row=(display,time,fields={})=>({stage:1,display,matches:5,attempts:5,time,...fields});
describe('Garden journal best eligibility',()=>{
  test('mixed timed stage remains visible but cannot become overall or visit best',()=>{
    const d=driver();
    d.finish({ms:9000});
    expect(d.best()).toBe('0:09');
    d.finish({ms:1000,mixed:true});
    expect(d.best()).toBe('0:09');
    expect(d.context.challengeResult.best).toBe(false);
    expect(d.rows()[0]).toMatch(/0:01.*mixed eyes/i);
    expect(d.total()).toBe('2');expect(d.seedTotal()).toBe('10');
  });
  test('save and reload preserve explicit eligibility and valid elapsed times',()=>{
    const d=driver(new Map(),true);
    d.finish({ms:1000,mixed:true});
    expect(d.best()).toBe('—');
    d.finish({ms:7000});
    expect(d.best()).toBe('0:07');
    const saved=JSON.parse(d.shared.get('garden-journal-v1'));
    expect(saved.map(r=>r.bestEligible)).toEqual([false,true]);
    expect(saved.map(r=>r.time)).toEqual([1000,7000]);
    const reload=driver(d.shared);reload.load();
    expect(reload.best()).toBe('0:07');
    expect(reload.rows()[1]).toMatch(/0:01.*mixed eyes/i);
  });
  test('legacy stereo rows remain visible but cannot set a verified best; non-stereo legacy preserved',()=>{
    const shared=new Map([['garden-journal-opt-v1','1'],['garden-journal-v1',JSON.stringify([
      row('stereo',1000),row('rg',6000),row('stereo',2000,{bestEligible:false}),
      row('stereo',4000,{bestEligible:true}),row('neutral',500,{bestEligible:'true'})
    ])]]);
    const d=driver(shared);d.load();
    expect(d.best()).toBe('0:04');
    expect(d.total()).toBe('5');
    expect(d.rows().some(t=>/0:01.*eligibility unknown/i.test(t))).toBe(true);
    expect(d.rows().some(t=>/0:06/.test(t)&&!t.includes('eligibility unknown'))).toBe(true);
    expect(d.rows().some(t=>/0:00.*eligibility unknown/i.test(t))).toBe(true);
    expect(JSON.parse(shared.get('garden-journal-v1'))).toHaveLength(5);
  });
  test('pre-stage toggle is eligible and untimed rows never contribute a record',()=>{
    const d=driver();
    d.context.attempts=0;d.context.stageMs=0;
    vm.runInContext('setReverseReference(false)',d.context);
    expect(d.context.stageEyeMixed).toBe(false);
    d.context.attempts=5;d.context.stageMs=3000;
    vm.runInContext('finishStage()',d.context);
    expect(d.best()).toBe('0:03');
    d.finish({ms:100,untimed:true});
    expect(d.best()).toBe('0:03');
    expect(d.rows()[0]).toMatch(/Untimed/);
  });
});
