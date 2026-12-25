// Checks the pure logic in assets/app.js: lanes, overlaps, contact time and THMMY2 backup codes. Run with: node --test
// app.js is a classic script that touches the DOM as it loads, so the functions under test are lifted out of its source.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../assets/app.js',import.meta.url),'utf8');
const from=source.indexOf('function layoutEvents('),to=source.indexOf('let shownRows');
assert.ok(from>=0&&to>from,'layoutEvents…barLevel moved in assets/app.js');
const {layoutEvents,conflicts,contactMinutes,nowAndNext,nowMarks,checkParts,partnersOf,inTeachingPeriod,nextCard,barLevel,fillSemester}=new Function(source.slice(from,to)+';return {layoutEvents,conflicts,contactMinutes,nowAndNext,nowMarks,checkParts,partnersOf,inTeachingPeriod,nextCard,barLevel,fillSemester};')();

const event=(id,day,start,end)=>({id,day,start,end});

test('conflicts: overlapping meetings on the same day pair up',()=>{
 const a=event('a',0,540,660),b=event('b',0,600,720),c=event('c',1,540,660);
 assert.deepEqual(conflicts([a,b,c]),[[a,b]]);
});

test('conflicts: back-to-back meetings do not clash',()=>{
 assert.deepEqual(conflicts([event('a',0,540,660),event('b',0,660,780)]),[]);
});

test('conflicts: a meeting inside another clashes, and three-way overlaps give three pairs',()=>{
 assert.equal(conflicts([event('a',2,540,780),event('b',2,600,660)]).length,1);
 assert.equal(conflicts([event('a',2,540,780),event('b',2,600,660),event('c',2,630,700)]).length,3);
});

test('contactMinutes: overlapping time counts once, days add up',()=>{
 assert.equal(contactMinutes([event('a',0,540,660),event('b',0,600,720)]),180);
 assert.equal(contactMinutes([event('a',0,540,660),event('b',0,560,600)]),120);
 assert.equal(contactMinutes([event('a',0,540,660),event('b',4,540,660)]),240);
 assert.equal(contactMinutes([]),0);
});

test('layoutEvents: a lone meeting takes the full day width',()=>{
 const [a]=layoutEvents([event('a',0,540,660)]);
 assert.deepEqual([a.lane,a.lanes],[0,1]);
});

test('layoutEvents: overlapping meetings get separate lanes; a later one reuses a freed lane',()=>{
 const laid=Object.fromEntries(layoutEvents([event('a',0,540,660),event('b',0,600,720),event('c',0,660,780)]).map(e=>[e.id,e]));
 assert.deepEqual([laid.a.lane,laid.b.lane,laid.c.lane],[0,1,0]);
 assert.ok([laid.a,laid.b,laid.c].every(e=>e.lanes===2));
});

test('layoutEvents: separate clusters and days do not share lanes, and the input is not mutated',()=>{
 const input=[event('a',0,540,660),event('b',0,600,720),event('c',0,780,840),event('d',1,540,660)];
 const laid=Object.fromEntries(layoutEvents(input).map(e=>[e.id,e]));
 assert.equal(laid.c.lanes,1);
 assert.equal(laid.d.lanes,1);
 assert.ok(input.every(e=>!('lane' in e)));
});

test('fromAnyService: moves past failures, and reports a wrong page over an unreachable service',async()=>{
 const from=source.indexOf('async function fromAnyService('),to=source.indexOf('function preserveCatalog(');
 assert.ok(from>=0&&to>from,'fromAnyService moved in assets/app.js');
 const fromAnyService=new Function(source.slice(from,to)+';return fromAnyService;')();
 const tried=[];
 const found=await fromAnyService(['a','b','c'],async name=>{tried.push(name);if(name!=='b')throw new TypeError('network');return 'page';});
 assert.deepEqual(found,{service:'b',value:'page'});
 assert.deepEqual(tried,['a','b']);
 const failing=errors=>fromAnyService(errors.map((_,i)=>i),async i=>{throw errors[i];});
 await assert.rejects(failing([new TypeError('network'),new Error('SourceParser: bad page'),new Error('HTTP 429')]),/bad page/);
 await assert.rejects(failing([new Error('HTTP 429'),new TypeError('network')]),/HTTP 429/);
});

test('THMMY2 code: every choice survives encode and decode; a malformed code is refused',async()=>{
 const sourcesAt=source.indexOf('const SOURCES='),limitAt=source.indexOf('const TRANSFER_LIMIT'),decodeAt=source.indexOf('async function decodeTransfer');
 assert.ok(sourcesAt>=0&&limitAt>=0&&decodeAt>limitAt,'SOURCES or TRANSFER_LIMIT…decodeCompact moved in assets/app.js');
 const lift=source.slice(sourcesAt,source.indexOf('\n',sourcesAt))+source.slice(limitAt,decodeAt)+';return {encodeTransfer,decodeCompact};';
 const data=JSON.parse(readFileSync(new URL('../data/courses.json',import.meta.url),'utf8'));
 // Codes name a meeting by course, day and start, so use meetings that are alone in their slot.
 const unique=data.fall.events.filter(e=>data.fall.events.filter(o=>o.courseId===e.courseId&&o.day===e.day&&o.start===e.start).length===1);
 const [lab,skipped]=unique,other=data.catalog.find(c=>c.id!==lab.courseId).id;
 const state={season:'spring',selected:{fall:[lab.courseId],spring:[]},passed:[other],excluded:[skipped.id],labs:[lab.id],review:[other],creditTo:{[lab.courseId]:3},colors:{'semester-3':'#112233'},colorMode:'semester',entryYear:'new',studySemester:'5',passedComplete:true,provider:'direct'};
 const {encodeTransfer,decodeCompact}=new Function('state','data','themePreference',lift)(state,data,'dark');
 const decoded=decodeCompact(await encodeTransfer());
 assert.deepEqual(decoded.state,state);
 assert.equal(decoded.theme,'dark');
 assert.equal(decoded.dropped,0);
 assert.throws(()=>decodeCompact('THMMY2:f=1x'));
});

// 2026-11-09 is a Monday and 2026-11-14 a Saturday.
const monday=(h,m)=>new Date(2026,10,9,h,m),lesson=(id,day,start,end)=>({id,day,start,end,courseId:id,room:''});

test('nowAndNext: a meeting in progress is listed, the following one is next',()=>{
 const a=lesson('a',0,540,660),b=lesson('b',0,720,780),r=nowAndNext([b,a],monday(10,30));
 assert.deepEqual(r.now,[a]);assert.deepEqual(r.next,[b]);assert.equal(r.minutesToNext,90);
});

test('nowAndNext: two meetings at once are both in progress; the end minute is free',()=>{
 const a=lesson('a',0,540,660),b=lesson('b',0,600,720);
 assert.deepEqual(nowAndNext([a,b],monday(10,30)).now,[a,b]);
 assert.deepEqual(nowAndNext([a,b],monday(11,0)).now,[b]);
});

test('nowAndNext: between meetings only the next one today is returned',()=>{
 const a=lesson('a',0,540,600),b=lesson('b',0,780,840),c=lesson('c',1,600,660),r=nowAndNext([c,b,a],monday(12,0));
 assert.deepEqual(r.now,[]);assert.deepEqual(r.next,[b]);assert.equal(r.minutesToNext,60);
});

test('nowAndNext: nothing left today gives no next',()=>{
 const r=nowAndNext([lesson('a',0,540,600),lesson('c',1,600,660)],monday(18,0));
 assert.deepEqual(r,{now:[],next:[],minutesToNext:null});
});

test('nowAndNext: weekends have nothing in progress and no next',()=>{
 const r=nowAndNext([lesson('a',0,540,600)],new Date(2026,10,14,10,0));
 assert.deepEqual(r,{now:[],next:[],minutesToNext:null});
});

test('nowAndNext: every meeting starting at the earliest upcoming minute is next',()=>{
 const a=lesson('a',0,600,660),b=lesson('b',0,600,720),c=lesson('c',0,660,720),r=nowAndNext([c,b,a],monday(9,0));
 assert.deepEqual(r.next,[a,b]);assert.equal(r.minutesToNext,60);
});

test('inTeachingPeriod: fall runs September to January, spring February to June, summer is neither',()=>{
 assert.equal(inTeachingPeriod('fall',new Date(2026,9,15)),true);
 assert.equal(inTeachingPeriod('fall',new Date(2027,0,20)),true);
 assert.equal(inTeachingPeriod('fall',new Date(2026,2,10)),false);
 assert.equal(inTeachingPeriod('spring',new Date(2027,2,10)),true);
 assert.equal(inTeachingPeriod('spring',new Date(2026,9,15)),false);
 assert.equal(inTeachingPeriod('fall',new Date(2026,6,10)),false);
 assert.equal(inTeachingPeriod('spring',new Date(2026,6,10)),false);
});

test('nowMarks: every meeting in progress is "now" and the following one is "next"',()=>{
 const a=lesson('a',0,540,660),b=lesson('b',0,600,720),c=lesson('c',0,780,840);
 assert.deepEqual([...nowMarks(nowAndNext([a,b,c],monday(10,30)))],[['a','now'],['b','now'],['c','next']]);
});

test('nowMarks: meetings starting together are all "next"',()=>{
 const a=lesson('a',0,600,660),b=lesson('b',0,600,720),c=lesson('c',0,660,720);
 assert.deepEqual([...nowMarks(nowAndNext([a,b,c],monday(9,0)))],[['a','next'],['b','next']]);
});

test('nowMarks: between meetings only the next is marked, and with nothing left or no day there are no marks',()=>{
 const a=lesson('a',0,540,600),b=lesson('b',0,780,840);
 assert.deepEqual([...nowMarks(nowAndNext([a,b],monday(12,0)))],[['b','next']]);
 assert.equal(nowMarks(nowAndNext([a,b],monday(18,0))).size,0);
 assert.equal(nowMarks(nowAndNext([a,b],new Date(2026,10,14,10,0))).size,0);
});

test('checkParts: overlaps and other findings are counted apart, and a kind with none is left out',()=>{
 assert.deepEqual(checkParts(3,4),[{tone:'danger',text:'3 επικαλύψεις'},{tone:'warning',text:'4 υποδείξεις'}]);
 assert.deepEqual(checkParts(1,1),[{tone:'danger',text:'1 επικάλυψη'},{tone:'warning',text:'1 υπόδειξη'}]);
 assert.deepEqual(checkParts(2,0),[{tone:'danger',text:'2 επικαλύψεις'}]);
 assert.deepEqual(checkParts(0,5),[{tone:'warning',text:'5 υποδείξεις'}]);
 assert.deepEqual(checkParts(0,0),[]);
});

test('partnersOf: each meeting in a clash lists the ones it overlaps',()=>{
 const a=event('a',0,540,660),b=event('b',0,600,720),c=event('c',0,630,700),map=partnersOf(conflicts([a,b,c]));
 assert.deepEqual(map.get('a'),['b','c']);
 assert.deepEqual(map.get('b'),['a','c']);
 assert.deepEqual(map.get('c'),['a','b']);
 assert.equal(partnersOf([]).size,0);
});

const clock=n=>`${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;
const names={a:'Ανάλυση',b:'Φυσική',c:'Άλγεβρα'},nameOf=id=>names[id];
const meet=(id,courseId,start,end,room='')=>({...lesson(id,0,start,end),courseId,room});
const cardAt=(events,h,m)=>{const date=monday(h,m);return nextCard(nowAndNext(events,date),date,nameOf,clock);};

test('nextCard: a meeting in progress shows the minutes left, its end and how far along it is',()=>{
 const card=cardAt([meet('1','a',540,660,'Α1')],10,0);
 assert.deepEqual(card,{kind:'now',label:'Τώρα · ως 11:00',names:'Ανάλυση',meta:'Α1 · 09:00–11:00',number:'60',prime:true,progress:.5});
});

test('nextCard: the next meeting within 99 minutes counts down, with a bar only inside the hour',()=>{
 const soon=cardAt([meet('1','a',600,660,'Α1')],9,30);
 assert.deepEqual(soon,{kind:'next',label:'Επόμενο',names:'Ανάλυση',meta:'Α1 · 10:00–11:00',number:'30',prime:true,progress:.5});
 const far=cardAt([meet('1','a',600,660)],8,30);
 assert.equal(far.number,'90');assert.equal(far.prime,true);assert.equal(far.progress,null);
 assert.equal(far.meta,'10:00–11:00');
});

test('nextCard: past 99 minutes the start time stands in for the countdown',()=>{
 const card=cardAt([meet('1','a',900,960)],12,0);
 assert.equal(card.number,'15:00');assert.equal(card.prime,false);assert.equal(card.progress,null);
});

test('nextCard: two meetings at once are joined, a repeated course once, and the latest end counts',()=>{
 const card=cardAt([meet('1','a',540,660,'Α1'),meet('2','b',600,720,'Β2'),meet('3','a',540,600,'Α1')],10,30);
 assert.equal(card.names,'Ανάλυση και Φυσική');
 assert.equal(card.meta,'Α1, Β2 · 09:00–12:00');
 assert.equal(card.label,'Τώρα · ως 12:00');assert.equal(card.number,'90');
});

test('nextCard: meetings starting together are joined in the next card',()=>{
 const card=cardAt([meet('1','a',600,660,'Α1'),meet('2','b',600,720,'Β2')],9,30);
 assert.equal(card.names,'Ανάλυση και Φυσική');
 assert.equal(card.meta,'Α1, Β2 · 10:00–12:00');
 assert.equal(card.number,'30');
});

test('nextCard: nothing on or next gives no card',()=>{
 assert.equal(cardAt([meet('1','a',540,600)],18,0),null);
 assert.equal(cardAt([meet('1','zz',540,600)],8,0),null);
});

test('barLevel: value over the ceiling, held between 35% and the full track',()=>{
 assert.equal(barLevel(0,10),.35);
 assert.equal(barLevel(2,10),.35);
 assert.equal(barLevel(5,10),.5);
 assert.equal(barLevel(30,10),1);
});

test('fillSemester: the current semester in its own season, the next one in the other',()=>{
 assert.equal(fillSemester(3,'fall'),3);
 assert.equal(fillSemester(3,'spring'),4);
 assert.equal(fillSemester(4,'spring'),4);
 assert.equal(fillSemester(4,'fall'),5);
 assert.equal(fillSemester(16,'fall'),16,'the profile tops out at 16');
});

test('fillPlan: mandatory, taught, not passed, not chosen and ready courses (prerequisites listed in the guide) up to the planned semester, lower semesters first, overlaps left out',()=>{
 const from=source.indexOf('function fillPlan('),to=source.indexOf('function renderFill(');
 assert.ok(from>=0&&to>from,'fillPlan moved in assets/app.js');
 const course=(id,semester,extra={})=>({id,semester,mandatory:true,...extra});
 const catalog=[course('B',3),course('A',1),course('C',3,{mandatory:false}),course('D',5),course('E',1),course('F',3),course('G',1,{archived:true}),course('H',3),course('I',2),course('J',1),course('K',3),course('L',1)];
 const taught=new Set(['A','B','C','D','E','F','G','H','J','K','L']),waiting=new Set(['H']),unlisted=new Set(['J']);
 // F is already on the week on Monday 9-11; K overlaps it; L and B both take Tuesday 9-11, and L (semester 1) goes first.
 const at=(courseId,day,start,end)=>({courseId,day,start,end});
 const events=[at('F',0,540,660),at('K',0,600,720),at('L',1,540,660),at('B',1,600,660),at('A',2,540,660)];
 const make=state=>new Function('state','data','mandatory','available','outstanding','prerequisites','chosen','fillSemester','activeEvents','meetings','included',source.slice(from,to)+';return fillPlan;')(
  state,{catalog},c=>c.mandatory,c=>taught.has(c.id),c=>waiting.has(c.id)?['X']:[],c=>unlisted.has(c.id)?null:[],()=>state.selected[state.season],fillSemester,
  ()=>events.filter(e=>state.selected[state.season].includes(e.courseId)),id=>events.filter(e=>e.courseId===id),()=>true);
 const state={season:'fall',studySemester:'3',passed:['E'],selected:{fall:['F'],spring:[]}};
 assert.deepEqual(make(state)(),{add:['A','L'],clash:['B','K']});
 assert.deepEqual(make({...state,studySemester:''})(),{add:[],clash:[]});
 assert.deepEqual(make({...state,studySemester:'4'})(),{add:['A','L','D'],clash:['B','K']});
});

test('firstDay: today while it has meetings, else the next weekday that does, and a weekend looks to Monday on',()=>{
 const from=source.indexOf('function firstDay('),to=source.indexOf('// The semester "fill my semester"');
 assert.ok(from>=0&&to>from,'firstDay moved in assets/app.js');
 const firstDay=new Function(source.slice(from,to)+';return firstDay;')();
 assert.equal(firstDay([2,0,1,0,3],0),0);
 assert.equal(firstDay([2,0,1,0,3],1),2);
 assert.equal(firstDay([2,0,0,0,0],3),0);
 assert.equal(firstDay([0,1,0,0,0],5),1);
 assert.equal(firstDay([0,0,0,0,0],2),'all');
});

test('reelRow: a column turns over only while the one below passes 9 to 0, and a new leading digit starts blank',()=>{
 const from=source.indexOf('function reelRow('),to=source.indexOf('function countTo(');
 assert.ok(from>=0&&to>from,'reelRow moved in assets/app.js');
 const reelRow=new Function(source.slice(from,to)+';return reelRow')();
 // Digit d rests on row 11+d.
 assert.deepEqual([reelRow(16,0),reelRow(16,1)],[17,12]);
 // Halfway from 18 to 19 the tens column has not moved; halfway from 19 to 20 it is half turned.
 assert.deepEqual([reelRow(18.5,0),reelRow(18.5,1)],[19.5,12]);
 assert.deepEqual([reelRow(19.5,0),reelRow(19.5,1)],[20.5,12.5]);
 // 20 lands on row 11 for the ones, the same face as row 21 it rolled into.
 assert.deepEqual([reelRow(20,0),reelRow(20,1)],[11,13]);
 // Below 10 the tens column is blank (row 0), turning to 1 (row 2) between 9 and 10.
 assert.deepEqual([reelRow(8,1),reelRow(9.5,1)],[0,1]);
 // In tenths (hours like 0,5) the ones column is never blank.
 assert.equal(reelRow(5,1,1),11);
});

test('nextCard: three simultaneous courses use Greek comma and "και" conjunction',()=>{
 const card=cardAt([meet('1','a',540,660,'Α1'),meet('2','b',540,660,'Β2'),meet('3','c',540,660,'Γ3')],10,0);
 assert.equal(card.names,'Ανάλυση, Φυσική και Άλγεβρα');
 const next=cardAt([meet('1','a',600,660),meet('2','b',600,660),meet('3','c',600,660)],9,30);
 assert.equal(next.names,'Ανάλυση, Φυσική και Άλγεβρα');
});

test('validateTransfer: accepts null event URL and 4-digit codes, rejects malformed codes and javascript URLs',()=>{
 const sourcesAt=source.indexOf('const SOURCES='),limitAt=source.indexOf('const TRANSFER_LIMIT'),encodeAt=source.indexOf('async function encodeTransfer');
 assert.ok(sourcesAt>=0&&limitAt>=0&&encodeAt>limitAt,'SOURCES or TRANSFER_LIMIT…validateTransfer moved in assets/app.js');
 const validateTransfer=new Function(source.slice(sourcesAt,source.indexOf('\n',sourcesAt))+source.slice(limitAt,encodeAt)+';return validateTransfer;')();
 const makeEvent=(courseId,url)=>({id:`fall|${courseId}|0|540|660|%CE%94%CE%B9%CE%AC%CE%BB%CE%B5%CE%BE%CE%B7|A1`,courseId,semester:1,day:0,start:540,end:660,type:'Διάλεξη',room:'A1',teacher:'Καθηγητής',url});
 const payload=(courseId,url)=>({
  theme:'light',
  data:{
   catalog:[{id:courseId,name:'Μάθημα',semester:1,domain:null,mandatory:true,url:null}],
   fall:{events:[makeEvent(courseId,url)],published:true,sourceUrl:'https://www.e-ce.uth.gr/studies/undergraduate/fall-timetable/year/',fetchedAt:'2026-10-01T10:00:00.000Z'},
   spring:{events:[],published:false,sourceUrl:'https://www.e-ce.uth.gr/studies/undergraduate/spring-timetable/year/',fetchedAt:'2026-10-01T10:00:00.000Z'},
   catalogFetchedAt:'2026-10-01T10:00:00.000Z'
  },
  state:{season:'fall',selected:{fall:[courseId],spring:[]},passed:[],excluded:[],labs:[],review:[],creditTo:{},colors:{[courseId]:'#4a6cf0'},colorMode:'course',entryYear:'new',studySemester:'1',passedComplete:true,provider:'jina'}
 });
 const ok=validateTransfer(payload('ECE1001',null));
 assert.equal(ok.data.fall.events[0].courseId,'ECE1001');
 assert.equal(ok.data.fall.events[0].url,null);
 assert.throws(()=>validateTransfer(payload('ECE1001','javascript:alert(1)')),/μη έγκυρα/);
 assert.throws(()=>validateTransfer(payload('ECE12',null)),/μη έγκυρα/);
 assert.throws(()=>validateTransfer(payload('ECE12345',null)),/μη έγκυρα/);
});

test('baseColor: rejects tampered non-hex colors from storage and falls back to palette',()=>{
 const from=source.indexOf('const isHexColor='),to=source.indexOf('const channels=');
 assert.ok(from>=0&&to>from,'isHexColor…baseColor moved in assets/app.js');
 const COLORS=['#4a6cf0','#f0b23c'];
 const state={colors:{ECE101:'red;background-image:url(javascript:1)','semester-1':'#112233'},colorMode:'course'};
 const baseColor=new Function('COLORS','state','colorKey','courseSlot',source.slice(from,to)+';return baseColor;')(COLORS,state,c=>state.colorMode==='course'?c.id:`semester-${c.semester}`,()=>1);
 assert.equal(baseColor({id:'ECE101',semester:1}),'#f0b23c');
 state.colorMode='semester';
 assert.equal(baseColor({id:'ECE101',semester:1}),'#112233');
});

test('dateText: returns Greek unknown-date label for invalid or empty dates',()=>{
 const line=source.match(/const dateText=.*;/)?.[0];
 assert.ok(line,'dateText moved in assets/app.js');
 const dateText=new Function(line+';return dateText;')();
 assert.equal(dateText(''),'Άγνωστη ημερομηνία');
 assert.equal(dateText('not-a-date'),'Άγνωστη ημερομηνία');
 assert.equal(dateText(null),'Άγνωστη ημερομηνία');
 assert.notEqual(dateText('2026-10-01T10:00:00.000Z'),'Άγνωστη ημερομηνία');
});

test('clashNames: resolves unique course names from eventsById Map and ignores missing entries',()=>{
 const line=source.match(/function clashNames\([^)]*\)\{.*\}/)?.[0];
 assert.ok(line,'clashNames moved in assets/app.js');
 const catalog={A:{name:'Ανάλυση'},B:{name:'Φυσική'}};
 const clashNames=new Function('course',line+';return clashNames;')(id=>catalog[id]);
 const eventsById=new Map([['e1',{id:'e1',courseId:'A'}],['e2',{id:'e2',courseId:'B'}],['e3',{id:'e3',courseId:'A'}]]);
 const partners=new Map([['x',['e1','e2','e3','missing']]]);
 assert.deepEqual(clashNames(partners,eventsById,'x'),['Ανάλυση','Φυσική']);
 assert.deepEqual(clashNames(partners,eventsById,'none'),[]);
});

test('rebuildDataIndexes & slotSummary: O(1) maps populate, cache slots, and clear on rebuild',()=>{
 const idxFrom=source.indexOf('const EMPTY_ARR='),idxTo=source.indexOf('rebuildDataIndexes();');
 assert.ok(idxFrom>=0&&idxTo>idxFrom,'rebuildDataIndexes moved in assets/app.js');
 const slotFrom=source.indexOf('function slotSummary('),slotTo=source.indexOf('// The current 2023+');
 assert.ok(slotFrom>=0&&slotTo>slotFrom,'slotSummary moved in assets/app.js');
 const fn=new Function('data','GUIDE','state','norm','isLab','SHORT_DAYS','clock',
  source.slice(idxFrom,idxTo)+
  '\nconst meetings=id=>meetingsBySeason[state.season].get(id)||EMPTY_ARR;\n'+
  source.slice(slotFrom,slotTo)+
  '\nreturn {rebuildDataIndexes,get:()=>({catalogById,catalogIndexById,guideById,searchKeyById,meetingsBySeason,slotSummaryCache}),meetings,slotSummary};');
 const data={
  catalog:[{id:'ECE101',name:'Άλγεβρα'},{id:'ECE102',name:'Φυσική'}],
  fall:{events:[{id:'f1',courseId:'ECE101',day:0,start:540,end:660,type:'Διάλεξη'}]},
  spring:{events:[{id:'s1',courseId:'ECE102',day:2,start:600,end:720,type:'Εργαστήριο'}]}
 };
 const state={season:'fall'};
 const h=fn(data,{courses:[{id:'ECE101',ects:5}]},state,s=>s.toLowerCase(),e=>e.type==='Εργαστήριο',['Δε','Τρ','Τε','Πε','Πα'],n=>String(n/60));
 h.rebuildDataIndexes();
 const m=h.get();
 assert.equal(m.catalogById.get('ECE101').name,'Άλγεβρα');
 assert.equal(m.catalogIndexById.get('ECE102'),1);
 assert.equal(m.guideById.get('ECE101').ects,5);
 assert.equal(m.searchKeyById.get('ECE101'),'άλγεβρα ece101');
 assert.equal(h.meetings('ECE101').length,1);
 assert.equal(h.meetings('NOPE').length,0);
 assert.equal(h.slotSummary({id:'ECE101'}),'Δε 9-11');
 assert.equal(m.slotSummaryCache.size,1);
 data.fall.events=[{id:'f2',courseId:'ECE101',day:1,start:720,end:840,type:'Διάλεξη'}];
 h.rebuildDataIndexes();
 assert.equal(h.get().slotSummaryCache.size,0);
 assert.equal(h.slotSummary({id:'ECE101'}),'Τρ 12-14');
 state.season='spring';
 assert.equal(h.slotSummary({id:'ECE102'}),'Τε 10-12');
});

test('tintLight, tintDark & mixDark: adapt pale hues and keep WCAG >= 4.5:1 text contrast across all palette slots',()=>{
 const from=source.indexOf('const channels='),to=source.indexOf('function layoutEvents(');
 assert.ok(from>=0&&to>from,'channels…mixDark moved in assets/app.js');
 const colorsMatch=source.match(/const COLORS=(\[[^\]]+\]);/);
 assert.ok(colorsMatch,'COLORS moved in assets/app.js');
 const COLORS=new Function(`return ${colorsMatch[1]};`)();
 const {channels,luminance,onColor,quietText,tintLight,tintDark,mixDark}=new Function(source.slice(from,to)+';return {channels,luminance,onColor,quietText,tintLight,tintDark,mixDark};')();
 const ratio=(a,b)=>{const la=luminance(a),lb=luminance(b);return (Math.max(la,lb)+.05)/(Math.min(la,lb)+.05);};
 const mix=(a,b,p)=>a.map((v,i)=>Math.round(v*p+b[i]*(1-p)));
 // Pale hues scale up in light mode and down in dark mode; deep/mid hues stay at 30% / 90%.
 assert.equal(tintLight('#d7e3ff'),58);
 assert.equal(tintDark('#d7e3ff'),83);
 assert.equal(tintLight('#ffeaa6'),67);
 assert.equal(tintDark('#ffeaa6'),80);
 for(const deep of ['#2b3f9e','#98600f','#4a6cf0','#f0b23c','#6f7a92']){
  assert.equal(tintLight(deep),30,`${deep} tintLight`);
  assert.equal(tintDark(deep),90,`${deep} tintDark`);
 }
 // Extremes clamp cleanly to their intended ranges.
 assert.deepEqual([tintLight('#000000'),tintDark('#000000')],[30,90]);
 assert.deepEqual([tintLight('#ffffff'),tintDark('#ffffff')],[76,76]);
 // Every palette colour passes WCAG AA (4.5:1) for light ink, dark on-colour, and dark quiet text.
 const lightInk=channels('#121318'),white=[255,255,255];
 for(const c of COLORS){
  const lightFill=mix(channels(c),white,tintLight(c)/100);
  assert.ok(ratio(lightFill,lightInk)>=4.5,`${c} light contrast < 4.5:1`);
  const darkHex=mixDark(c),darkFill=channels(darkHex),onRgb=channels(onColor(darkHex));
  assert.ok(ratio(darkFill,onRgb)>=4.5,`${c} dark onColor contrast < 4.5:1`);
  const a=quietText(darkHex),dimRgb=onRgb.map((v,i)=>v*a+darkFill[i]*(1-a));
  assert.ok(ratio(darkFill,dimRgb)>=4.5,`${c} dark quietText contrast < 4.5:1`);
 }
});
