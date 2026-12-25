'use strict';
const $=id=>document.getElementById(id);
const initialData=JSON.parse($('initial-data').textContent);
const GUIDE=JSON.parse($('guide-data').textContent);
const embeddedState=JSON.parse($('initial-state').textContent);
const STORE='thmmy-planner-v1-'+(embeddedState?.storageId||'original');
const SOURCES={fall:'https://www.e-ce.uth.gr/studies/undergraduate/fall-timetable/year/',spring:'https://www.e-ce.uth.gr/studies/undergraduate/spring-timetable/year/',catalog:'https://www.e-ce.uth.gr/studies/undergraduate/courses/'};
const NO_LAB='Χωρίς εργαστήριο',NO_LAB_DETAIL='χωρίς εργαστήριο στο πρόγραμμα (οι ώρες και οι επικαλύψεις δεν το μετρούν ακόμα)';
const DAYS=['Δευτέρα','Τρίτη','Τετάρτη','Πέμπτη','Παρασκευή'],SHORT_DAYS=['Δε','Τρ','Τε','Πε','Πα'];
// Course colours: two families (cobalts, ambers) and a slate, told apart by lightness before hue, so no two courses
// rely on red against green. Ordered so that neighbouring slots differ in family and in lightness.
const COLORS=['#4a6cf0','#f0b23c','#a9c1ff','#c98a26','#6f7a92','#ffeaa6','#2b3f9e','#98600f','#d7e3ff'];
const blankState=()=>({season:'fall',selected:{fall:[],spring:[]},passed:[],excluded:[],labs:[],review:[],creditTo:{},colors:{},colorMode:'course',entryYear:'',studySemester:'',passedComplete:false,provider:'jina'});
let data=initialData,state={...blankState(),...(embeddedState||{})},storageWarning='',detailId=null,busy=false;
try{const saved=JSON.parse(localStorage.getItem(STORE)||'null');if(saved?.version===1&&saved.data?.catalog&&saved.state?.selected){data=saved.data;state={...blankState(),...saved.state};}}catch(e){storageWarning='Η τοπική αποθήκευση δεν είναι διαθέσιμη ή δεν διαβάστηκε. Χρησιμοποίησε «Αποθήκευση αντιγράφου HTML» για να κρατήσεις τη δουλειά σου.';}
// A hand-edited or older store must not put meetings off the five-day grid.
for(const season of ['fall','spring'])if(Array.isArray(data[season]?.events))data[season].events=data[season].events.filter(e=>Number.isInteger(e.day)&&e.day>=0&&e.day<5&&e.end>e.start);
const icon=name=>`<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Soft hyphens at Greek syllable breaks, so long names in narrow lanes break as "Μικροη-λεκτρο-νικών" in every browser
// instead of at an arbitrary letter. Consonants between vowels go to the next syllable when a Greek word can start with
// the first two, otherwise the first stays behind; fragments keep at least 3 letters.
// ponytail: never splits two adjacent vowels, so a few valid breaks are missed; swap for a dictionary if that matters.
const ONSET=new Set('βγ βδ βλ βρ γδ γκ γλ γν γρ δν δρ ζβ ζμ θλ θν θρ κλ κν κρ κτ μν μπ ντ πλ πν πρ πτ σβ σγ σθ σκ σλ σμ σν σπ στ σφ σχ τζ τμ τρ τσ φθ φλ φρ φτ χθ χλ χμ χν χρ χτ'.split(' ')),VOWEL=/[αεηιουωάέήίόύώϊϋΐΰ]/;
const hyphenate=text=>String(text??'').replace(/[Ά-ώ]{7,}/g,word=>{
 const w=word.toLowerCase();let out='',from=0;
 for(let i=0;i<w.length;){
  if(!VOWEL.test(w[i])){i++;continue;}
  let j=i+1;while(j<w.length&&VOWEL.test(w[j]))j++;
  let k=j;while(k<w.length&&!VOWEL.test(w[k]))k++;
  const cut=k-j===1||ONSET.has(w.slice(j,j+2))?j:j+1;
  if(k<w.length&&k>j&&cut>=from+3&&w.length-cut>=3){out+=word.slice(from,cut)+'­';from=cut;}
  i=k;
 }
 return out+word.slice(from);
});
const norm=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('el').replace(/ς/g,'σ');
const EMPTY_ARR=Object.freeze([]);
let catalogById=new Map(),catalogIndexById=new Map(),guideById=new Map(),searchKeyById=new Map(),meetingsBySeason={fall:new Map(),spring:new Map()},slotSummaryCache=new Map();
function rebuildDataIndexes(){
 catalogById=new Map();catalogIndexById=new Map();searchKeyById=new Map();
 data.catalog.forEach((c,i)=>{catalogById.set(c.id,c);catalogIndexById.set(c.id,i);searchKeyById.set(c.id,norm(c.name+' '+c.id));});
 guideById=new Map((GUIDE.courses||[]).map(c=>[c.id,c]));
 meetingsBySeason={fall:new Map(),spring:new Map()};
 for(const season of ['fall','spring']){
  const map=meetingsBySeason[season];
  for(const e of data[season]?.events||[]){let list=map.get(e.courseId);if(!list){list=[];map.set(e.courseId,list);}list.push(e);}
 }
 slotSummaryCache.clear();
}
rebuildDataIndexes();
const time=n=>`${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;
const dateText=s=>{const ms=s?Date.parse(s):NaN;return Number.isFinite(ms)?new Date(ms).toLocaleString('el-GR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):'Άγνωστη ημερομηνία';};
const plural=(n,one,many)=>n===1?`1 ${one}`:`${n} ${many}`;
const hoursText=h=>h===1?'1 ώρα':`${h.toLocaleString('el-GR',{maximumFractionDigits:1})} ώρες`;
const safeHref=u=>{try{const url=new URL(u);return url.origin==='https://www.e-ce.uth.gr'&&!url.username&&!url.password?url.href:SOURCES.catalog;}catch{return SOURCES.catalog;}};
const course=id=>catalogById.get(id);
const guideCourse=id=>guideById.get(id);
const chosen=()=>state.selected[state.season];
const declaration=()=>chosen().filter(id=>!state.review.includes(id)&&!state.passed.includes(id));
const allMeetings=()=>data[state.season].events;
const meetings=id=>meetingsBySeason[state.season].get(id)||EMPTY_ARR;
const isLab=e=>norm(e.type).includes('εργαστηρ');
const included=e=>isLab(e)?state.labs.includes(e.id):!state.excluded.includes(e.id);
const activeEvents=()=>allMeetings().filter(e=>chosen().includes(e.courseId)&&included(e));
const needsLab=c=>{const labs=meetings(c.id).filter(isLab);return labs.length>0&&!labs.some(included);};
const seasonName=(genitive=false)=>state.season==='fall'?(genitive?'χειμερινού':'χειμερινό'):(genitive?'εαρινού':'εαρινό');
const clock=n=>n%60?time(n):String(n/60);
// The row's week at a glance: lectures, or the labs of a course that has nothing else.
function slotSummary(c){
 const key=state.season+':'+c.id;
 if(slotSummaryCache.has(key))return slotSummaryCache.get(key);
 const all=meetings(c.id),list=all.some(e=>!isLab(e))?all.filter(e=>!isLab(e)):all,slots=[...new Set(list.slice().sort((a,b)=>a.day-b.day||a.start-b.start).map(e=>`${SHORT_DAYS[e.day]} ${clock(e.start)}-${clock(e.end)}`))];
 const summary=slots.slice(0,3).join(' · ')+(slots.length>3?` +${slots.length-3}`:'');
 slotSummaryCache.set(key,summary);
 return summary;
}
// The current 2023+ registration rules assign 2 ECTS to each English course.
const ects=c=>state.entryYear==='new'&&['ECE121','ECE122'].includes(c.id)?2:(guideCourse(c.id)?.ects??null);
const prerequisites=c=>guideCourse(c.id)?.prerequisites??null;
const outstanding=c=>(prerequisites(c)||[]).filter(id=>!state.passed.includes(id));
const mandatory=c=>typeof c.mandatory==='boolean'?c.mandatory:guideCourse(c.id)?.mandatory;
const special=c=>guideCourse(c.id)?.course_type==='special_topics';
const practice=c=>['ECE496','ECE567'].includes(c.id);
const creditOptions=c=>practice(c)?[8]:c.semester%2?(special(c)?[7,9]:[5,7,9]):[6,8];
const credited=c=>mandatory(c)?c.semester:(creditOptions(c).includes(Number(state.creditTo[c.id]))?Number(state.creditTo[c.id]):null);
const invalidCredit=c=>!mandatory(c)&&state.creditTo[c.id]!=null&&credited(c)===null;
const staleMeetings=id=>[...state.labs,...state.excluded].filter(key=>key.startsWith(state.season+'|'+id+'|')&&!allMeetings().some(e=>e.id===key));
const setIn=(array,value,on)=>on?[...new Set([...array,value])]:array.filter(v=>v!==value);
const saveFile=(blob,name)=>{const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);};
function persist(){try{localStorage.setItem(STORE,JSON.stringify({version:1,data,state}));}catch(e){notify('Ο browser δεν μπόρεσε να αποθηκεύσει τις αλλαγές. Κατέβασε ένα αντίγραφο HTML για να τις διατηρήσεις.',true);}}
// Notices float at the foot of the screen, so they are seen wherever the page is scrolled without covering the stats an
// action has just changed; a finished one can be dismissed.
let noticeShown=0,noticeFrame=0;
function notify(text,error=false,extra=null){
 $('updateReport').hidden=true;const notice=$('notice'),shown=++noticeShown;
 cancelAnimationFrame(noticeFrame);noticeFrame=0;
 notice.setAttribute('role',error?'alert':'status');
 notice.setAttribute('aria-live',error?'assertive':'polite');
 notice.classList.toggle('error',error);
 const fill=()=>{
  if(shown!==noticeShown)return;
  notice.textContent=text;
  if(extra)notice.append(extra);
  if(!text.endsWith('…')){const close=document.createElement('button');close.type='button';close.className='quiet icon-btn';close.setAttribute('aria-label','Κλείσιμο');close.innerHTML=icon('close');close.onclick=()=>exit(notice,{opacity:[1,0],transform:['none','translateY(8px) scale(.98)']},()=>{if(shown===noticeShown)notice.hidden=true;},200);notice.append(close);}
 };
 if(notice.hidden){notice.textContent='';notice.hidden=false;noticeFrame=requestAnimationFrame(fill);}
 else fill();
}
// Failures in the student's language; the technical text stays in the console.
function plainError(error){
 console.error(error);
 const message=String(error?.message||'').replace(/\.$/,'');
 if(error?.name==='AbortError')return 'η υπηρεσία δεν απάντησε εντός 20 δευτερολέπτων';
 if(/^HTTP 429/.test(message))return 'η υπηρεσία δέχεται πολλά αιτήματα αυτή τη στιγμή· δοκίμασε ξανά σε λίγο';
 if(/^HTTP \d/.test(message))return 'η υπηρεσία απάντησε με σφάλμα';
 if(error instanceof TypeError||/NetworkError|Failed to fetch|Load failed/.test(message))return 'δεν υπάρχει σύνδεση ή η υπηρεσία δεν είναι διαθέσιμη';
 if(/^SourceParser/.test(message))return 'η σελίδα της πηγής δεν έχει τη μορφή που περιμένει η εφαρμογή';
 return /[Ά-ώ]/.test(message)?message:'προέκυψε απρόσμενο σφάλμα';
}
function available(c){return meetings(c.id).length>0;}
function courseIssues(c){
 const issues=[],pre=prerequisites(c),sem=Number(state.studySemester);
 if(pre===null)issues.push('Δεν υπάρχουν επαληθευμένα προαπαιτούμενα στον ενσωματωμένο οδηγό.');
 else if(outstanding(c).length)issues.push(`${state.passedComplete?'Μη περασμένα':'Δεν έχουν σημειωθεί ως περασμένα'} προαπαιτούμενα: ${outstanding(c).join(', ')}.`);
 if(state.passed.includes(c.id))issues.push('Το μάθημα είναι περασμένο: παραμένει στο ωρολόγιο, αλλά δεν μετρά στη δήλωση ή στα ECTS της.');
 if(!available(c))issues.push('Δεν εμφανίζεται στο τρέχον ωρολόγιο αυτής της περιόδου.');
 if(sem&&c.id!=='ECE588'&&c.semester>sem&&(mandatory(c)||sem<5))issues.push('Το μάθημα ανήκει σε μεταγενέστερο εξάμηνο. Χρειάζεται έλεγχος δικαιώματος δήλωσης.');
 else if(sem&&sem>=5&&!mandatory(c)&&credited(c)!==null&&credited(c)>sem)issues.push('Η χρέωση είναι σε μεταγενέστερο εξάμηνο. Επίλεξε τη σωστή χρέωση στις λεπτομέρειες.');
 if(special(c))issues.push('Απαιτείται αποδοχή επιβλέποντα και επίσημη αίτηση (σ. 21).');
 if(c.id==='ECE588'){const passedCredits=state.passed.filter(id=>!['ECE588','ECE121','ECE122'].includes(id)).map(course).filter(Boolean).reduce((n,p)=>n+(ects(p)||0),0);if(passedCredits<180)issues.push(`Διπλωματική: ${passedCredits} καταχωρισμένα περασμένα ECTS έναντι του ελάχιστου 180 (σ. 25).`);issues.push('Η διπλωματική απαιτεί έγκριση του Τμήματος και επιβλέποντα.');}
 if(practice(c))issues.push('Πρακτική: χρεώνεται μόνο στο 8ο εξάμηνο ως μάθημα επιλογής. Έλεγξε και τις προϋποθέσεις της τρέχουσας προκήρυξης.');
 return issues;
}
function colorKey(c){return state.colorMode==='course'?c.id:`semester-${c.semester}`;}
// Selected courses get distinct slots: each keeps its catalog slot unless another selected course holds it.
function courseSlot(id){const index=cid=>(catalogIndexById.get(cid)??-1)%COLORS.length,used=new Set();for(const cid of chosen()){let slot=index(cid);for(let k=0;k<COLORS.length&&used.has(slot);k++)slot=(slot+1)%COLORS.length;if(cid===id)return slot;used.add(slot);}return index(id);}
const isHexColor=v=>typeof v==='string'&&/^#[\da-f]{6}$/i.test(v);
function baseColor(c){const custom=state.colors[colorKey(c)];if(isHexColor(custom))return custom;return COLORS[state.colorMode==='course'?courseSlot(c.id):(c.semester-1)%COLORS.length]||COLORS[0];}
const channels=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
const luminance=rgb=>{const [r,g,b]=rgb.map(v=>v/255).map(v=>v<=.03928?v/12.92:((v+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b;};
// Ink or white on a full course-colour block, whichever has the higher WCAG contrast.
function onColor(hex){const l=luminance(channels(hex));return (l+.05)/.0544>=1.05/(l+.05)?'#0e0e0e':'#ffffff';}
// The time line sits back from the title: its text is dimmed as far as keeps 4.5:1 on the fill, never past .75. Hues with
// no room (violet, cobalt, orchid sit near 4.7:1 at full strength) stay at full strength.
function quietText(hex){
 const text=onColor(hex)==='#ffffff'?[255,255,255]:[14,14,14],fill=channels(hex),lf=luminance(fill);
 for(let a=75;a<100;a++){const l=luminance(text.map((v,i)=>v*a/100+fill[i]*(1-a/100)));if((Math.max(l,lf)+.05)/(Math.min(l,lf)+.05)>=4.5)return a/100;}
 return 1;
}
// Adaptive perceptual tint scaling: lifts pale hues in light mode so cards hold off --surface, and dims them in dark
// mode to cut glare (mirrors flatColor in src/week3d.js).
function tintLight(hex){const lum=luminance(channels(hex));return lum>=.55?Math.round(30+Math.min(1,(lum-.55)/.35)*46):30;}
function tintDark(hex){const lum=luminance(channels(hex));return lum>=.62?Math.round(90-Math.min(1,(lum-.62)/.30)*14):90;}
// The dark theme paints blocks as tintDark(hex)% hue over --surface (#17171a, styles.css), so their text is picked against that fill.
const mixDark=h=>{const t=tintDark(h)/100;return '#'+[1,3,5].map((i,k)=>Math.round(parseInt(h.slice(i,i+2),16)*t+[0x17,0x17,0x1a][k]*(1-t)).toString(16).padStart(2,'0')).join('');};
function layoutEvents(events){
 const result=[];
 for(let day=0;day<5;day++){
  const sorted=events.filter(e=>e.day===day).map(e=>({...e})).sort((a,b)=>a.start-b.start||b.end-a.end||a.id.localeCompare(b.id));
  let group=[],groupEnd=-1;
  const flush=()=>{const ends=[];for(const e of group){let lane=ends.findIndex(end=>end<=e.start);if(lane<0)lane=ends.length;ends[lane]=e.end;e.lane=lane;}for(const e of group){e.lanes=ends.length;result.push(e);}group=[];};
  for(const e of sorted){if(e.start>=groupEnd&&group.length)flush();group.push(e);groupEnd=Math.max(group.length===1?-1:groupEnd,e.end);}if(group.length)flush();
 }
 return result;
}
function conflicts(events){const result=[];for(let i=0;i<events.length;i++)for(let j=i+1;j<events.length;j++){const a=events[i],b=events[j];if(a.day===b.day&&a.start<b.end&&b.start<a.end)result.push([a,b]);}return result;}
function contactMinutes(events){let total=0;for(let d=0;d<5;d++){const entries=events.filter(e=>e.day===d).sort((a,b)=>a.start-b.start);let end=-1;for(const e of entries){total+=Math.max(0,e.end-Math.max(end,e.start));end=Math.max(end,e.end);}}return total;}
// What is on now and what is next today (every meeting starting at the earliest upcoming minute); Monday is day 0, so weekends have neither.
function nowAndNext(events,date){
 const day=(date.getDay()+6)%7,minute=date.getHours()*60+date.getMinutes();
 if(day>4)return {now:[],next:[],minutesToNext:null};
 const today=events.filter(e=>e.day===day).sort((a,b)=>a.start-b.start||a.end-b.end);
 const first=today.find(e=>e.start>minute),next=first?today.filter(e=>e.start===first.start):[];
 return {now:today.filter(e=>e.start<=minute&&minute<e.end),next,minutesToNext:first?first.start-minute:null};
}
// Which meetings carry the "now" and "next" mark on the week: every one in progress, and every one starting at the next start.
function nowMarks({now,next}){return new Map([...now.map(e=>[e.id,'now']),...next.map(e=>[e.id,'next'])]);}
// The checks verdict as parts: overlaps in the danger tone, every other finding in the warning tone, each with its own count.
function checkParts(overlaps,others){const count=(n,one,many)=>n===1?`1 ${one}`:`${n} ${many}`;return [overlaps&&{tone:'danger',text:count(overlaps,'επικάλυψη','επικαλύψεις')},others&&{tone:'warning',text:count(others,'υπόδειξη','υποδείξεις')}].filter(Boolean);}
// Each meeting in a clash -> the ids of the meetings it overlaps.
function partnersOf(pairs){const map=new Map();for(const [a,b] of pairs){map.set(a.id,[...(map.get(a.id)||[]),b.id]);map.set(b.id,[...(map.get(b.id)||[]),a.id]);}return map;}
// Months run from 0 (January).
function inTeachingPeriod(season,date){const month=date.getMonth();return season==='fall'?month>=8||month===0:month>=1&&month<=5;}
// The hero card for what nowAndNext found: a meeting in progress (minutes left) or the next one (minutes to go, or its start time past 99).
// progress runs 0..1 along the bar, or is null when there is no bar; null is returned when there is nothing to show.
function nextCard({now,next,minutesToNext},date,nameOf,time){
 const minute=date.getHours()*60+date.getMinutes(),names=list=>[...new Set(list.map(e=>nameOf(e.courseId)).filter(Boolean))];
 const joinNames=list=>list.length<=1?(list[0]||''):list.length===2?list.join(' και '):list.slice(0,-1).join(', ')+' και '+list.at(-1);
 const meta=(list,start,end)=>[[...new Set(list.map(e=>e.room).filter(Boolean))].join(', '),`${time(start)}–${time(end)}`].filter(Boolean).join(' · ');
 if(now.length&&names(now).length){
  const start=Math.min(...now.map(e=>e.start)),end=Math.max(...now.map(e=>e.end));
  return {kind:'now',label:`Τώρα · ως ${time(end)}`,names:joinNames(names(now)),meta:meta(now,start,end),number:String(end-minute),prime:true,progress:(minute-start)/(end-start)};
 }
 if(next.length&&names(next).length){
  const start=next[0].start,end=Math.max(...next.map(e=>e.end)),soon=minutesToNext<=99;
  return {kind:'next',label:'Επόμενο',names:joinNames(names(next)),meta:meta(next,start,end),number:soon?String(minutesToNext):time(start),prime:soon,progress:minutesToNext<=60?1-minutesToNext/60:null};
 }
 return null;
}
// The day a phone opens the week on: today while it has meetings, else the next weekday that does (a weekend looks
// ahead to Monday on); a week with none lists every day.
function firstDay(counts,today){
 for(let k=0;k<5;k++){const day=today<5?(today+k)%5:k;if(counts[day])return day;}
 return 'all';
}
// The semester "fill my semester" plans for: the profile's current one, or the next when the other season is on screen
// (fall teaches the odd semesters), since that coming season is the one being planned.
// The profile's last option is "16th or later", so the plan never reaches past 16.
function fillSemester(semester,season){return Math.min(semester%2===(season==='fall'?1:0)?semester:semester+1,16);}
// How wide a stat's bar runs as a share of its track: value over the stat's usual ceiling, never under 35% so a small value still reads as a bar.
function barLevel(value,max){return Math.min(1,Math.max(.35,value/max));}
let shownRows=[];
// An empty list always says why and offers the way out.
function noResults(filter,q,sem){
 const all=`<button class="link-button" data-show-all>${q?'Ψάξε σε όλο τον κατάλογο':'Δες όλο τον κατάλογο'}</button>`;
 if(filter==='passed'&&!q&&!sem)return `<p>Δεν έχεις σημειώσει περασμένα ακόμα.</p><button class="link-button" data-open-passed>Σημείωσε τα περασμένα σου</button>`;
 if(filter==='selected'&&!q&&!sem)return `<p>Δεν έχεις επιλέξει μαθήματα για το ${seasonName()}.</p>${all}`;
 if(filter==='offered'&&data[state.season].published===false&&!q)return `<p>Το ${seasonName()} ωρολόγιο δεν έχει δημοσιευτεί ακόμα.</p>${all}`;
 return `<p>Δεν βρέθηκαν μαθήματα με αυτά τα φίλτρα.</p>${filter==='all'&&!sem?'':all}`;
}
function renderList(){
 const focused=document.activeElement,focusKey=focused?.closest('#courseList')&&['detail','toggle','passed'].find(key=>focused.dataset[key]),focusRow=focusKey?[...$('courseList').children].indexOf(focused.closest('.course')):-1;
 const q=norm($('search').value),sem=Number($('semesterFilter').value),filter=$('listFilter').value;
 const chosenSet=new Set(chosen()),passedSet=new Set(state.passed),reviewSet=new Set(state.review);
 const list=data.catalog.filter(c=>(!sem||c.semester===sem)&&(!q||(searchKeyById.get(c.id)||'').includes(q))&&(filter==='all'||filter==='offered'&&available(c)||filter==='selected'&&chosenSet.has(c.id)||filter==='passed'&&passedSet.has(c.id)));
 $('catalogCount').textContent=`${list.length} / ${data.catalog.length}`;$('listStatus').textContent=list.length?`${plural(list.length,'μάθημα','μαθήματα')} στη λίστα`:'Δεν βρέθηκαν μαθήματα';
 $('listHelp').hidden=filter==='offered';$('listHelp').textContent=filter==='offered'?'':filter==='all'?'Ο πλήρης κατάλογος. Η απουσία ωρών επισημαίνεται.':filter==='passed'?'Τα περασμένα σου, και από τις δύο περιόδους.':'Οι επιλογές σου για αυτή την περίοδο.';
 const rows=list.map(c=>{const selected=chosenSet.has(c.id),passed=passedSet.has(c.id),missing=outstanding(c);const gapped=selected&&meetings(c.id).some(e=>!isLab(e)&&!included(e)),noLab=selected&&needsLab(c),review=reviewSet.has(c.id);return `<article class="course ${c.id===justToggled?'just':''} ${selected?'selected':''} ${passed?'passed':''} ${review?'review':''} ${gapped?'gapped':''} ${noLab?'lab-missing':''}" data-course="${esc(c.id)}" style="--course-color:${esc(baseColor(c))}">${noLab?`<span class="link-mark" role="img" aria-label="${NO_LAB}" title="${NO_LAB}"></span>`:'<span class="link-mark" aria-hidden="true"></span>'}<div><button class="course-title" data-detail="${esc(c.id)}">${esc(c.name)}</button><div class="course-meta"><span>${esc(c.id)}</span><span class="sep" aria-hidden="true"></span><span>${c.semester}ο εξ.</span><span class="sep" aria-hidden="true"></span><span>${mandatory(c)?'Υποχρεωτικό':'Επιλογής'}</span></div><div class="course-meta"><span>${slotSummary(c)}</span><span class="credit-tag">${ects(c)??'?'} ECTS</span></div><div class="course-meta">${passed?`<span class="tag">${icon('check')}Περασμένο</span>`:''}${review?'<span class="tag warn">Προς έλεγχο</span>':''}${gapped?'<span class="tag">Κρυμμένες ώρες</span>':''}${!available(c)?'<span class="tag">Χωρίς ώρες</span>':''}${noLab?`<button class="tag warn tag-action" data-detail="${esc(c.id)}">Διάλεξε εργαστήριο</button>`:''}${missing.length?`<span class="tag warn">${plural(missing.length,'προαπαιτούμενο','προαπαιτούμενα')} προς έλεγχο</span>`:''}</div></div><button class="course-add" data-toggle="${esc(c.id)}" aria-label="${selected?'Αφαίρεση':'Προσθήκη'}: ${esc(c.name)}" aria-pressed="${selected}">${icon(selected?'minus':'plus')}</button>${filter==='all'||filter==='passed'?`<label class="course-pass"><input type="checkbox" data-passed="${esc(c.id)}" ${passed?'checked':''}>Το έχω περάσει</label>`:''}</article>`;}),box=$('courseList');
 // A toggle changes a row or two: while the list shows the same courses in the same order, only the rows whose markup
 // changed are replaced, so the rest of the list keeps its layout.
 if(rows.length&&rows.length===shownRows.length&&list.every((c,i)=>box.children[i]?.dataset.course===c.id))rows.forEach((html,i)=>{if(html!==shownRows[i])box.children[i].outerHTML=html;});
 else box.innerHTML=rows.join('')||`<div class="no-results">${noResults(filter,q,sem)}</div>`;
 shownRows=rows;
 linkedCourse='';
 box.querySelectorAll('.course.is-linked').forEach(el=>el.classList.remove('is-linked'));
 // Focus stays on its control; if that row left the list, it moves to the row that took its place.
 if(focusKey)($('courseList').querySelector(`[data-${focusKey}="${CSS.escape(focused.dataset[focusKey])}"]`)||box.children[Math.min(focusRow,box.children.length-1)]?.querySelector('[data-toggle]')||$('search')).focus({preventScroll:true});
 hoveredCourse=finePointer.matches?($('courseList').querySelector('.course:hover')?.dataset.course||''):'';
 highlightCourse();
}
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
const finePointer=matchMedia('(hover: hover) and (pointer: fine)');
// The strong ease-out, read from styles.css (--ease) so the JS exits never drift from the CSS ones.
const rootStyle=getComputedStyle(document.documentElement),EASE=rootStyle.getPropertyValue('--ease').trim();
const EASE_IN_OUT=rootStyle.getPropertyValue('--ease-in-out').trim()||'cubic-bezier(.77,0,.175,1)';
// Spring curve for entrances and moves (--spring, which styles.css already falls back to the ease-out on older engines).
const SPRING=rootStyle.getPropertyValue('--spring').trim();
let justToggled='',renderedSeason='',instantRender=false;
const heroSub=document.querySelector('.hero-sub'),heroDefault=heroSub.textContent;
// Now and next: the hero card and the week's now-line, repainted on each minute boundary without re-rendering the week.
let liveEvents=[],gridRange=[0,1],nowTimer=0,renderedDay=-1,heroCard=null;
const NOW_WORDS={now:'Τώρα',next:'Επόμενο'},phoneLayout=matchMedia('(max-width:860px)'),heroCta=document.querySelector('.hero-cta');
function unmark(block){
 block.classList.remove('is-now','is-next');block.querySelector('.event-state')?.remove();
 if(block.dataset.mark){block.setAttribute('aria-label',block.dataset.label);delete block.dataset.label;delete block.dataset.mark;}
}
// Marks today's running and next meetings in place: a class, a label in the time line, and the state for screen readers.
function markNow(marks){
 for(const block of $('calendar').querySelectorAll('.meeting')){
  const kind=marks.get(block.dataset.event)||'',was=block.dataset.mark||'';
  if(kind===was)continue;
  unmark(block);
  if(!kind)continue;
  const tag=document.createElement('span');tag.className='event-state';tag.setAttribute('aria-hidden','true');tag.textContent=NOW_WORDS[kind];
  block.querySelector('.event-time>span').after(tag);
  block.classList.add('is-'+kind);block.dataset.mark=kind;block.dataset.label=block.getAttribute('aria-label');block.setAttribute('aria-label',`${block.dataset.label}, ${NOW_WORDS[kind].toLowerCase()}`);
 }
}
// Now and next: the hero card, the now-line and the block marks, repainted on each minute boundary without re-rendering the week.
function paintNow(){
 const date=new Date(),day=(date.getDay()+6)%7,minute=date.getHours()*60+date.getMinutes();
 // Past midnight the today pill and wash are stale: render once to move them.
 if(renderedDay>=0&&day!==renderedDay){render();return;}
 const live=chosen().length&&inTeachingPeriod(state.season,date),line=$('calendar').querySelector('.now-line');
 if(line){line.hidden=!live||minute<gridRange[0]||minute>gridRange[1];line.style.top=(minute-gridRange[0])/(gridRange[1]-gridRange[0])*100+'%';}
 // On the phone the hero button lands on today's heading in the agenda instead of the top of the planner.
 heroCta?.setAttribute('href',live&&phoneLayout.matches&&!$('calendarWrap').hidden&&$('todayHead')?'#todayHead':'#planner');
 const found=live?nowAndNext(liveEvents,date):{now:[],next:[],minutesToNext:null};
 markNow(nowMarks(found));
 paintCard(nextCard(found,date,id=>course(id)?.name,time));
}
// The card is built once, updated in place on each minute and removed when there is nothing to show. The big number is
// hidden from screen readers (a prime reads badly); a spoken line in the text column says the same in words.
function paintCard(model){
 if(!model){heroCard?.remove();heroCard=null;return;}
 if(!heroCard){
  heroCard=document.createElement('div');heroCard.className='next-card';
  heroCard.innerHTML='<div class="nc-text"><span class="nc-label"><i class="nc-dot" aria-hidden="true"></i><span class="nc-label-text"></span></span><b class="nc-name"></b><span class="nc-meta"></span><span class="sr-only"></span></div><div class="nc-num" aria-hidden="true"></div><div class="nc-track" aria-hidden="true"><i></i></div>';
  heroSub.after(heroCard);
 }
 heroCard.dataset.kind=model.kind;
 const part=name=>heroCard.querySelector('.nc-'+name),num=part('num');
 // Word joiners around the dash keep the time range ("09:00–11:00") on one line.
 part('label-text').textContent=model.label;part('name').textContent=model.names;part('name').title=model.names;part('meta').textContent=model.meta.replace('–','\u2060–\u2060');
 const prev=num.dataset.prev;
 if(prev!==model.number){
  num.textContent=model.number;
  if(model.prime){const em=document.createElement('em');em.textContent='′';num.append(em);}
  if(prev!==undefined&&!reducedMotion.matches)num.animate([{opacity:.32,transform:'translateY(18%) scale(.96)'},{opacity:1,transform:'none'}],{duration:260,easing:SPRING});
  num.dataset.prev=model.number;
 }
 heroCard.querySelector('.sr-only').textContent=model.prime?` ${model.kind==='now'?'ακόμα':'σε'} ${model.number} ${model.number==='1'?'λεπτό':'λεπτά'}`:'';
 part('track').hidden=model.progress===null;
 if(model.progress!==null)heroCard.style.setProperty('--p',model.progress);
}
function scheduleNow(){
 clearTimeout(nowTimer);nowTimer=0;
 if(!chosen().length||document.hidden)return;
 nowTimer=setTimeout(()=>{paintNow();scheduleNow();},60000-Date.now()%60000+50);
}
document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(nowTimer);nowTimer=0;}else if(chosen().length){paintNow();scheduleNow();}});
phoneLayout.addEventListener('change',()=>{if(nowTimer)paintNow();});
// Leave the way it came in, then hide; instant under reduced motion. The fill holds the last frame until hidden.
function exit(el,to,hide,duration=160){
 if(reducedMotion.matches){hide();return;}
 const leaving=el.animate(to,{duration,easing:EASE,fill:'forwards'}),done=()=>{hide();leaving.cancel();};
 leaving.finished.then(done,done);
}
// Stat values roll like an odometer: one eased count drives every digit, and a column turns over only while the one
// below it passes from 9 to 0, so 16 to 20 reads 17, 18, 19, 20 and never overshoots. Each reel (styles.css) is a blank
// row and then 0-9 printed twice and a last 0: digit d rests on row 11+d, and the rows either side carry a roll past 9
// or 0 without a jump. A column the number has not reached yet rests on the blank row.
const ROLL=260;
function reelRow(units,place,keep=0){
 const x=units/10**place;
 if(!place)return 11+((x%10)+10)%10;
 const carry=Math.min(1,Math.max(0,(units/10**(place-1))%10-9));
 // A new leading digit turns over from blank to 1 (row 2), the same face as row 12; the ones digit is never blank.
 return place>keep&&units<10**place?2*carry:11+Math.floor(x)%10+carry;
}
function countTo(el,value,suffix=''){
 const to=Number.isFinite(Number(value))?Number(value):0,text=(Number.isInteger(to)?to:Math.round(to*10)/10).toLocaleString('el-GR')+suffix,shape=text.replace(/\d/g,'0');
 if(el.dataset.text===text)return;
 el.dataset.text=text;
 let odo=el.querySelector('.odo');
 if(odo?.dataset.shape!==shape){
  el.innerHTML=`<span class="sr-only">${esc(text)}</span><span class="odo" aria-hidden="true" data-shape="${esc(shape)}">${[...text].map(ch=>/\d/.test(ch)?'<span class="digit"><span></span></span>':`<span>${esc(ch)}</span>`).join('')}</span>`;
  odo=el.querySelector('.odo');
 }else el.firstElementChild.textContent=text;
 // Columns by place, ones (or tenths) first; a decimal comma counts in tenths.
 const reels=[...odo.querySelectorAll('.digit>span')].reverse(),scale=/,\d/.test(text)?10:1;
 const from=el.rollAt??0,show=v=>{el.rollAt=v;reels.forEach((r,i)=>r.style.setProperty('--n',reelRow(v*scale,i,scale===10?1:0)));};
 cancelAnimationFrame(el.roll);
 if(instantRender||reducedMotion.matches||from===to){show(to);return;}
 let t0=0;
 const step=now=>{
  t0||=now;
  const k=Math.min(1,(now-t0)/ROLL);
  show(k<1?from+(to-from)*(1-(1-k)**4):to);
  if(k<1)el.roll=requestAnimationFrame(step);
 };
 show(from);el.roll=requestAnimationFrame(step);
}
// Each stat's bar (wide layout, styles.css): its height from the value, a quieter fill at zero.
const BAR_MAX={count:10,hours:40,conflict:5,credits:40};
function setBar(id,value,max){const el=$(id);el.style.setProperty('--lvl',barLevel(value,max));el.parentElement.classList.toggle('is-zero',!value);}
// A course just added flies from its row swatch into each new slot of the week.
const FLIGHT=290,FLIGHT_STEPS=18,FLIGHT_STAGGER=45;
function fly(block,delay,enteringSet){
 const mark=$('courseList').querySelector(`[data-course="${CSS.escape(block.dataset.detail)}"] .link-mark`);
 if(!mark)return false;
 // Only fly to a slot the student can actually see: not under the header, a drawer or the phone sheet.
 const center=block.getBoundingClientRect(),hit=document.elementFromPoint(center.left+center.width/2,center.top+center.height/2);
 if(!hit||!block.contains(hit))return false;
 const from=mark.getBoundingClientRect(),to=center,view=$('calendarWrap').getBoundingClientRect();
 const visible=r=>r.width>0&&r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth;
 if(!visible(from)||!visible(to)||to.left<view.left-1||to.right>view.right+1)return false;
 const ghost=document.createElement('div'),wrap=document.createElement('div'),shadow=document.createElement('i'),card=document.createElement('i'),dot=document.createElement('b');
 ghost.className='flight';ghost.setAttribute('aria-hidden','true');ghost.dataset.course=block.dataset.detail;ghost.dataset.season=state.season;
 ghost.style.cssText=`left:${to.left}px;top:${to.top}px;width:${to.width}px;height:${to.height}px;--event-color:${block.style.getPropertyValue('--event-color')}`;
 const fill=getComputedStyle(block).backgroundColor,radius=getComputedStyle(block).borderRadius;
 wrap.style.cssText='position:relative;width:100%;height:100%';
 shadow.className='flight-shadow';shadow.setAttribute('aria-hidden','true');shadow.style.cssText=`position:absolute;inset:0;border-radius:${radius};opacity:0;pointer-events:none`;
 card.className='flight-block';card.style.cssText=`position:absolute;inset:0;background-color:${fill};border-radius:${radius};opacity:0`;
 dot.className='flight-dot';dot.style.cssText=`position:absolute;inset:0;background-color:${block.style.getPropertyValue('--event-color')};border-radius:50%`;
 wrap.append(shadow,card,dot);ghost.append(wrap);document.body.append(ghost);
 // One arc, sampled into keyframes with perspective and velocity-aligned tilt so the swatch's dot leaves the list
 // sideways and only opens out to the block's size over the last part of the way.
 const sx=from.left+from.width/2-to.left-to.width/2,sy=from.top+from.height/2-to.top-to.height/2,cx=sx*.4,cy=sy;
 const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
 const frames=[];
 for(let n=0;n<=FLIGHT_STEPS;n++){
  const u=n/FLIGHT_STEPS,v=1-u,t=Math.min(1,Math.max(0,(u-.35)/.65)),open=t*t*(3-2*t);
  const x=v*v*sx+2*v*u*cx,y=v*v*sy+2*v*u*cy;
  const vx=2*v*(cx-sx)-2*u*cx,vy=2*v*(cy-sy)-2*u*cy,arc=Math.sin(Math.PI*u);
  const ry=clamp(vx/36,-16,16)*arc,rx=clamp(-vy/36,-14,14)*arc,swell=1+0.09*arc*open;
  const w=(from.width+(to.width-from.width)*open)/to.width*swell,h=(from.height+(to.height-from.height)*open)/to.height*swell;
  frames.push({offset:u,transform:`perspective(800px) translate(${x}px,${y}px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(${w.toFixed(4)},${h.toFixed(4)})`});
 }
 // Two GPU-only layers crossfade from solid circular dot to block fill and corners, avoiding border-radius/color repaints.
 const timing={duration:FLIGHT,delay,easing:EASE_IN_OUT,fill:'both'};
 wrap.animate(frames,timing);
 shadow.animate([{offset:0,opacity:0,transform:'translateY(0) scale(.92)'},{offset:.48,opacity:.95,transform:'translateY(14px) scale(1.04)'},{offset:1,opacity:0,transform:'translateY(0) scale(1)'}],timing);
 dot.animate([{offset:0,opacity:1},{offset:.3,opacity:1},{offset:.75,opacity:0},{offset:1,opacity:0}],timing);
 card.animate([{offset:0,opacity:0},{offset:.3,opacity:0},{offset:.75,opacity:1},{offset:1,opacity:1}],timing);
 // Landed, the block squashes softly into its slot while the flight thins away over it.
 block.animate({opacity:[0,1]},{duration:1,delay:delay+FLIGHT-1,fill:'backwards'});
 block.animate([{offset:0,scale:'1.04 0.92'},{offset:.45,scale:'0.985 1.022'},{offset:1,scale:'1 1'}],{duration:220,delay:delay+FLIGHT-8,easing:SPRING});
 // Sympathetic micro-nudge on nearby resting blocks in the same day column.
 const col=block.closest('.day-column');
 if(col){
  const bc=to.top+to.height/2;
  for(const sib of col.querySelectorAll('.meeting')){
   if(sib===block||enteringSet?.has(sib))continue;
   const sr=sib.getBoundingClientRect();
   if(!sr.width||!sr.height)continue;
   const dc=sr.top+sr.height/2-bc;
   if(Math.abs(dc)>220)continue;
   const dir=dc>=0?1:-1,amp=1.5+3.5*(1-Math.abs(dc)/220);
   sib.animate([{offset:0,translate:'0 0'},{offset:.3,translate:`0 ${(dir*amp).toFixed(2)}px`},{offset:1,translate:'0 0'}],{duration:340,delay:delay+FLIGHT-6,easing:SPRING});
  }
 }
 ghost.animate({opacity:[1,0]},{duration:100,delay:delay+FLIGHT,easing:EASE,fill:'backwards'}).finished.then(()=>ghost.remove(),()=>ghost.remove());
 return true;
}
// One landing for the planner's blocks, the same as a 3D tile dealt onto the planner (stamp() in week3d.js): seen from
// above, a block arrives a touch larger and presses down to size. Blocks are dealt Monday to Friday, DEAL ms apart.
const DEAL=40;
// It comes down from the floating shadow to lie flat, so it reads as landing rather than zooming. The shadow fades on
// its own layer (.meeting::after): animating box-shadow itself would repaint every landing block on every frame.
function stampIn(block,delay){
 const timing={duration:240,delay,easing:EASE,fill:'backwards'};
 block.animate([{opacity:0,transform:'scale(1.1)'},{opacity:1,transform:'none'}],timing);
 block.animate([{opacity:1},{opacity:0}],{...timing,pseudoElement:'::after'});
}
// The empty week's card opens out into the week: a copy of it grows from where it stood to the grid's frame (the part
// on screen) and dissolves as the day columns fade in under it, its words leaving first, so the first blocks are dealt
// onto the grid the card became rather than replacing it in a cut.
function unfold(card,from,to){
 const bottom=Math.min(to.bottom,innerHeight);
 if(!from.width||!to.width||bottom<=to.top)return;
 const ghost=card.cloneNode(true);
 ghost.removeAttribute('id');ghost.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'));
 ghost.hidden=false;ghost.inert=true;ghost.setAttribute('aria-hidden','true');ghost.className='empty-state unfolding';
 ghost.style.cssText=`left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px`;
 document.body.append(ghost);
 const x=to.left-from.left,y=to.top-from.top,sx=to.width/from.width,sy=(bottom-to.top)/from.height;
 // The panel grows on an ease-in-out, so it has barely moved while the words fade and they never visibly stretch; it
 // thins steadily from the start, so it never stands over the grid as an empty veil while the first blocks land.
 const grow=ghost.animate({transform:['none',`translate(${x}px,${y}px) scale(${sx},${sy})`]},{duration:260,easing:EASE_IN_OUT,fill:'forwards'});
 ghost.animate({opacity:[1,0]},{duration:200,delay:60,easing:EASE,fill:'forwards'});
 for(const part of ghost.children)part.animate({opacity:[1,0]},{duration:110,easing:EASE,fill:'forwards'});
 grow.finished.then(()=>ghost.remove(),()=>ghost.remove());
}
// A removed block lifts away where it stood: it rises a touch toward the viewer as it fades. It is the detached block
// itself, so it looks exactly as it did.
function leave(block,rect,delay=0){
 if(!rect?.width)return;
 const ghost=document.createElement('div');
 ghost.className='leaving';ghost.inert=true;
 ghost.style.cssText=`left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px`;
 // Important, to beat the phone agenda's auto-sized blocks.
 for(const [key,value] of Object.entries({top:'0',left:'0',width:'100%',height:'100%'}))block.style.setProperty(key,value,'important');
 ghost.append(block);document.body.append(ghost);
 // The fade runs on a plain ease so it stays readable; on the ease-out it would be gone in two frames.
 const fade=ghost.animate({opacity:0},{duration:180,delay,easing:'ease',fill:'forwards'});
 ghost.animate({transform:'perspective(700px) rotateX(2deg) scale(1.04)'},{duration:180,delay,easing:EASE,fill:'forwards'});
 fade.finished.then(()=>ghost.remove(),()=>ghost.remove());
}
// Course details grow out of the block or title that opened them.
let morphing=false;
function morphOpen(trigger,id){
 const dialog=$('courseDialog'),root=document.documentElement;
 if(dialog.open||morphing||!document.startViewTransition||reducedMotion.matches||printLayoutActive){openDetail(id);return;}
 morphing=true;
 root.dataset.vt='detail';trigger.style.viewTransitionName='course-detail';
 try{
  const transition=document.startViewTransition(()=>{trigger.style.viewTransitionName='';openDetail(id);dialog.style.viewTransitionName='course-detail';});
  // data-vt stays until the dialog closes: dropping it here would re-arm dialog[open]'s entrance and play it a second time.
  transition.ready.catch(()=>{});
  transition.finished.catch(()=>{}).finally(()=>{morphing=false;dialog.style.viewTransitionName='';trigger.style.viewTransitionName='';});
 }catch{
  morphing=false;delete root.dataset.vt;trigger.style.viewTransitionName='';dialog.style.viewTransitionName='';openDetail(id);
 }
}
let printLayoutActive=false,hoveredCourse='',linkedCourse='';
function setLinkedCourse(id){
 if(id===linkedCourse)return;
 if(linkedCourse)$('courseList').querySelector(`[data-course="${CSS.escape(linkedCourse)}"]`)?.classList.remove('is-linked');
 linkedCourse=id;
 if(id)$('courseList').querySelector(`[data-course="${CSS.escape(id)}"]`)?.classList.add('is-linked');
}
function highlightCourse(){
 const id=hoveredCourse||document.activeElement.closest('.course')?.dataset.course;
 for(const block of $('calendar').querySelectorAll('.meeting'))block.classList.toggle('course-highlight',block.dataset.detail===id);
}
function fitCalendar(){
 const calendar=$('calendar'),wrap=$('calendarWrap'),panel=wrap.closest('.schedule-panel'),sheet=panel.parentElement;
 const printing=printLayoutActive||matchMedia('print').matches;
 // Red margin notes move beside the sheet only when the whole week still fits next to them.
 // Day columns are equal, so the busiest day sets the width every column needs (150px per lane).
 const aside=!printing&&panel.clientWidth-320>=54+5*(Number(calendar.style.getPropertyValue('--lane-max'))||1)*150+40;
 if(panel.classList.contains('notes-aside')!==aside){panel.classList.toggle('notes-aside',aside);if(aside)$('checks').open=true;const summary=$('checks').firstElementChild;summary.tabIndex=aside?-1:0;if(aside)summary.setAttribute('aria-disabled','true');else summary.removeAttribute('aria-disabled');}
 panel.style.removeProperty('--print-scale');
 panel.style.removeProperty('--print-width');
 if(printing){
  // Lay out full titles first, then shrink the complete panel to the A4 sheet.
  const lanes=Number(calendar.style.getPropertyValue('--lane-total'))||5;
  panel.style.setProperty('--print-width',Math.max(sheet.clientWidth,46+lanes*90)+'px');
 }
 calendar.style.removeProperty('--hour');
 if(!wrap.hidden){
  const hours=Number(calendar.style.getPropertyValue('--hours'));
  let hour=calendar.querySelector('.day-column').offsetHeight/hours,need=0;
  // Measure natural card content so short lessons grow the shared time scale too.
  calendar.classList.add('measuring');
  const meetingBlocks=calendar.querySelectorAll('.meeting');
  let inset=0;
  if(meetingBlocks.length){
   const css=getComputedStyle(meetingBlocks[0]);
   inset=['paddingTop','paddingBottom','borderTopWidth','borderBottomWidth'].reduce((sum,key)=>sum+parseFloat(css[key]),0);
  }
  for(const block of meetingBlocks){
   const required=block.querySelector('.meeting-content').offsetHeight+inset+5;
   need=Math.max(need,required*60/Number(block.dataset.duration));
  }
  // Capped: one very short lesson must not stretch the whole week (short blocks drop their room in styles.css).
 hour=Math.max(hour,Math.min(need,110));
  calendar.style.setProperty('--hour',Math.ceil(hour)+'px');
  calendar.classList.remove('measuring');
  if(printing){
   const rest=panel.offsetHeight-calendar.querySelector('.day-column').offsetHeight;
   // Never below what the blocks' text needs; the zoom below absorbs any remainder.
   calendar.style.setProperty('--hour',Math.ceil(Math.max(need,Math.min(hour,(sheet.clientHeight-rest)/hours)))+'px');
  }
 }
 if(printing){
  // Widen the sheet by the height-driven zoom so the zoomed week still spans the page width.
  const fitHeight=Math.min(1,sheet.clientHeight/panel.offsetHeight);
  if(fitHeight<1)panel.style.setProperty('--print-width',panel.offsetWidth/fitHeight+'px');
  const scale=Math.min(1,sheet.clientWidth/panel.offsetWidth,sheet.clientHeight/panel.offsetHeight);
  panel.style.setProperty('--print-scale',String(Math.floor(scale*100000)/100000));
 }
}
// Beside the sheet the checks stay open: the summary is a heading there, not a toggle (keyboard included).
$('checks').firstElementChild.onclick=event=>{if(event.currentTarget.closest('.notes-aside'))event.preventDefault();};
// The skip link hands keyboard focus to the planner (smooth scrolling takes over the jump itself).
document.querySelector('.skip').addEventListener('click',()=>$('planner').focus({preventScroll:true}));
// The names of the courses a meeting overlaps, each once.
function clashNames(partners,eventsById,id){return [...new Set((partners.get(id)||[]).map(other=>course(eventsById.get(other)?.courseId)?.name).filter(Boolean))];}
// The week is patched, not rebuilt: its frame (heads, axis, day columns) is built once a day and each block is kept by
// its data-event, so a block that stays is the same element (focus, hover tilt, a landing under way) and can slide.
const drawn=new WeakMap(),shown=new WeakMap(),moves=new WeakMap();
let frameDay=-1;
function patch(el,html){if(drawn.get(el)!==html){drawn.set(el,html);el.innerHTML=html;}}
function weekFrame(today){
 if(frameDay===today)return;
 frameDay=today;
 $('calendar').innerHTML='<div class="day-head time-head">Ώρα</div><div class="time-axis"></div>'+DAYS.map((d,i)=>`<div class="day-group" data-day-col="${i}"><div class="day-head${i===today?' today':''}"${i===today?' id="todayHead" title="Σήμερα"':''}></div><div class="day-column${i===today?' today':''}">${i===today?'<span class="now-line" aria-hidden="true"></span>':''}</div></div>`).join('');
}
// Only what changed is written. A change clears the now/next mark first; paintNow puts it back.
function drawBlock(block,b){
 const key=JSON.stringify([b.conflict,b.review,b.attrs,b.style]);
 if(shown.get(block)===key&&drawn.get(block)===b.content)return;
 unmark(block);
 if(shown.get(block)!==key){
  shown.set(block,key);block.classList.toggle('conflict',b.conflict);block.classList.toggle('review',b.review);
  for(const [name,value] of Object.entries(b.attrs))block.setAttribute(name,value);
  // One property at a time: --dealt (week3d.js) and the hover tilt's --rx/--ry stay.
  for(const [name,value] of Object.entries(b.style))block.style.setProperty(name,value);
 }
 patch(block,b.content);
}
function renderSchedule(){
 // A flight whose course was removed (or whose season was left) mid-air must not land in an empty slot.
 for(const ghost of document.querySelectorAll('.flight'))if(ghost.dataset.season!==state.season||!chosen().includes(ghost.dataset.course))ghost.remove();
 // While the 3D week stands in for the planner's blocks (mid-scroll, week3d.js holds --blocks below 1), the change
 // lands in 3D alone: the hidden 2D blocks do not animate too.
 const wrap=$('calendarWrap'),covered3d=parseFloat(wrap.style.getPropertyValue('--blocks')||'1')<1&&!document.body.classList.contains('rail-open')&&!wrap.matches(':focus-within');
 const animate=!instantRender&&!reducedMotion.matches&&!printLayoutActive&&!matchMedia('print').matches&&!covered3d;
 // Within a season, removed blocks lift away and new overlaps pulse. A season switch re-deals the week: the old blocks
 // lift away together, then the new season's are dealt in, the whole deal held to about half a second.
 const was=renderedSeason,sameSeason=was===state.season,swap=animate&&was!==''&&!sameSeason;renderedSeason=state.season;
 const calendar=$('calendar'),existing=new Map([...calendar.querySelectorAll('.meeting')].map(b=>[b.dataset.event,b])),blocks=animate?[...existing.values()]:[];
 const previous=new Map(blocks.map(b=>[b.dataset.event,b.getBoundingClientRect()])),wasConflict=new Set(blocks.filter(b=>b.classList.contains('conflict')).map(b=>b.dataset.event));
 // Read where a sliding block is, then drop its slide: the next one starts from there.
 for(const b of existing.values())moves.get(b)?.cancel();
 const events=activeEvents(),pairs=conflicts(events),conflictIds=new Set(pairs.flat().map(e=>e.id)),hadConflicts=parseInt($('conflictStat').dataset.text)>0;
 document.querySelector('.stats').classList.toggle('is-empty',!chosen().length);
 $('conflictJump').setAttribute('aria-label',`Επικαλύψεις: ${pairs.length}. Μετάβαση στον έλεγχο προγράμματος`);
 heroSub.textContent=chosen().length?`${plural(chosen().length,'μάθημα','μαθήματα')} · ${hoursText(Math.round(contactMinutes(events)/6)/10)} · ${pairs.length?plural(pairs.length,'επικάλυψη','επικαλύψεις'):'χωρίς επικαλύψεις'}.`:heroDefault;
 liveEvents=events;
 // A course whose lab is not in the program says so on its own blocks (also on the printed sheet) and in its rail row.
 const noLab=new Set(chosen().map(course).filter(c=>c&&needsLab(c)).map(c=>c.id));
 if(hadConflicts&&!pairs.length&&animate){
  const stat=$('conflictStat');
  stat.classList.remove('is-cleared');void stat.offsetWidth;stat.classList.add('is-cleared');
  stat.animate([{transform:'scale(1)',transformOrigin:'left center'},{offset:.35,transform:'scale(1.09)',transformOrigin:'left center'},{offset:.72,transform:'scale(.98)',transformOrigin:'left center'},{transform:'scale(1)',transformOrigin:'left center'}],{duration:360,easing:SPRING});
  clearTimeout(stat._clearTimer);
  const clear=()=>{stat.classList.remove('is-cleared');clearTimeout(stat._clearTimer);};
  stat.addEventListener('animationend',clear,{once:true});
  stat._clearTimer=setTimeout(clear,600);
 }
 countTo($('countStat'),chosen().length);countTo($('hoursStat'),Math.round(contactMinutes(events)/6)/10);countTo($('conflictStat'),pairs.length);$('conflictStat').classList.toggle('has-conflict',!!pairs.length);
 setBar('countStat',chosen().length,BAR_MAX.count);setBar('hoursStat',Math.round(contactMinutes(events)/6)/10,BAR_MAX.hours);setBar('conflictStat',pairs.length,BAR_MAX.conflict);
 const reviewCount=chosen().filter(id=>state.review.includes(id)).length,passedCount=chosen().filter(id=>state.passed.includes(id)&&!state.review.includes(id)).length;
 $('countBreakdown').hidden=reviewCount+passedCount===0;
 $('countBreakdown').textContent=reviewCount+passedCount?`${declaration().length}${reviewCount+passedCount?' προς δήλωση':''}${reviewCount?' + '+reviewCount+' προς έλεγχο':''}${passedCount?' + '+passedCount+(passedCount===1?' περασμένο':' περασμένα'):''}`:'';
 
 // The first course of an empty week brings the grid in with a fade (opacity only, so flights still land on their slots),
 // as the empty card opens out into it (unfold).
 const arriving=animate&&was!==''&&wrap.hidden&&events.length>0,card=arriving&&$('emptyState').getBoundingClientRect();
 $('emptyState').hidden=events.length>0;wrap.hidden=events.length===0;
 if(arriving)$('calendar').animate([{opacity:0},{opacity:1}],{duration:240,delay:60,easing:EASE,fill:'backwards'});
 if(!events.length){
  const unpublished=data[state.season].published===false;
  $('emptyState').querySelector('h3').textContent=chosen().length?'Οι επιλογές σου κρατήθηκαν.':unpublished?`Το ${seasonName()} δεν έχει δημοσιευτεί ακόμα.`:'Πρώτα, τα μαθήματά σου.';
  $('emptyState').querySelector('p').innerHTML=chosen().length?'Δεν υπάρχουν ενεργές ώρες για τις επιλογές σου.<br>Έλεγξε τη διαθεσιμότητα και τις συναντήσεις κάθε μαθήματος.':unpublished?'Μπορείς να διαλέγεις ήδη από τον πλήρη κατάλογο.<br>Οι ώρες θα μπουν εδώ μόλις δημοσιευτούν.':'<span class="help-wide">Πάτησε + στη λίστα μαθημάτων.</span><span class="help-phone">Πάτησε «Μαθήματα» και διάλεξε.</span><br>Οι ώρες και οι αίθουσες θα μπουν αυτόματα εδώ.';
 }
 const min=Math.min(9*60,...events.map(e=>Math.floor(e.start/60)*60)),max=Math.max(22*60,...events.map(e=>Math.ceil(e.end/60)*60));
 const hours=(max-min)/60;$('calendar').style.setProperty('--hours',hours);
 const today=renderedDay=(new Date().getDay()+6)%7;gridRange=[min,max];
 weekFrame(today);
 const heads=calendar.querySelectorAll('.day-head:not(.time-head)'),cols=calendar.querySelectorAll('.day-column');
 const dayEvents=[[],[],[],[],[]];for(const e of events)dayEvents[e.day].push(e);
 DAYS.forEach((d,i)=>{const day=dayEvents[i];patch(heads[i],`<b>${d}</b><small>${i===today?'<span class="today-word">Σήμερα</span>':''}${plural(day.length,'συνάντηση','συναντήσεις')} · ${hoursText(contactMinutes(day)/60)}</small>`);});
 patch(calendar.querySelector('.time-axis'),Array.from({length:hours+1},(_,i)=>`<span class="time-tick" style="top:${i/hours*100}%">${time(min+i*60)}</span>`).join(''));
 const rules=Array.from({length:hours},(_,i)=>`<span class="hour-rule" style="top:${i/hours*100}%"></span>`).join('');
 const laidOut=layoutEvents(events),partners=partnersOf(pairs),drawable=laidOut.filter(e=>course(e.courseId)),ids=new Set(drawable.map(e=>e.id)),eventsById=new Map(events.map(e=>[e.id,e]));
 const dayDrawable=[[],[],[],[],[]];for(const e of drawable)dayDrawable[e.day].push(e);
 // Gone blocks leave the columns before anything is measured (in the phone agenda they would still take room).
 const gone=[...existing.values()].filter(b=>!ids.has(b.dataset.event));
 for(const b of gone)b.remove();
 cols.forEach((col,d)=>{
  if(drawn.get(col)!==rules){drawn.set(col,rules);col.querySelectorAll('.hour-rule').forEach(rule=>rule.remove());col.insertAdjacentHTML('afterbegin',rules);}
  // In the day's order (the phone agenda's reading order too), moving only the blocks that are out of place.
  let at=col.querySelector('.meeting');
  for(const e of dayDrawable[d]){
   const c=course(e.courseId),color=baseColor(c),dark=mixDark(color),review=state.review.includes(c.id),conflict=conflictIds.has(e.id),clash=clashNames(partners,eventsById,e.id);
   const detail=[`${DAYS[d]} ${time(e.start)}–${time(e.end)}`,c.name,e.type,e.room,e.teacher,clash.length?`επικάλυψη με ${clash.join(' και ')}`:'',review?'προς έλεγχο':'',noLab.has(c.id)?NO_LAB_DETAIL:''].filter(Boolean).join(', ');
   let block=existing.get(e.id);
   if(!block){block=document.createElement('button');block.className='meeting';}
   drawBlock(block,{conflict,review,
    attrs:{'data-detail':c.id,'data-duration':e.end-e.start,'data-event':e.id,'data-partners':(partners.get(e.id)||[]).join(' '),title:detail,'aria-label':detail},
    style:{top:`calc(${(e.start-min)/(max-min)*100}% + 2px)`,height:`calc(${(e.end-e.start)/(max-min)*100}% - 4px)`,left:`calc(${e.lane/e.lanes*100}% + 3px)`,width:`calc(${100/e.lanes}% - 6px)`,'--event-color':color,'--event-tint-light':tintLight(color)+'%','--event-tint-dark':tintDark(color)+'%','--event-on':onColor(color),'--event-on-dark':onColor(dark),'--event-dim':quietText(color),'--event-dim-dark':quietText(dark)},
    content:`<span class="meeting-content"><span class="event-head"><span class="event-time"><span>${time(e.start)}<span class="event-end">–${time(e.end)}</span></span>${conflict?icon('warn'):''}</span><strong class="event-code">${esc(c.id).replace(/^(\D+)(?=\d)/,prefix=>`<span class="code-pre">${prefix}</span>`)}</strong></span><strong class="full-title">${esc(hyphenate(c.name))}</strong><span class="event-room"><span class="event-type">${esc(e.type)}${e.type&&e.room?' · ':''}</span>${esc(e.room)}</span><span class="event-teacher">${esc(e.teacher)}</span>${clash.length?`<span class="event-clash">Επικάλυψη με ${esc(clash.join(' και '))}</span>`:''}${noLab.has(c.id)?`<span class="lab-foot"><span class="lab-pill">${NO_LAB}</span></span>`:''}</span>`});
   if(block===at)at=at.nextElementSibling;else col.insertBefore(block,at);
  }
 });
 // Day columns stay equal (styles.css); the lane total only sizes the print sheet and the notes-aside check.
 const dayLanes=[0,1,2,3,4].map(d=>Math.max(1,...dayDrawable[d].map(e=>e.lanes)));
 dayLanes.forEach((n,i)=>$('calendar').style.setProperty('--w'+i,n+'fr'));
 $('calendar').style.setProperty('--lane-total',dayLanes.reduce((a,b)=>a+b,0));
 $('calendar').style.setProperty('--lane-max',Math.max(...dayLanes));
 const legendCourses=chosen().map(course).filter(Boolean),seen=new Set();
 document.querySelector('.legend-bar').hidden=!legendCourses.length;
 $('legend').innerHTML=legendCourses.filter(c=>{const key=colorKey(c);if(seen.has(key))return false;seen.add(key);return true;}).map(c=>`<label class="legend-item" style="--legend-bg:${esc(baseColor(c))}"${state.colorMode==='course'?` title="${esc(c.id+' · '+c.name)}"`:''}><span class="color-swatch" aria-hidden="true" style="background:${esc(baseColor(c))}"></span><input type="color" value="${esc(baseColor(c))}" data-color="${esc(colorKey(c))}" aria-label="Χρώμα ${esc(state.colorMode==='course'?c.id+' '+c.name:c.semester+'ου εξαμήνου')}"><span>${state.colorMode==='course'?`${esc(c.id)}<span class="legend-name"> · ${esc(c.name)}</span>`:esc(c.semester+'ο εξάμηνο')}</span></label>`).join('')+(state.review.some(id=>chosen().includes(id))?'<span class="legend-item"><span class="legend-hatch" aria-hidden="true"></span>Προς έλεγχο</span>':'')+(pairs.length?'<span class="legend-item"><span class="legend-conflict" aria-hidden="true"></span>Κόκκινο περίγραμμα: επικάλυψη</span>':'');
 renderChecks(pairs);
 fitCalendar();
 highlightCourse();
 paintNow();scheduleNow();
 // The hero's 3D week (assets/week3d.js) rebuilds from this model.
 window.weekModel={min,max,events:laidOut.map(e=>{const c=course(e.courseId);return c&&{id:e.id,course:c.id,name:c.name,day:e.day,start:e.start,end:e.end,lane:e.lane,lanes:e.lanes,room:e.room,type:e.type,color:baseColor(c),conflict:conflictIds.has(e.id),review:state.review.includes(c.id)};}).filter(Boolean)};
 document.dispatchEvent(new Event('weekmodel'));
 // The sign-off is built from the week's own tiles: its blocks take the lessons' colours, Monday to Friday, each as
 // tall as its lesson is long. With no lessons they keep their plain grey.
 const lessons=window.weekModel.events.slice().sort((a,b)=>a.day-b.day||a.start-b.start),longest=Math.max(60,...lessons.map(e=>e.end-e.start));
 document.querySelectorAll('.sign-off b:not(.stop)').forEach((el,i)=>{
  const e=lessons[i%Math.max(1,lessons.length)];
  el.style.setProperty('--c',e?e.color:'');el.style.setProperty('--h',e?(.6+.4*(e.end-e.start)/longest).toFixed(2):'');
 });
 // landing: when the last newcomer arrives (a flight lands after FLIGHT ms and thins away over 140ms; a dealt block
 // lands ~150ms past its stagger).
 const all=[...$('calendar').querySelectorAll('.meeting')],step=swap?Math.min(DEAL,360/Math.max(1,all.length)):DEAL;
 const rects=new Map(),enteringSet=new Set();
 if(animate)for(const block of all){
  const r=block.getBoundingClientRect();
  if(!r.width||!r.height)continue;
  rects.set(block,r);
  const old=previous.get(block.dataset.event);
  if(!(old&&old.width&&old.height))enteringSet.add(block);
 }
 let entering=0,landing=150;const clashing=[],placed=[];
 if(animate)for(const block of all){
  const old=previous.get(block.dataset.event),now=rects.get(block);
  // A block on a day the phone is not showing has no box: nothing to see, so it takes no turn in the deal. One that
  // had no box before (its day just came into view) is dealt in like a newcomer.
  if(!now)continue;
  placed.push(now);
  if(old&&old.width&&old.height){
   const x=old.left-now.left,y=old.top-now.top,sx=old.width/now.width,sy=old.height/now.height;
   if(Math.abs(x)+Math.abs(y)+Math.abs(old.width-now.width)+Math.abs(old.height-now.height)>1)moves.set(block,block.animate([{transform:`translate(${x}px,${y}px) scale(${sx},${sy})`,transformOrigin:'0 0'},{transform:'none',transformOrigin:'0 0'}],{duration:300,easing:SPRING}));
   if(sameSeason&&block.classList.contains('conflict')&&!wasConflict.has(block.dataset.event))clashing.push(block);
  }else{
   // New blocks are dealt in, Monday to Friday (after the old week has lifted away, on a season switch).
   const isToggled=justToggled&&block.dataset.detail===justToggled&&chosen().includes(justToggled);
   const idx=entering++;
   const delay=swap?(phone.matches?0:120)+idx*step:(arriving?60:0)+(isToggled?Math.min(idx,8)*FLIGHT_STAGGER:Math.min(idx,12)*step);
   const flew=isToggled&&fly(block,delay,enteringSet);
   if(!flew)stampIn(block,delay);
   landing=Math.max(landing,delay+(flew?FLIGHT+100:150));
  }
 }
 if(swap&&!phone.matches)gone.forEach((b,i)=>leave(b,previous.get(b.dataset.event),Math.min(i*8,120)));
 if(card)unfold($('emptyState'),card,wrap.getBoundingClientRect());
 // A season with nothing to show waits for the old week to lift away before its card rises, so the two never overlap.
 if(swap&&!events.length&&gone.length)$('emptyState').animate([{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'none'}],{duration:240,delay:phone.matches?0:260,easing:EASE,fill:'backwards'});
 // Already on the week and now overlapping: its red ring pulses once, GPU-only, as the newcomer lands.
 for(const block of clashing)block.animate([{transform:'scale(1)'},{transform:'scale(.975)'},{transform:'scale(1)'}],{duration:280,delay:landing,easing:EASE_IN_OUT});
 // Removed blocks lift away where they stood, unless something moves into that spot (the phone agenda closing the gap,
 // a neighbour widening into a freed lane): the fade would double-expose over it.
 if(animate&&sameSeason&&events.length&&!phone.matches){
  const covered=r=>placed.some(p=>p.left<r.right-2&&p.right>r.left+2&&p.top<r.bottom-2&&p.bottom>r.top+2);
  for(const b of gone){const r=previous.get(b.dataset.event);if(!covered(r))leave(b,r);}
 }
}
function renderChecks(pairs){
 const issues=[],selected=chosen().map(course).filter(Boolean),planned=declaration().map(course).filter(Boolean),plannedIds=planned.map(c=>c.id),review=selected.filter(c=>state.review.includes(c.id)),passed=selected.filter(c=>state.passed.includes(c.id)&&!state.review.includes(c.id)),offer=data.catalog.filter(available);
 const allocatedCourses=[...new Set([...state.passed,...plannedIds])].map(course).filter(Boolean);
 const courseLabel=c=>`${c.name}${state.review.includes(c.id)?' (προς έλεγχο)':''}`;
 for(const c of selected){for(const issue of courseIssues(c))issues.push({group:'course',ids:[c.id],text:`${courseLabel(c)}: ${issue}`});if(needsLab(c))issues.push({group:'course',ids:[c.id],text:`${courseLabel(c)}: υπάρχουν εργαστηριακές ζώνες. Διάλεξε το τμήμα σου· δεν προστέθηκαν αυτόματα.`});if(meetings(c.id).some(e=>!isLab(e)&&!included(e)))issues.push({group:'course',ids:[c.id],text:`${courseLabel(c)}: έχεις κρύψει μία ή περισσότερες συναντήσεις της επίσημης πηγής.`});}
 for(const c of selected)if(staleMeetings(c.id).length)issues.push({group:'course',ids:[c.id],text:`${courseLabel(c)}: άλλαξαν ή αφαιρέθηκαν συναντήσεις, οπότε οι παλιές σου επιλογές μπορεί να μην ισχύουν. Διάλεξέ τις ξανά.`});
 for(const c of [...new Set([...state.passed,...chosen()])].map(course).filter(Boolean))if(invalidCredit(c))issues.push({group:'course',ids:[c.id],text:`${c.name}: η αποθηκευμένη χρέωση στο ${state.creditTo[c.id]}ο δεν είναι έγκυρη και δεν προσμετράται. Επιτρεπτά εξάμηνα: ${creditOptions(c).join(', ')}.`});
 for(const [a,b]of pairs)issues.push({tone:'danger',group:'conflict',ids:[a.courseId,b.courseId],text:`${DAYS[a.day]} ${time(Math.max(a.start,b.start))}–${time(Math.min(a.end,b.end))}: ${course(a.courseId)?.name} / ${course(b.courseId)?.name}${state.review.includes(a.courseId)||state.review.includes(b.courseId)?' (περιλαμβάνει μάθημα προς έλεγχο)':''}.`});
 if(selected.length&&(!state.entryYear||!state.passedComplete))issues.push({group:'profile',text:`Συμπλήρωσε το προφίλ σου (έτος εισαγωγής, περασμένα) για πλήρη έλεγχο.${state.passedComplete?'':' Οι έλεγχοι προαπαιτουμένων είναι ενδείξεις.'}`});
 if(planned.length>9&&!state.entryYear)issues.push({group:'profile',text:`Έχεις ${planned.length} μαθήματα προς δήλωση· για εισαγωγή από το 2023-24 το όριο είναι 9. Συμπλήρωσε έτος εισαγωγής για τον πλήρη έλεγχο.`});
 if(state.entryYear==='new'&&planned.length){
  const count=planned.filter(c=>c.id!=='ECE588'&&ects(c)!==0).length;
  if(count>9)issues.push(`Όριο δήλωσης για εισαγωγή από 2023-24: ${count} μαθήματα με ECTS, με μέγιστο 9 ανά εξάμηνο, εκτός διπλωματικής.`);
  const english=state.season==='fall'?'ECE121':'ECE122';if(!state.passed.includes(english)&&!plannedIds.includes(english))issues.push(`${english}: απαιτείται δήλωση του οφειλόμενου μαθήματος Αγγλικών στην αντίστοιχη περίοδο. Οι τρέχοντες μεταβατικοί κανόνες το αναφέρουν με 2 ECTS.`);
  const missing=offer.filter(c=>mandatory(c)&&!state.passed.includes(c.id)&&!plannedIds.includes(c.id)&&prerequisites(c)!==null&&!outstanding(c).length&&(!state.studySemester||c.semester<=Number(state.studySemester)));
  if(planned.some(c=>!mandatory(c))&&missing.length)issues.push(`Προτεραιότητα υποχρεωτικών (σ. 20): δεν έχουν επιλεγεί ${missing.map(c=>c.id).join(', ')}. Η διαθεσιμότητα ελέγχεται από το ωρολόγιο και τα καταχωρισμένα περασμένα.`);
  const unassigned=allocatedCourses.filter(c=>!mandatory(c)&&c.id!=='ECE588'&&credited(c)===null);
  if(unassigned.length)issues.push(`Δεν έχει οριστεί χρέωση (σε ποιο εξάμηνο μετρά το μάθημα στο πτυχίο) ή υπάρχει μη έγκυρη χρέωση για ${unassigned.map(c=>c.id+' · '+c.name).join(', ')}. Το εξάμηνο του καταλόγου δεν θεωρείται χρέωση. Όρισε στις λεπτομέρειες το εξάμηνο που καλύπτει κάθε επιλογής· δεν μπορεί ακόμη να επιβεβαιωθεί η κάλυψη προηγούμενων εξαμήνων.`);
  const allocations=Array.from({length:9},(_,i)=>({sem:i+1,items:allocatedCourses.filter(c=>!['ECE121','ECE122'].includes(c.id)&&credited(c)===i+1)}));
  for(const a of allocations)if(a.items.length>5)issues.push(`Χρέωση ${a.sem}ου εξαμήνου: ${a.items.length} περασμένα ή προς δήλωση για 5 θέσεις πτυχίου (${a.items.map(c=>c.id).join(', ')}). Πρόκειται για θέσεις αυτού του εξαμήνου στο πτυχίο, όχι για το σύνολο μαθημάτων που δίνεις τώρα. Έλεγξε τις χρεώσεις των επιλογής στις λεπτομέρειες.`);
  for(const a of allocations.filter(a=>a.sem>=5)){
   const capacity=a.sem<=6?2:5,count=a.items.filter(c=>!mandatory(c)).length;
   if(count>capacity&&a.items.length<=5)issues.push(`Χρέωση ${a.sem}ου εξαμήνου: ${count} επιλογής για ${capacity} θέσεις επιλογής. Τα οφειλόμενα υποχρεωτικά δεν δημιουργούν επιπλέον θέσεις επιλογής.`);
   if(count<capacity&&planned.some(c=>credited(c)>a.sem&&credited(c)%2===a.sem%2)&&!unassigned.some(c=>creditOptions(c).includes(a.sem)))issues.push(`Κάλυψη επιλογής ${a.sem}ου εξαμήνου: ${count}/${capacity} θέσεις από περασμένα και προς δήλωση${state.passedComplete?'':' με μη επιβεβαιωμένη λίστα περασμένων'}. Πριν χρεώσεις επιλογές σε επόμενο εξάμηνο, έλεγξε ${capacity-count===1?'την 1 ακάλυπτη θέση':`τις ${capacity-count} ακάλυπτες θέσεις`} και ποια μαθήματα είναι διαθέσιμα στην Ηλεκτρονική Γραμματεία.`);
  }
  const ordered=planned.filter(c=>missing.some(m=>m.semester<credited(c)));if(ordered.length)issues.push('Σειρά εξαμήνων (σ. 20): έχουν μείνει διαθέσιμα υποχρεωτικά προηγούμενων εξαμήνων. Ο πλήρης έλεγχος σειράς και κάλυψης επιλογών χρειάζεται επιβεβαίωση στη Γραμματεία.');
 }
 const specials=allocatedCourses.filter(special);
 if(specials.length>2)issues.push('Έχουν σημειωθεί περισσότερα από δύο «Ειδικά Θέματα - Εργασίες» συνολικά (οδηγός σ. 21).');
 if(state.entryYear==='old'&&selected.length)issues.push({group:'profile',text:'Οι κανόνες δήλωσης στη σ. 20 αφορούν εισαγωγή από το 2023-24. Για προηγούμενα έτη απαιτείται ο αντίστοιχος κανονισμός.'});
 const credits=planned.reduce((n,c)=>n+(ects(c)||0),0),unknown=planned.filter(c=>ects(c)===null).length;
 countTo($('creditsStat'),credits,unknown?'+?':'');
 setBar('creditsStat',credits,BAR_MAX.credits);
 $('creditsStat').title='ECTS των μαθημάτων προς δήλωση, χωρίς τα προς έλεγχο και τα περασμένα';
 const others=issues.length-pairs.length,parts=checkParts(pairs.length,others),part=(p,lead)=>`<span class="sev-${p.tone}">${lead&&p.tone==='danger'?icon('warn'):''}${p.text}</span>`,clear=selected.length?'Χωρίς εντοπισμένες ενδείξεις':'Χωρίς μαθήματα ακόμα';
 $('checkBadge').dataset.tone=pairs.length&&others?'mixed':pairs.length?'danger':issues.length?'warning':selected.length?'success':'neutral';
 $('checkBadge').innerHTML=parts.length?parts.map(p=>part(p,true)).join(' · '):clear;
 // The same verdict under the stats, for when the checks sit below the week.
 $('checkJump').hidden=!selected.length;$('checkJump').innerHTML=icon(issues.length?'warn':'check')+`Έλεγχος δήλωσης · ${parts.length?parts.map(p=>part(p,false)).join(' · '):clear}`;
 // Conflicts first, then what can be fixed on a course, then the profile, then the rules; each item links to its fix.
 const issueGroups=[['conflict','Επικαλύψεις'],['course','Ανά μάθημα'],['profile','Προφίλ'],['rules','Κανόνες δήλωσης']].map(([key,label])=>{
  const items=issues.filter(x=>(x.group||'rules')===key);
  return items.length?`<h3 class="check-group">${label} (${items.length})</h3><ul>${items.map(x=>{const actions=key==='profile'?'<button class="link-button" data-open-profile>Άνοιγμα προφίλ</button>':(x.ids||[]).map(id=>`<button class="link-button" data-detail="${esc(id)}">${x.ids.length>1?esc(id):'Άνοιγμα μαθήματος'}</button>`).join(' ');return `<li class="${x.tone||'warning'}">${x.tone==='danger'?icon('warn'):''}${esc(x.text||x)}${actions?` <span class="check-actions">${actions}</span>`:''}</li>`;}).join('')}</ul>`:'';
 }).join('');
 $('checkContent').innerHTML=`<p><b>Προς δήλωση: ${plural(planned.length,'μάθημα','μαθήματα')}</b>${review.length?` · ${review.length} προς έλεγχο, εκτός υπολογισμού δήλωσης`:""}${passed.length?` · ${passed.length} ${passed.length===1?'περασμένο':'περασμένα'}, μόνο στο ωρολόγιο`:''}.</p><p class="subtle">${credits} γνωστά ECTS προς δήλωση${unknown?` · ${plural(unknown,'μάθημα','μαθήματα')} με άγνωστα ECTS`:''}. Οι ώρες και οι επικαλύψεις περιλαμβάνουν όλα τα μαθήματα του ωρολογίου, μαζί με τα προς έλεγχο και τα περασμένα. Οι ώρες μετρούν τον χρόνο παρουσίας χωρίς διπλή μέτρηση επικαλύψεων. Οι επικαλύψεις μετρούν ζεύγη συναντήσεων.</p>`+(issues.length?issueGroups:`<p class="subtle">Δεν εντοπίστηκαν ενδείξεις με τα καταχωρισμένα στοιχεία.</p>${selected.length?'<p><button class="primary" data-print>Εκτύπωση προγράμματος</button></p>':''}`)+'<p class="subtle">Συμβουλευτικός έλεγχος με βάση τον οδηγό 2024-25 και τους τρέχοντες μεταβατικούς κανόνες δήλωσης για εισαγωγή από 2023-24 (έλεγχος 18/09/2026). Δεν πιστοποιεί δικαίωμα δήλωσης. Η ανανέωση αφορά το ωρολόγιο και τον κατάλογο, όχι τους κανόνες του οδηγού. <button class="link-button" data-guide>Πεδίο ελέγχων και πηγές</button></p>';
}
function render(){
 for(const b of document.querySelectorAll('[data-season]'))b.setAttribute('aria-pressed',String(b.dataset.season===state.season));
 const snapshot=data[state.season];$('syncMeta').textContent='Τελευταία ενημέρωση: '+dateText(snapshot.fetchedAt);
 // The printed title says which season and data date it shows (styles.css, print).
 $('scheduleTitle').dataset.print=document.querySelector(`.season-switch [data-season="${state.season}"]`).textContent+' · πηγή '+dateText(snapshot.fetchedAt);
 $('periodLabel').textContent=`${plural(new Set(snapshot.events.map(e=>e.courseId)).size,'μάθημα','μαθήματα')} με δημοσιευμένες ώρες`;
 const skipped=snapshot.skipped||[];
 $('availabilityNote').hidden=snapshot.published!==false&&!skipped.length;
 $('availabilityNote').textContent=snapshot.published===false?`Η επίσημη σελίδα του ${seasonName(true)} που ανακτήθηκε είναι κενή. Δεν υπάρχουν δημοσιευμένες ώρες σε αυτή την πηγή. Οι επιλογές παραμένουν διαθέσιμες στον πλήρη κατάλογο.`:`Η επίσημη πηγή έχει ${skipped.length===1?'μία γραμμή με μη έγκυρη ώρα, που δεν μπήκε':skipped.length+' γραμμές με μη έγκυρη ώρα, που δεν μπήκαν'} στο πρόγραμμα: ${skipped.map(s=>`${s.name} (${DAYS[s.day]} ${s.time})`).join(', ')}.`;
 $('colorMode').value=state.colorMode;$('provider').value=state.provider;
 const profileLabel=state.studySemester?`Προφίλ · ${state.studySemester}ο εξάμηνο`:'Το προφίλ σπουδών μου';
 $('profileButton').querySelector('.btn-label').textContent=profileLabel;
 $('profileButton').setAttribute('aria-label',profileLabel);
 $('railFabCount').textContent=chosen().length;$('railFabCount').hidden=!chosen().length;
 renderFill();renderDayTabs();renderSchedule();renderList();renderSources();
}
// What it adds: the mandatory courses up to that semester that this season teaches and that are not passed, not chosen
// and not waiting on a prerequisite, the guide's order of priority (p. 20). Like the priority check, it leaves out courses
// whose prerequisites the guide does not list. Lower semesters go first, and a course whose meetings would overlap the
// week so far (what is chosen plus what this fill has taken) is left out and named instead. Empty until the profile has
// a semester.
function fillPlan(){
 const semester=Number(state.studySemester),add=[],clash=[];if(!semester)return {add,clash};
 const to=fillSemester(semester,state.season),held=activeEvents();
 const ready=data.catalog.filter(c=>!c.archived&&c.semester<=to&&mandatory(c)&&available(c)&&!state.passed.includes(c.id)&&!chosen().includes(c.id)&&prerequisites(c)!==null&&!outstanding(c).length).sort((a,b)=>a.semester-b.semester);
 for(const c of ready){
  const own=meetings(c.id).filter(included);
  if(own.some(e=>held.some(h=>h.day===e.day&&e.start<h.end&&h.start<e.end))){clash.push(c.id);continue;}
  add.push(c.id);held.push(...own);
 }
 return {add,clash};
}
function renderFill(){
 const ids=fillPlan().add,to=state.studySemester&&fillSemester(Number(state.studySemester),state.season),count=ids.length;
 const rail=$('fillRail');rail.hidden=!count;
 if(count){rail.lastElementChild.textContent=`Υποχρεωτικά ως το ${to}ο εξάμηνο · ${count}`;rail.title=`Προσθέτει ${count===1?'το υποχρεωτικό':'τα υποχρεωτικά'} ως το ${to}ο εξάμηνο που δεν έχεις περάσει`;}
 // The empty week offers the shortcut too; without a semester in the profile it asks for one first.
 const week=$('fillWeek');week.hidden=state.studySemester?!count:chosen().length>0;
 week.textContent=state.studySemester?`Βάλε τα υποχρεωτικά μου · ${count}`:'Όρισε το εξάμηνό σου';
}
// Phones show the week one day at a time under these tabs, with "Όλες" listing every day; a swipe across the day moves
// to the one beside it. The choice holds for the visit, and a change of season starts again from firstDay.
let phoneDay=null,tabsSeason='';
function renderDayTabs(){
 const tabs=$('dayTabs'),calendar=$('calendar'),events=activeEvents(),counts=DAYS.map((_,i)=>events.filter(e=>e.day===i).length),today=(new Date().getDay()+6)%7;
 tabs.hidden=!events.length;
 if(!events.length){delete calendar.dataset.day;phoneDay=null;return;}
 if(phoneDay===null||tabsSeason!==state.season)phoneDay=firstDay(counts,today);
 tabsSeason=state.season;
 // A course just added from the rail opens on its own day, so its blocks are seen landing.
 const added=justToggled&&phoneDay!=='all'&&chosen().includes(justToggled)?events.filter(e=>e.courseId===justToggled).map(e=>e.day):[];
 if(added.length&&!added.includes(phoneDay))phoneDay=Math.min(...added);
 if(!tabs.children.length)tabs.innerHTML=[...SHORT_DAYS.map((d,i)=>`<button type="button" data-day="${i}"><b>${d}</b><small></small></button>`),'<button type="button" data-day="all"><b>Όλες</b><small></small></button>'].join('');
 for(const tab of tabs.children){
  const day=tab.dataset.day,on=String(phoneDay)===day,count=day==='all'?events.length:counts[day];
  tab.setAttribute('aria-pressed',String(on));tab.tabIndex=on?0:-1;tab.classList.toggle('today',day===String(today));
  tab.lastElementChild.textContent=count;
  tab.setAttribute('aria-label',`${day==='all'?'Όλες οι ημέρες':DAYS[day]}${day===String(today)?' (σήμερα)':''}, ${count===1?'1 συνάντηση':count+' συναντήσεις'}`);
 }
 calendar.dataset.day=phoneDay;tabs.style.setProperty('--i',phoneDay==='all'?5:phoneDay);
 $('dayNone').hidden=phoneDay==='all'||counts[phoneDay]>0;
}
function showDay(day,instant=false){
 const order=[0,1,2,3,4,'all'],from=order.indexOf(phoneDay),to=order.indexOf(day);
 if(from===to)return;
 const tabs=$('dayTabs');
 if(instant)tabs.classList.add('is-instant');
 phoneDay=day;renderDayTabs();
 if(instant){void tabs.offsetWidth;requestAnimationFrame(()=>tabs.classList.remove('is-instant'));}
 // The new day slides in from the side it was chosen on; the tabs stay put when the agenda had scrolled under them.
 const bar=document.querySelector('.masthead')?.offsetHeight||parseFloat(rootStyle.getPropertyValue('--bar'))||0,top=tabs.getBoundingClientRect().top;
 if(top<=bar+1)window.scrollTo({top:scrollY+$('calendarWrap').getBoundingClientRect().top-bar-tabs.offsetHeight,behavior:'instant'});
 // It starts part-visible, so no frame of the change is an empty agenda.
 if(!instant&&!reducedMotion.matches)$('calendar').animate([{opacity:.3,transform:`translateX(${from<to?32:-32}px)`},{opacity:1,transform:'none'}],{duration:240,easing:EASE});
 if(!$('dayNone').hidden)$('listStatus').textContent=`${DAYS[day]}: Καμία συνάντηση αυτή τη μέρα.`;
}
function fillCourses(){
 if(!state.studySemester){openProfile();return;}
 const {add:ids,clash}=fillPlan(),season=state.season,to=fillSemester(Number(state.studySemester),season);if(!ids.length)return;
 state.selected[season]=[...chosen(),...ids];persist();render();
 const left=clash.length?` ${clash.length===1?'Έμεινε έξω λόγω επικάλυψης το':`Έμειναν έξω λόγω επικάλυψης τα`} ${clash.join(', ')}.`:'';
 const undo=document.createElement('button');undo.type='button';undo.className='quiet';undo.textContent='Αναίρεση';
 undo.onclick=()=>{state.selected[season]=state.selected[season].filter(id=>!ids.includes(id));persist();render();notify(`${ids.length===1?'Βγήκε το υποχρεωτικό':`Βγήκαν τα ${ids.length} υποχρεωτικά`}.`);$('notice').querySelector('button')?.focus();};
 notify(`${ids.length===1?'Μπήκε 1 υποχρεωτικό':`Μπήκαν ${ids.length} υποχρεωτικά`} ως το ${to}ο εξάμηνο.${left}`,false,undo);
}
function toggleCourse(id,flourish=true){
 const wasSelected=chosen().includes(id),name=course(id)?.name||id;
 state.selected[state.season]=setIn(chosen(),id,!wasSelected);persist();justToggled=flourish?id:'';
 if(!flourish){instantRender=true;try{render();}finally{instantRender=false;}}else render();
 justToggled='';
 const clashCount=conflicts(activeEvents()).length;
 $('listStatus').textContent=`${wasSelected?'Αφαιρέθηκε':'Προστέθηκε'}: ${name}. ${clashCount?plural(clashCount,'επικάλυψη','επικαλύψεις'):'Χωρίς επικαλύψεις'}.`;
 if(detailId===id&&$('courseDialog').open)renderDetail(id);
}
function setPassed(id,on){state.passed=setIn(state.passed,id,on);persist();render();syncPassedChecklist();if(detailId===id&&$('courseDialog').open)renderDetail(id);}
// The profile's checklist of passed courses, grouped by semester, with one tick for a whole semester.
function renderPassedChecklist(){
 const semesters=[...new Set(data.catalog.filter(c=>!c.archived).map(c=>c.semester))].sort((a,b)=>a-b);
 $('passedChecklist').innerHTML=semesters.map(s=>`<fieldset class="passed-semester"><legend>${s}ο εξάμηνο</legend><label class="check-label passed-all"><input type="checkbox" data-pass-all="${s}">Τα πέρασα όλα</label>${data.catalog.filter(c=>c.semester===s&&!c.archived).map(c=>`<label class="check-label"><input type="checkbox" data-passed="${esc(c.id)}">${esc(c.id)} · ${esc(c.name)}</label>`).join('')}</fieldset>`).join('');
 syncPassedChecklist();
}
function syncPassedChecklist(){
 const box=$('passedChecklist');$('passedCount').textContent=state.passed.length;
 for(const input of box.querySelectorAll('[data-passed]'))input.checked=state.passed.includes(input.dataset.passed);
 for(const input of box.querySelectorAll('[data-pass-all]')){const ids=data.catalog.filter(c=>c.semester===Number(input.dataset.passAll)&&!c.archived).map(c=>c.id),done=ids.filter(id=>state.passed.includes(id)).length;input.checked=done===ids.length;input.indeterminate=done>0&&done<ids.length;}
}
function openProfile(showPassed=false){$('entryYear').value=state.entryYear;$('studySemester').value=state.studySemester;$('passedComplete').checked=state.passedComplete;renderPassedChecklist();$('passedPanel').open=showPassed;$('profileDialog').showModal();}
function resetMeetings(id){const prefix=state.season+'|'+id+'|';for(const key of ['labs','excluded'])state[key]=state[key].filter(value=>!value.startsWith(prefix));persist();render();renderDetail(id);}
const clashLine=names=>names.length?`<small class="option-clash">${icon('warn')}Επικάλυψη με ${esc(names.join(' και '))}</small>`:'';
function renderDetail(id){
 const c=course(id);if(!c)return;
 // A re-render after a change inside the settings keeps them open; another course starts closed.
 const keepOpen=detailId===id&&$('courseDialog').open&&!!$('detailBody').querySelector('.detail-settings[open]');
 const refocusPassed=document.activeElement?.matches('#detailBody [data-passed]');
 detailId=id;const g=guideCourse(id),pre=prerequisites(c),list=meetings(id),live=activeEvents(),liveById=new Map(live.map(e=>[e.id,e])),partners=partnersOf(conflicts(live));
 $('detailCode').innerHTML=[c.id,`${c.semester}ο εξάμηνο`,mandatory(c)?'Υποχρεωτικό':'Επιλογής',...(ects(c)!==null?[ects(c)+' ECTS']:[])].map(part=>`<span>${esc(part)}</span>`).join('');$('detailName').textContent=c.name;
 let html=`<div class="detail-actions"><button class="primary" data-toggle="${esc(id)}">${chosen().includes(id)?icon('minus')+'Αφαίρεση από πρόγραμμα':icon('plus')+'Προσθήκη στο πρόγραμμα'}</button></div>`;
 html+='<h3>Συναντήσεις στην επίσημη πηγή</h3><p class="subtle">Οι διαλέξεις και τα φροντιστήρια μπαίνουν αυτόματα. Για εργαστήρια, διάλεξε τις ζώνες του τμήματός σου. Μια πολύωρη ζώνη μπορεί να περιλαμβάνει περισσότερες ομάδες· επιβεβαίωσε το ακριβές τμήμα με τον διδάσκοντα.</p>';
 if(staleMeetings(id).length)html+=`<p role="alert">Οι παλιές επιλογές δεν αντιστοιχίστηκαν με βεβαιότητα στο νέο ωρολόγιο. Η επαναφορά εμφανίζει τις διαλέξεις και τα φροντιστήρια και αποεπιλέγει τα εργαστήρια αυτού του μαθήματος· μετά διάλεξε ξανά τις συναντήσεις σου.</p><button data-reset-meetings="${esc(id)}">Επαναφορά συναντήσεων αυτού του μαθήματος</button>`;
 html+=list.length?list.slice().sort((a,b)=>a.day-b.day||a.start-b.start).map(e=>`<label class="meeting-option"><input type="checkbox" data-meeting="${esc(e.id)}" ${included(e)?'checked':''}><span><b>${DAYS[e.day]} ${time(e.start)}–${time(e.end)}</b><small>${esc([e.type,e.room].filter(Boolean).join(' · '))}</small><small>${esc(e.teacher)}</small>${clashLine(clashNames(partners,liveById,e.id))}</span></label>`).join(''):'<p>Δεν υπάρχουν δημοσιευμένες ώρες για αυτό το μάθημα στην επιλεγμένη περίοδο.</p>';
 html+='<h3>Προαπαιτούμενα</h3>';
 html+=pre===null?'<p>Δεν βρέθηκαν επαληθευμένα στοιχεία στον οδηγό 2024-25. Έλεγξε την επίσημη περιγραφή.</p>':pre.length?'<ul>'+pre.map(p=>`<li>${icon(state.passed.includes(p)?'check':'circle')}${esc(p)} · ${esc(course(p)?.name||'Μάθημα εκτός τρέχοντος καταλόγου')}${state.passed.includes(p)?' (περασμένο)':''}</li>`).join('')+'</ul>':'<p>Κανένα, σύμφωνα με τον οδηγό 2024-25.</p>';
 if(g)html+=`<p class="subtle">Πηγή: οδηγός σπουδών 2024-25${g.pages?.length?`, σ. ${esc(g.pages.join(', '))}`:''}. ${pre&&pre.length?esc(g.prerequisiteText||''):''}</p>`;
 let settings=`<label class="check-label"><input type="checkbox" data-passed="${esc(id)}" ${state.passed.includes(id)?'checked':''}>Το έχω περάσει</label><label class="check-label"><input type="checkbox" data-review="${esc(id)}" ${state.review.includes(id)?'checked':''}>Προς έλεγχο: στο ωρολόγιο, εκτός σχεδίου δήλωσης</label>`;
 if(!mandatory(c)&&c.semester>=5){const options=creditOptions(c);settings+=`<label style="margin-top:15px">Χρέωση μαθήματος στο εξάμηνο<select data-credit="${esc(id)}"><option value="" ${credited(c)===null?'selected':''}>Δεν έχει οριστεί</option>${options.map(s=>`<option value="${s}" ${credited(c)===s?'selected':''}>${s}ο εξάμηνο</option>`).join('')}</select></label><p class="subtle">${practice(c)?'Η Πρακτική Άσκηση καλύπτει αποκλειστικά μία θέση επιλογής του 8ου εξαμήνου, σύμφωνα με την τρέχουσα ρύθμιση του Τμήματος.':special(c)?'Τα «Ειδικά Θέματα - Εργασίες» χρεώνονται στο 7ο/9ο για χειμερινά ή στο 6ο/8ο για εαρινά.':'Όρισε το εξάμηνο που καλύπτει στο πτυχίο σου, όχι αυτό του καταλόγου. Π.χ. επιλογής του 5ου ή 9ου μπορεί να χρεωθεί στο 7ο (οδηγός σ. 21).'} Η χρέωση ισχύει και για περασμένα· τα οφειλόμενα υποχρεωτικά κρατούν το δικό τους εξάμηνο.</p>${invalidCredit(c)?`<p role="alert">Η αποθηκευμένη χρέωση στο ${esc(state.creditTo[id])}ο δεν είναι έγκυρη και δεν προσμετράται. Επίλεξε ένα επιτρεπτό εξάμηνο.</p>`:''}`;}
 html+=`<details class="detail-settings"${keepOpen||invalidCredit(c)?' open':''}><summary>Ρυθμίσεις μαθήματος</summary>${settings}</details>`;
 const url=safeHref(c.url);html+=`<p><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Επίσημη περιγραφή μαθήματος${icon('ext')}</a></p>`;
 $('detailBody').innerHTML=html;
 if(refocusPassed)$('detailBody').querySelector('[data-passed]').focus();
}
function openDetail(id){renderDetail(id);if(!$('courseDialog').open)$('courseDialog').showModal();}
// Dialogs fade and drop on close (phone sheets slide back down) instead of vanishing.
function closeDialog(dialog){
 if(!dialog.open||dialog.classList.contains('closing'))return;
 dialog.classList.add('closing');
 const sheet=phone.matches;
 exit(dialog,sheet?{transform:'translateY(100%)'}:{opacity:0,transform:'translateY(8px) scale(.98)'},()=>{dialog.close();dialog.classList.remove('closing');},sheet?200:160);
}
function renderSources(){const labels={fall:'Χειμερινό ωρολόγιο ανά έτος',spring:'Εαρινό ωρολόγιο ανά έτος',catalog:'Πλήρης κατάλογος μαθημάτων'};$('sourceLinks').innerHTML=Object.entries(SOURCES).map(([kind,url])=>`<div><a href="${url}" target="_blank" rel="noopener noreferrer">${labels[kind]}${icon('ext')}</a><small>Ανακτήθηκε ${dateText(kind==='catalog'?data.catalogFetchedAt:data[kind].fetchedAt)}</small></div>`).join('');}
function renderGuide(){
 $('guideContent').innerHTML=`<p>Οι παρακάτω έλεγχοι βασίζονται στον οδηγό <b>2024-25</b> που δόθηκε με την εφαρμογή. Η σημερινή προσφορά μαθημάτων και οι ώρες προκύπτουν από τα επίσημα ωρολόγια.</p><div class="guide-rule"><p><b>Προαπαιτούμενα · σ. 21, 25</b><br>Πρέπει να έχουν περαστεί σε προηγούμενο εξάμηνο. Η εφαρμογή συγκρίνει τους κωδικούς του οδηγού με όσα έχεις σημειώσει περασμένα.</p></div><div class="guide-rule"><p><b>Για εισαγωγή από το 2023-24 · σ. 20-21</b><br>Έως 9 μαθήματα με ECTS ανά περίοδο, πέρα από διπλωματική. Προτεραιότητα στα διαθέσιμα υποχρεωτικά και σειρά εξαμήνων. Δηλώνεται και το οφειλόμενο μάθημα Αγγλικών της αντίστοιχης περιόδου. Οι τρέχοντες <a href="https://www.e-ce.uth.gr/studies/undergraduate/" target="_blank" rel="noopener noreferrer">μεταβατικοί κανόνες του Τμήματος</a> το αναφέρουν με 2 ECTS, σε αντίθεση με τα 0 ECTS του οδηγού 2024-25· για εισαγωγή από 2023-24 η εφαρμογή το μετρά στο όριο των 9.</p></div><div class="guide-rule"><p><b>Επιλογής · σ. 21</b><br>Στο 5ο, 7ο και 9ο μπορούν να χρεωθούν επιλογής από τα 5ο/7ο/9ο. Στο 6ο και 8ο, από τα 6ο/8ο. Ορίζεις τη χρέωση στις λεπτομέρειες. Χωρίς ρητή χρέωση, η εφαρμογή δεν χρησιμοποιεί το εξάμηνο του καταλόγου ως εξάμηνο πτυχίου. Τα οφειλόμενα υποχρεωτικά προηγούμενων εξαμήνων μετρούν στο συνολικό όριο δήλωσης, όχι στις πέντε θέσεις επιλογής του 7ου. Έως δύο «Ειδικά Θέματα - Εργασίες» συνολικά, με έγκριση επιβλέποντα και την επίσημη διαδικασία αιτήσεων.</p></div><div class="guide-rule"><p><b>Διπλωματική · σ. 25</b><br>Τουλάχιστον 180 περασμένα ECTS και έγκριση του Τμήματος. Δεν δημιουργούνται πλασματικές εβδομαδιαίες ώρες για διπλωματική ή πρακτική.</p></div><p>Τα «προς έλεγχο» και τα ήδη περασμένα παραμένουν στο ωρολόγιο, αλλά δεν προσμετρώνται στο σχέδιο δήλωσης ή στα ECTS της δήλωσης. Τα περασμένα εξακολουθούν να καλύπτουν τις αντίστοιχες θέσεις πτυχίου και τα προαπαιτούμενα. Οι δοκιμαστικές επιλογές δεν καλύπτουν υποχρεώσεις δήλωσης. Αφαίρεσε τη σήμανση όταν αποφασίσεις να τα δηλώσεις.</p><h3>Τι ελέγχεται αυτόματα</h3><p>Επικαλύψεις ενεργών συναντήσεων, προαπαιτούμενα που λείπουν από τα περασμένα, απουσία από το ωρολόγιο, όριο 9 μαθημάτων για το αντίστοιχο έτος εισαγωγής, Αγγλικά, διαθέσιμα υποχρεωτικά που παραλείφθηκαν, πάνω από 5 μαθήματα χρεωμένα ανά εξάμηνο, πάνω από 2 επιλογής στο 5ο/6ο ή 5 επιλογής στο 7ο/8ο/9ο, ενδείξεις ακάλυπτων προηγούμενων θέσεων επιλογής και πάνω από 2 ειδικά θέματα-εργασίες. Οι ασαφείς ή ελλιπείς χρεώσεις επισημαίνονται χωρίς να θεωρούνται βέβαια κενά. Η Πρακτική Άσκηση χρεώνεται μόνο στο 8ο, σύμφωνα με την τρέχουσα ρύθμιση του Τμήματος.</p><h3>Τι χρειάζεται επιβεβαίωση</h3><p>Κανόνες εισαγωγής πριν το 2023-24, μεταβατικές διατάξεις, μερική φοίτηση, πλήρης σειρά δηλώσεων επιλογής, απαιτήσεις γνωστικών τομέων/αποφοίτησης, αλλαγές μετά το 2024-25 και εγκρίσεις διπλωματικής ή ειδικών θεμάτων. Η λίστα περασμένων δεν είναι αναλυτική βαθμολογία και οι προειδοποιήσεις δεν αποκλείουν την προσθήκη μαθημάτων.</p><p class="subtle">Ο ενσωματωμένος οδηγός περιλαμβάνει ${GUIDE.courses?.length||0} καταχωρίσεις μαθημάτων. Όταν ένα μάθημα δεν καλύπτεται, εμφανίζεται «δεν υπάρχουν επαληθευμένα στοιχεία», όχι «κανένα προαπαιτούμενο».</p>`;
}
async function fetchSource(kind,provider){
 const url=SOURCES[kind],controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20000);
 try{let endpoint=url,headers={};if(provider==='jina'){endpoint='https://r.jina.ai/'+url;headers={'X-Respond-With':'html','X-No-Cache':'true'};}else if(provider==='allorigins')endpoint='https://allorigins.hexlet.app/raw?url='+encodeURIComponent(url);
  const response=await fetch(endpoint,{headers,signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'});if(!response.ok)throw new Error(`HTTP ${response.status}`);const text=await response.text();if(text.length>4000000)throw new Error('Το αρχείο υπερβαίνει το επιτρεπόμενο μέγεθος.');return text;
 }finally{clearTimeout(timeout);}
}
// Tries the services in turn until one gives a page that parses and looks right. If none does, a page that came back
// wrong says more than a service that could not be reached.
async function fromAnyService(services,attempt){
 const errors=[];
 for(const service of services){try{return {service,value:await attempt(service)};}catch(error){errors.push(error);}}
 throw errors.find(e=>e.name!=='AbortError'&&!(e instanceof TypeError)&&!/^HTTP/.test(e.message))||errors[0];
}
function preserveCatalog(next){const ids=new Set(next.map(c=>c.id));for(const c of data.catalog)if(!ids.has(c.id)&&[...state.passed,...state.selected.fall,...state.selected.spring].includes(c.id))next.push({...c,archived:true});return next;}
// What a refresh or import changed against the previous data, for the report under the notice.
function sourceChanges(before,after,replacements){
 const changes=[],catalog=new Map([...before.catalog,...after.catalog].map(c=>[c.id,c]));
 const title=id=>catalog.get(id)?.name||id;
 const slot=e=>`${DAYS[e.day]} ${time(e.start)}–${time(e.end)}`;
 const meeting=e=>`${slot(e)}, ${e.type}${e.room?', '+e.room:''}`;
 for(const season of ['fall','spring']){
  const next=new Map(after[season].events.map(e=>[e.id,e])),matched=new Set();
  for(const old of before[season].events){
   const current=next.get(replacements.get(old.id)||old.id);
   if(!current){changes.push({kind:'removed',season,courseId:old.courseId,name:title(old.courseId),detail:meeting(old)});continue;}
   matched.add(current.id);
   const differences=[];
   if(slot(old)!==slot(current))differences.push(`${slot(old)} → ${slot(current)}`);
   for(const [field,label] of [['type','τύπος'],['room','αίθουσα'],['teacher','διδάσκων'],['semester','εξάμηνο']])if(old[field]!==current[field])differences.push(`${label}: ${old[field]||'-'} → ${current[field]||'-'}`);
   if(differences.length)changes.push({kind:'changed',season,courseId:old.courseId,name:title(old.courseId),detail:differences.join(' · ')});
  }
  for(const event of after[season].events)if(!matched.has(event.id))changes.push({kind:'added',season,courseId:event.courseId,name:title(event.courseId),detail:meeting(event)});
 }
 const oldCourses=new Map(before.catalog.filter(c=>!c.archived).map(c=>[c.id,c]));
 const newCourses=new Map(after.catalog.filter(c=>!c.archived).map(c=>[c.id,c]));
 for(const old of oldCourses.values()){
  const current=newCourses.get(old.id);
  if(!current){changes.push({kind:'catalogRemoved',courseId:old.id,name:old.name,detail:''});continue;}
  const formatField=(key,v)=>key==='mandatory'?(v==null?'-':v?'Υποχρεωτικό':'Επιλογής'):(v??'-');
  const fields=[['name','τίτλος'],['semester','εξάμηνο'],['mandatory','χαρακτήρας'],['domain','τομέας']].filter(([key])=>old[key]!==current[key]).map(([key,label])=>`${label}: ${formatField(key,old[key])} → ${formatField(key,current[key])}`);
  if(fields.length)changes.push({kind:'catalogChanged',courseId:old.id,name:current.name,detail:fields.join(' · ')});
 }
 for(const current of newCourses.values())if(!oldCourses.has(current.id))changes.push({kind:'catalogAdded',courseId:current.id,name:current.name,detail:''});
 return changes;
}
function showUpdateReport(changes){
 const groups=[['changed','Αλλαγές συναντήσεων'],['added','Νέες συναντήσεις'],['removed','Συναντήσεις που αφαιρέθηκαν'],['catalogChanged','Αλλαγές στον κατάλογο'],['catalogAdded','Νέα μαθήματα στον κατάλογο'],['catalogRemoved','Μαθήματα που αφαιρέθηκαν από τον κατάλογο']];
 const report=$('updateReport');report.querySelector('summary').textContent=changes.length?`Τι άλλαξε · ${changes.length} ${changes.length===1?'αλλαγή':'αλλαγές'}`:'Τι άλλαξε · καμία αλλαγή';
 $('updateReportBody').innerHTML=changes.length?groups.map(([kind,label])=>{
  const items=changes.filter(c=>c.kind===kind);return items.length?`<section><h3>${label} (${items.length})</h3><ul>${items.map(c=>`<li><strong>${c.season==='fall'?'Χειμερινό · ':c.season==='spring'?'Εαρινό · ':''}${esc(c.courseId)} · ${esc(c.name)}</strong>${c.detail?': '+esc(c.detail):''}</li>`).join('')}</ul></section>`:'';
 }).join(''):'<p>Δεν εντοπίστηκαν διαφορές στο ωρολόγιο ή στον κατάλογο σε σχέση με τα προηγούμενα δεδομένα σου.</p>';
 report.hidden=false;
}
function replaceSources(next){
 const replacements=new Map();
 for(const season of ['fall','spring']){
  let previous=data[season].events.filter(e=>!next[season].events.some(n=>n.id===e.id)),incoming=next[season].events.filter(e=>!data[season].events.some(o=>o.id===e.id));
  const same=(a,b)=>a.courseId===b.courseId&&norm(a.type)===norm(b.type);
  // ponytail: source rows have no stable IDs; match unique changes and ask for ambiguous groups.
  for(const anchor of [(a,b)=>a.day===b.day&&a.start===b.start&&a.end===b.end,(a,b)=>a.day===b.day&&a.room===b.room,(a,b)=>a.start===b.start&&a.end===b.end&&a.room===b.room,()=>true]){
   const pairs=[];
   for(const old of previous){const matches=incoming.filter(e=>same(old,e)&&anchor(old,e));if(matches.length===1&&previous.filter(e=>same(e,matches[0])&&anchor(e,matches[0])).length===1)pairs.push([old.id,matches[0].id]);}
   for(const [oldId,newId]of pairs)replacements.set(oldId,newId);
   previous=previous.filter(e=>!pairs.some(([id])=>e.id===id));incoming=incoming.filter(e=>!pairs.some(([,id])=>e.id===id));
  }
 }
 const changes=sourceChanges(data,next,replacements);
 for(const key of ['labs','excluded'])state[key]=[...new Set(state[key].map(id=>replacements.get(id)||id))];
 data=next;
 rebuildDataIndexes();
 const ids=new Set([...data.fall.events,...data.spring.events].map(e=>e.id));
 return {unresolved:[...state.labs,...state.excluded].filter(id=>!ids.has(id)).length,changes};
}
function setSyncStatus(text,error=false){
 const el=$('syncStatus');if(!el)return;
 el.textContent=text;el.hidden=!text;el.classList.toggle('error',error);
 el.setAttribute('role',error?'alert':'status');
 el.setAttribute('aria-live',error?'assertive':'polite');
}
async function refresh(){
 if(busy)return;busy=true;$('refresh').disabled=true;$('importFile').disabled=true;
 const progress=msg=>{setSyncStatus(msg);if(!$('sourcesDialog').open)notify(msg);};
 try{
  if(navigator.onLine===false)throw new Error('δεν υπάρχει σύνδεση στο διαδίκτυο');
  // The chosen service first, then whichever worked last. Direct only if chosen: the department's site blocks browsers.
  let services=[...new Set([state.provider,'jina','allorigins'])];
  const load=async(kind,parse)=>{const {service,value}=await fromAnyService(services,async name=>parse(await fetchSource(kind,name)));services=[...new Set([service,...services])];return value;};
  // The same rules as the nightly job (scripts/refresh-data.mjs): a page that looks broken never replaces good data.
  progress('1/3 · Ανάκτηση καταλόγου μαθημάτων…');
  const catalog=await load('catalog',html=>{const parsed=SourceParser.parseCatalog(html);if(parsed.length<Math.max(20,data.catalog.filter(c=>!c.archived).length*.8))throw new Error(`η πηγή επέστρεψε μόνο ${parsed.length} μαθήματα στον κατάλογο`);return parsed;});
  const timetable=season=>html=>{const snapshot=SourceParser.parseTimetable(html,season,catalog),before=data[season].events.length,after=snapshot.events.length;if(data[season].published&&!after||after<before*.5)throw new Error(`η πηγή επέστρεψε μόνο ${after} από τις ${before} συναντήσεις του ${season==='fall'?'χειμερινού':'εαρινού'}`);return snapshot;};
  progress('2/3 · Ανάκτηση χειμερινού ωρολογίου…');const fall=await load('fall',timetable('fall'));
  progress('3/3 · Ανάκτηση εαρινού ωρολογίου…');const spring=await load('spring',timetable('spring'));
  const oldCount=data.fall.events.length+data.spring.events.length,{unresolved,changes}=replaceSources({catalog:preserveCatalog(catalog),fall,spring,catalogFetchedAt:new Date().toISOString()});persist();render();
  const doneMsg=`Η ανανέωση ολοκληρώθηκε: ${plural(fall.events.length,'χειμερινή','χειμερινές')} και ${plural(spring.events.length,'εαρινή συνάντηση','εαρινές συναντήσεις')} (προηγουμένως ${oldCount} συνολικά). Οι επιλογές μαθημάτων διατηρήθηκαν.${unresolved?' Υπάρχουν παλιές επιλογές συναντήσεων που χρειάζονται επανέλεγχο στις λεπτομέρειες των μαθημάτων.':''}${!spring.published?' Η εαρινή πηγή είναι κενή.':''}`;
  setSyncStatus(doneMsg,unresolved>0);notify(doneMsg,unresolved>0);
  showUpdateReport(changes);
 }catch(error){
  const errMsg=`Η ανανέωση δεν ολοκληρώθηκε: ${plainError(error)}. ${navigator.onLine===false?'':'Δοκιμάστηκαν όλες οι υπηρεσίες. '}Διατηρήθηκαν όλα τα προηγούμενα δεδομένα. Δοκίμασε ξανά σε λίγο ή εισήγαγε μια αποθηκευμένη επίσημη σελίδα από τις «Πηγές & ενημέρωση».`;
  setSyncStatus(errMsg,true);notify(errMsg,true);
 }finally{busy=false;$('refresh').disabled=false;$('importFile').disabled=false;}
}
async function importHtml(){
 const file=$('importFile').files[0];if(!file)return;
 $('importFile').removeAttribute('aria-invalid');$('importFile').removeAttribute('aria-describedby');
 $('importStatus').setAttribute('role','status');$('importStatus').textContent='Ανάγνωση αρχείου…';
 try{if(file.size>4000000)throw new Error('Το αρχείο είναι μεγαλύτερο από 4 MB.');const html=await file.text(),kind=$('importKind').value;let next;if(kind==='catalog'){const catalog=SourceParser.parseCatalog(html);next={...data,catalog:preserveCatalog(catalog),catalogFetchedAt:new Date().toISOString()};}else{const snapshot=SourceParser.parseTimetable(html,kind,data.catalog);next={...data,[kind]:snapshot};}const {unresolved,changes}=replaceSources(next);persist();render();$('importStatus').textContent='';closeDialog($('sourcesDialog'));notify('Η επίσημη σελίδα εισήχθη. Η ημερομηνία δείχνει την εισαγωγή· η σελίδα μπορεί να έχει αποθηκευτεί παλαιότερα.'+(unresolved?' Υπάρχουν παλιές επιλογές συναντήσεων που χρειάζονται επανέλεγχο στις λεπτομέρειες των μαθημάτων.':''),unresolved>0);showUpdateReport(changes);}catch(error){$('importStatus').setAttribute('role','alert');$('importStatus').textContent='Η εισαγωγή απορρίφθηκε: '+plainError(error)+'. Τα προηγούμενα δεδομένα διατηρήθηκαν.';$('importFile').setAttribute('aria-invalid','true');$('importFile').setAttribute('aria-describedby','importStatus');}finally{$('importFile').value='';}
}
async function downloadCopy(){
 $('saveCopy').disabled=true;
 try{
 const root=document.documentElement.cloneNode(true),json=v=>JSON.stringify(v).replace(/</g,'\\u003c');root.querySelector('#initial-data').textContent=json(data);root.querySelector('#guide-data').textContent=json(GUIDE);root.querySelector('#initial-state').textContent=json({...state,storageId:crypto.randomUUID()});root.querySelectorAll('dialog').forEach(d=>d.removeAttribute('open'));root.querySelector('#notice').hidden=true;root.querySelector('#updateReport').hidden=true;root.querySelector('#refresh').disabled=false;
 root.querySelector('#saveCopy').disabled=false;root.classList.remove('is-loading','is-intro','scroll-docked','has-3d');delete root.dataset.vt;root.querySelector('body')?.classList.remove('rail-open');root.querySelectorAll('[inert]').forEach(el=>el.removeAttribute('inert'));root.querySelector('#load-data')?.remove();root.querySelector('.dock-mark')?.remove();root.querySelectorAll('link[rel=preload],link[rel=modulepreload],link[rel=manifest],link[rel=apple-touch-icon]').forEach(link=>link.remove());root.querySelector('#updateToast').hidden=true;root.querySelector('#dataMenu')?.removeAttribute('open');root.querySelectorAll('.now-line,.next-card,.time-pill,.event-state,.time-guide,.flight,.leaving,.unfolding').forEach(node=>node.remove());const snapTip=root.querySelector('#heroTip');if(snapTip){snapTip.classList.remove('on');snapTip.style.removeProperty('translate');snapTip.replaceChildren();}root.querySelector('.hero-stage')?.classList.remove('live','docked','still');const snapWrap=root.querySelector('#calendarWrap');if(snapWrap){snapWrap.style.removeProperty('--chrome');snapWrap.style.removeProperty('--blocks');}root.querySelector('#emptyState')?.style.removeProperty('opacity');root.querySelectorAll('.day-column.is-hot').forEach(el=>el.classList.remove('is-hot'));root.querySelectorAll('.meeting[data-mark]').forEach(block=>{block.classList.remove('is-now','is-next');block.setAttribute('aria-label',block.dataset.label);delete block.dataset.label;delete block.dataset.mark;});root.querySelectorAll('.meeting').forEach(el=>{el.classList.remove('course-highlight','trace');el.style.removeProperty('--dealt');});root.querySelectorAll('.meeting.is-tilting').forEach(el=>{el.classList.remove('is-tilting');el.style.removeProperty('transform');el.style.removeProperty('--mx');el.style.removeProperty('--my');});for(const el of root.querySelectorAll('.time-tick'))el.style.removeProperty('opacity');root.querySelectorAll('.course.is-linked').forEach(el=>el.classList.remove('is-linked'));root.querySelectorAll('.hero-cta,.hero-cta .cta-label').forEach(el=>el.style.removeProperty('translate'));root.querySelectorAll('.sign-off b').forEach(el=>{el.style.removeProperty('translate');el.style.removeProperty('rotate');el.style.removeProperty('scale');});root.querySelector('#conflictStat')?.classList.remove('is-cleared');root.querySelector('.hero-cta')?.setAttribute('href','#planner');root.querySelectorAll('.hero-title .hl-ch').forEach(ch=>ch.replaceWith(ch.textContent));
 const fetchAsset=async url=>{const response=await fetch(url);if(!response.ok)throw Error('HTTP '+response.status+'.');return response;};
 await Promise.all([
  ...[...root.querySelectorAll('script[src]')].map(async script=>{const code=await(await fetchAsset(new URL(script.getAttribute('src'),document.baseURI))).text();script.removeAttribute('src');script.textContent=code;}),
  ...[...root.querySelectorAll('link[rel="stylesheet"]')].map(async link=>{
   const url=new URL(link.getAttribute('href'),document.baseURI);let css=await(await fetchAsset(url)).text();
   const urls=await Promise.all([...css.matchAll(/url\(([^)]+)\)/g)].map(async match=>{
    const path=match[1].trim().replace(/^['"]|['"]$/g,'');if(path.startsWith('data:'))return [match[0],match[0]];
    const blob=await(await fetchAsset(new URL(path,url))).blob(),encoded=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Δεν διαβάστηκε η γραμματοσειρά.'));reader.readAsDataURL(blob);});
    return [match[0],`url("${encoded}")`];
   }));
   for(const [from,to]of urls)css=css.replace(from,to);const style=document.createElement('style');style.textContent=css;link.replaceWith(style);
  })
 ]);
 saveFile(new Blob(['<!doctype html>\n'+root.outerHTML],{type:'text/html;charset=utf-8'}),'THMMY-programma-'+new Date().toISOString().slice(0,10)+'.html');
 }catch(error){notify('Δεν δημιουργήθηκε το αυτοτελές αντίγραφο: '+plainError(error)+'. Έλεγξε τη σύνδεση και δοκίμασε ξανά. Τα δεδομένα σου δεν άλλαξαν.',true);}finally{$('saveCopy').disabled=false;}
}
const TRANSFER_LIMIT=1000000;
let pendingTransfer=null,transferAttempt=0;
function validateTransfer(payload){
 const fail=()=>{throw new Error('Ο κωδικός περιέχει μη έγκυρα ή ελλιπή δεδομένα. Δημιούργησε νέο κωδικό από την «Εξαγωγή» ή δοκίμασε το αρχείο .txt.');};
 const object=v=>{if(!v||typeof v!=='object'||Array.isArray(v))fail();return v;};
 const text=(v,max=500)=>{if(typeof v!=='string'||v.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v))fail();return v;};
 const integer=(v,min,max)=>{if(!Number.isInteger(v)||v<min||v>max)fail();return v;};
 const choice=(v,options)=>{if(!options.includes(v))fail();return v;};
 const flag=v=>choice(v,[true,false]);
 const array=(v,max)=>{if(!Array.isArray(v)||v.length>max)fail();return v;};
 const code=v=>{if(!/^ECE\d{3,4}$/.test(text(v,7)))fail();return v;};
 const ids=(v,meeting=false)=>{const list=array(v,meeting?5000:1000).map(x=>meeting?text(x,2048):code(x));if(new Set(list).size!==list.length||meeting&&list.some(x=>!/^(fall|spring)\|ECE\d{3,4}\|/.test(x)))fail();return list;};
 const date=v=>{text(v,40);if(!Number.isFinite(Date.parse(v)))fail();return v;};
 const officialUrl=v=>{let url;try{url=new URL(text(v,2048));}catch{fail();}if(url.origin!=='https://www.e-ce.uth.gr'||url.username||url.password)fail();return url.href;};
 object(payload);object(payload.data);const source=payload.data;
 const catalog=array(source.catalog,1000).map(c=>{object(c);const item={id:code(c.id),name:text(c.name,300),semester:integer(c.semester,1,10),domain:c.domain===null?null:text(c.domain,300),mandatory:flag(c.mandatory),url:c.url===null?null:officialUrl(c.url)};if(!item.name.trim())fail();if(c.wpId!==undefined){if(!/^\d{1,16}$/.test(text(c.wpId,16)))fail();item.wpId=c.wpId;}if(c.archived!==undefined)item.archived=flag(c.archived);return item;});
 const known=new Set(catalog.map(c=>c.id));if(!catalog.length||known.size!==catalog.length)fail();
 const snapshot=season=>{const s=object(source[season]);if(s.sourceUrl!==SOURCES[season])fail();const events=array(s.events,3000).map(e=>{
  object(e);const item={id:text(e.id,2048),courseId:code(e.courseId),semester:integer(e.semester,1,10),day:integer(e.day,0,4),start:integer(e.start,0,1439),end:integer(e.end,1,1440),type:text(e.type,150),room:text(e.room,300),teacher:text(e.teacher,2000),url:e.url===null?null:officialUrl(e.url)};
  const expected=[season,item.courseId,item.day,item.start,item.end,item.type,item.room].map(v=>encodeURIComponent(String(v))).join('|');
  if(item.end<=item.start||!known.has(item.courseId)||item.id!==expected)fail();return item;
 });if(new Set(events.map(e=>e.id)).size!==events.length)fail();return{events,published:flag(s.published),sourceUrl:SOURCES[season],fetchedAt:date(s.fetchedAt)};};
 const nextData={catalog,fall:snapshot('fall'),spring:snapshot('spring'),catalogFetchedAt:date(source.catalogFetchedAt)};
 const s=object(payload.state);object(s.selected);
 const nextState={season:choice(s.season,['fall','spring']),selected:{fall:ids(s.selected.fall),spring:ids(s.selected.spring)},passed:ids(s.passed),excluded:ids(s.excluded,true),labs:ids(s.labs,true),review:ids(s.review),creditTo:{},colors:{},colorMode:choice(s.colorMode,['semester','course']),entryYear:choice(s.entryYear,['','new','old']),studySemester:choice(s.studySemester,['',...Array.from({length:16},(_,i)=>String(i+1))]),passedComplete:flag(s.passedComplete),provider:choice(s.provider,['jina','allorigins','direct'])};
 for(const id of [...nextState.passed,...nextState.selected.fall,...nextState.selected.spring])if(!known.has(id))fail();
 const credits=Object.entries(object(s.creditTo)),colors=Object.entries(object(s.colors));if(credits.length>1000||colors.length>1010)fail();
 for(const [key,value]of credits)nextState.creditTo[code(key)]=integer(value,1,10);
 for(const [key,value]of colors){if(!/^(ECE\d{3,4}|semester-(10|[1-9]))$/.test(key)||!/^#[\da-f]{6}$/i.test(text(value,7)))fail();nextState.colors[key]=value;}
 return{state:nextState,data:nextData,theme:choice(payload.theme,['system','light','dark'])};
}
// THMMY2 codes carry only the user's choices; the timetable itself comes from the public source.
// Format: THMMY2:key=value;... with course codes as their 3-4 digits and meetings as <f|s><course>-<day>-<start>.
async function encodeTransfer(){
 validateTransfer({state,data,theme:themePreference});
 const num=ids=>ids.map(id=>id.slice(3)).join(','),events=[...data.fall.events,...data.spring.events];
 const meet=keys=>keys.map(key=>events.find(e=>e.id===key)).filter(Boolean).map(e=>`${e.id[0]}${e.courseId.slice(3)}-${e.day}-${e.start}`).join(',');
 const fields={t:state.season==='spring'?'s':'',f:num(state.selected.fall),s:num(state.selected.spring),p:num(state.passed),r:num(state.review),
  c:Object.entries(state.creditTo).map(([id,n])=>id.slice(3)+':'+n).join(','),
  k:Object.entries(state.colors).map(([key,hex])=>(key.startsWith('semester-')?'s'+key.slice(9):key.slice(3))+':'+hex.slice(1)).join(','),
  l:meet(state.labs),x:meet(state.excluded),m:state.colorMode==='course'?'c':'',y:{new:'n',old:'o'}[state.entryYear]||'',e:state.studySemester,
  q:state.passedComplete?'1':'',v:{allorigins:'a',direct:'d'}[state.provider]||'',h:{light:'l',dark:'d'}[themePreference]||''};
 return 'THMMY2:'+Object.entries(fields).filter(([,value])=>value).map(([key,value])=>key+'='+value).join(';');
}
function decodeCompact(code){
 const fail=()=>{throw new Error('Ο κωδικός είναι αλλοιωμένος ή ελλιπής. Αντέγραψέ τον ξανά ολόκληρο.');};
 const fields={};for(const part of code.slice(7).split(';').filter(Boolean)){const i=part.indexOf('=');if(i<1||fields[part.slice(0,i)]!==undefined)fail();fields[part.slice(0,i)]=part.slice(i+1);}
 const list=key=>fields[key]?fields[key].split(','):[],known=new Set(data.catalog.map(c=>c.id));let dropped=0;
 const ids=key=>[...new Set(list(key).map(n=>{if(!/^\d{3,4}$/.test(n))fail();return 'ECE'+n;}))].filter(id=>known.has(id)||(dropped++,false));
 const meetings=key=>[...new Set(list(key).flatMap(ref=>{const m=/^([fs])(\d{3,4})-([0-4])-(\d{1,4})$/.exec(ref);if(!m)fail();const found=data[m[1]==='f'?'fall':'spring'].events.filter(e=>e.courseId==='ECE'+m[2]&&e.day===Number(m[3])&&e.start===Number(m[4])).map(e=>e.id);if(!found.length)dropped++;return found;}))];
 const pairs=key=>list(key).map(item=>{const i=item.indexOf(':');if(i<1)fail();return [item.slice(0,i),item.slice(i+1)];});
 const creditTo={},colors={};
 for(const [n,value]of pairs('c')){if(!/^\d{3,4}$/.test(n)||!/^\d{1,2}$/.test(value))fail();if(known.has('ECE'+n))creditTo['ECE'+n]=Number(value);}
 for(const [key,hex]of pairs('k'))colors[key.startsWith('s')?'semester-'+key.slice(1):'ECE'+key]='#'+hex;
 const next={season:fields.t==='s'?'spring':'fall',selected:{fall:ids('f'),spring:ids('s')},passed:ids('p'),review:ids('r'),excluded:meetings('x'),labs:meetings('l'),creditTo,colors,
  colorMode:fields.m==='c'?'course':'semester',entryYear:{n:'new',o:'old'}[fields.y]||'',studySemester:fields.e||'',passedComplete:fields.q==='1',provider:{a:'allorigins',d:'direct'}[fields.v]||'jina'};
 return {...validateTransfer({state:next,data,theme:{l:'light',d:'dark'}[fields.h]||'system'}),dropped};
}
async function decodeTransfer(input){
 if(input.length>200000)throw new Error('Ο κωδικός ξεπερνά το επιτρεπόμενο μέγεθος.');
 const code=input.replace(/\s/g,'');
 if(code.startsWith('THMMY2:')){if(!/^THMMY2:[A-Za-z0-9=;,:-]*$/.test(code))throw new Error('Ο κωδικός είναι αλλοιωμένος ή ελλιπής. Αντέγραψέ τον ξανά ολόκληρο.');return decodeCompact(code);}
 if(/^THMMY\d+[.:]/.test(code)&&!code.startsWith('THMMY1.'))throw new Error('Αυτή η έκδοση κωδικού δεν υποστηρίζεται. Άνοιξε την τελευταία έκδοση της εφαρμογής.');
 if(!/^THMMY1\.[A-Za-z0-9_-]+$/.test(code))throw new Error('Επικόλλησε ολόκληρο τον κωδικό που αρχίζει με THMMY.');
 if(typeof DecompressionStream==='undefined')throw new Error('Ο browser δεν υποστηρίζει εισαγωγή κωδικών. Χρησιμοποίησε έναν ενημερωμένο browser.');
 let payload;
 try{
  const compressed=Uint8Array.from(atob(code.slice(7).replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
  const reader=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(),chunks=[];let length=0;
  while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>TRANSFER_LIMIT){await reader.cancel();throw new Error('size');}chunks.push(value);}
  const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 }catch{throw new Error('Ο κωδικός είναι αλλοιωμένος, ελλιπής ή υπερβολικά μεγάλος. Δημιούργησε ή αντέγραψέ τον ξανά.');}
 return validateTransfer(payload);
}
function resetTransferPreview(){pendingTransfer=null;transferAttempt++;$('transferPreview').hidden=true;$('restoreTransfer').disabled=true;$('inspectTransfer').disabled=false;$('transferStatus').setAttribute('role','status');$('transferStatus').textContent='';$('importCode').removeAttribute('aria-invalid');$('importCode').removeAttribute('aria-describedby');}
async function inspectTransfer(){
 resetTransferPreview();const attempt=transferAttempt;$('inspectTransfer').disabled=true;$('transferStatus').textContent='Έλεγχος αντιγράφου…';
 try{
  const decoded=await decodeTransfer($('importCode').value);if(attempt!==transferAttempt)return;pendingTransfer=decoded;
  const s=decoded.state,review=ids=>ids.filter(id=>s.review.includes(id)).length;
  $('transferSummary').textContent=`${plural(s.passed.length,'περασμένο','περασμένα')}, ${plural(s.selected.fall.length,'χειμερινό','χειμερινά')} (${review(s.selected.fall)} προς έλεγχο), ${plural(s.selected.spring.length,'εαρινό','εαρινά')} (${review(s.selected.spring)} προς έλεγχο). ${plural(Object.keys(s.creditTo).length,'χρέωση εξαμήνου','χρεώσεις εξαμήνων')}, ${plural(s.labs.length,'εργαστηριακή επιλογή','εργαστηριακές επιλογές')}, ${plural(s.excluded.length,'κρυμμένη συνάντηση','κρυμμένες συναντήσεις')}. Προφίλ: ${s.studySemester?s.studySemester+'ο εξάμηνο':'χωρίς εξάμηνο'}, ${s.passedComplete?'πλήρης λίστα περασμένων':'μη επιβεβαιωμένη λίστα περασμένων'}. Χειμερινή πηγή: ${dateText(decoded.data.fall.fetchedAt)}, εαρινή πηγή: ${dateText(decoded.data.spring.fetchedAt)}.${decoded.dropped?` ${decoded.dropped===1?'1 στοιχείο δεν υπάρχει στο τρέχον ωρολόγιο και παραλείπεται.':`${decoded.dropped} στοιχεία δεν υπάρχουν στο τρέχον ωρολόγιο και παραλείπονται.`}`:''}`;
  $('transferPreview').hidden=false;$('restoreTransfer').disabled=false;$('transferStatus').textContent='Ο κωδικός είναι έγκυρος. Δεν έχει αλλάξει τίποτα ακόμα.';
 }catch(error){if(attempt===transferAttempt){$('transferStatus').setAttribute('role','alert');$('transferStatus').textContent=error.message;$('importCode').setAttribute('aria-invalid','true');$('importCode').setAttribute('aria-describedby','transferStatus');}}finally{if(attempt===transferAttempt)$('inspectTransfer').disabled=false;}
}
function restoreTransfer(){
 if(!pendingTransfer)return;
 if(busy){$('transferStatus').textContent='Περίμενε να ολοκληρωθεί η ανανέωση των πηγών και πάτησε ξανά επαναφορά.';return;}
 const next=pendingTransfer,nextState={...next.state};if(state.storageId)nextState.storageId=state.storageId;
 try{localStorage.setItem(STORE,JSON.stringify({version:1,data:next.data,state:nextState}));}catch{$('transferStatus').textContent='Η αποθήκευση απέτυχε. Δεν άλλαξαν τα δεδομένα σου. Έλεγξε τον διαθέσιμο χώρο και τις ρυθμίσεις αποθήκευσης του browser.';return;}
 data=next.data;state=nextState;rebuildDataIndexes();themePreference=next.theme;applyTheme();$('theme').value=themePreference;themeIcon();
 let themeSaved=true;try{localStorage.setItem('thmmy-planner-theme',themePreference);}catch{themeSaved=false;}
 $('search').value='';$('semesterFilter').value='';$('listFilter').value='offered';render();closeDialog($('transferDialog'));
 notify('Το αντίγραφο επαναφέρθηκε και αποθηκεύτηκε σε αυτόν τον browser.'+(themeSaved?'':' Το θέμα εφαρμόστηκε, αλλά δεν μπόρεσε να αποθηκευτεί η προτίμησή του.'),!themeSaved);
}
$('transferButton').onclick=()=>{resetTransferPreview();$('importCode').value='';$('transferFile').value='';$('exportCode').value='';$('exportTransfer').hidden=true;$('exportStatus').textContent='';$('transferDialog').showModal();};
$('transferDialog').addEventListener('close',resetTransferPreview);
$('importCode').addEventListener('input',resetTransferPreview);
$('inspectTransfer').onclick=inspectTransfer;$('restoreTransfer').onclick=restoreTransfer;
$('generateTransfer').onclick=async()=>{
 $('generateTransfer').disabled=true;$('exportTransfer').hidden=true;$('exportCode').value='';$('exportStatus').textContent='Δημιουργία αντιγράφου…';
 try{$('exportCode').value=await encodeTransfer();$('exportTransfer').hidden=false;$('exportStatus').textContent='Έτοιμο. Αντέγραψε ολόκληρο τον κωδικό ή κράτησε το αρχείο .txt.';}catch(error){$('exportStatus').textContent=error.message;}finally{$('generateTransfer').disabled=false;}
};
$('copyTransfer').onclick=async()=>{try{await navigator.clipboard.writeText($('exportCode').value);$('exportStatus').textContent='Ο κωδικός αντιγράφηκε.';}catch{$('exportCode').focus();$('exportCode').select();$('exportStatus').textContent='Η αυτόματη αντιγραφή δεν επιτρέπεται. Ο κωδικός επιλέχθηκε: χρησιμοποίησε Ctrl+C ή την εντολή Αντιγραφή.';}};
$('downloadTransfer').onclick=()=>saveFile(new Blob([$('exportCode').value+'\n'],{type:'text/plain;charset=utf-8'}),'THMMY-backup-'+new Date().toISOString().slice(0,10)+'.txt');
$('transferFile').onchange=async()=>{resetTransferPreview();const file=$('transferFile').files[0],attempt=transferAttempt;if(!file)return;try{if(file.size>200000)throw new Error('Το αρχείο είναι μεγαλύτερο από 200 KB.');const code=await file.text();if(attempt!==transferAttempt)return;$('importCode').value=code;await inspectTransfer();}catch(error){if(attempt===transferAttempt){$('transferStatus').setAttribute('role','alert');$('transferStatus').textContent=error.message;$('importCode').setAttribute('aria-invalid','true');$('importCode').setAttribute('aria-describedby','transferStatus');}}finally{$('transferFile').value='';}};
$('semesterFilter').length=1;$('studySemester').length=1;
// The theme pill shows the icon of the current choice: sun, moon, or both for the system setting.
const themeIcon=()=>$('themeIcon').setAttribute('href','#i-'+({system:'sunmoon',light:'sun',dark:'moon'}[themePreference]||'sunmoon'));
$('theme').value=themePreference;themeIcon();
$('theme').onchange=()=>{
 themePreference=$('theme').value;applyTheme();themeIcon();
 try{localStorage.setItem('thmmy-planner-theme',themePreference);}catch{notify('Το θέμα άλλαξε, αλλά ο browser δεν μπόρεσε να αποθηκεύσει την προτίμησή σου.',true);}
};
for(let i=1;i<=10;i++)$('semesterFilter').add(new Option(`${i}ο εξάμηνο`,i));for(let i=1;i<=16;i++)$('studySemester').add(new Option(i===16?'16ο ή μεταγενέστερο':`${i}ο εξάμηνο`,i));
// event.detail is 0 for keyboard activation: those stay instant, with no morph or flight.
let detailOpener=null;
document.addEventListener('click',event=>{const b=event.target.closest('button');if(!b)return;if(b.dataset.detail){detailOpener={event:b.dataset.event,detail:b.dataset.detail};if(event.detail===0)openDetail(b.dataset.detail);else morphOpen(b,b.dataset.detail);}else if(b.dataset.toggle)toggleCourse(b.dataset.toggle,event.detail!==0);else if(b.hasAttribute('data-show-all')){$('semesterFilter').value='';$('listFilter').value='all';renderList();}else if(b.hasAttribute('data-open-passed'))openProfile(true);else if(b.hasAttribute('data-open-profile'))openProfile();else if(b.hasAttribute('data-print'))window.print();else if(b.dataset.resetMeetings)resetMeetings(b.dataset.resetMeetings);else if(b.dataset.close)closeDialog($(b.dataset.close));else if(b.hasAttribute('data-guide'))$('guideDialog').showModal();else if(b.dataset.season){const next=b.dataset.season;if(next===state.season)return;state.season=next;persist();if(event.detail===0){instantRender=true;try{render();}finally{instantRender=false;}}else render();}});
// Escape closes through the same exit. The browser only lets the page delay it after a click or key that opened it.
for(const dialog of document.querySelectorAll('dialog')){
 dialog.addEventListener('cancel',event=>{if(!event.cancelable)return;event.preventDefault();closeDialog(dialog);});
 // A click on the backdrop lands on the dialog itself, outside its box.
 dialog.addEventListener('click',event=>{if(event.target!==dialog)return;const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)closeDialog(dialog);});
}
// The block that opened the details may have been re-rendered meanwhile: hand focus back to its replacement.
$('courseDialog').addEventListener('close',()=>{
 delete document.documentElement.dataset.vt;
 const from=detailOpener;detailOpener=null;if(!from)return;
 requestAnimationFrame(()=>{const a=document.activeElement;if(a&&a!==document.body&&!$('courseDialog').contains(a))return;(from.event&&$('calendar').querySelector(`[data-event="${CSS.escape(from.event)}"]`)||$('calendar').querySelector(`[data-detail="${CSS.escape(from.detail)}"]`)||$('courseList').querySelector(`[data-detail="${CSS.escape(from.detail)}"]`)||$('search')).focus({preventScroll:true});});
});
document.addEventListener('change',event=>{const e=event.target;if(e.dataset.passAll){for(const c of data.catalog)if(c.semester===Number(e.dataset.passAll)&&!c.archived)state.passed=setIn(state.passed,c.id,e.checked);persist();render();syncPassedChecklist();}if(e.dataset.passed)setPassed(e.dataset.passed,e.checked);if(e.dataset.review){state.review=setIn(state.review,e.dataset.review,e.checked);persist();renderList();renderSchedule();}if(e.dataset.meeting){const m=allMeetings().find(m=>m.id===e.dataset.meeting);if(m){if(isLab(m))state.labs=setIn(state.labs,m.id,e.checked);else state.excluded=setIn(state.excluded,m.id,!e.checked);persist();renderList();renderSchedule();}}if(e.dataset.credit){const id=e.dataset.credit;if(e.value)state.creditTo[id]=Number(e.value);else delete state.creditTo[id];persist();renderSchedule();if(detailId===id&&$('courseDialog').open){renderDetail(id);$('detailBody').querySelector('[data-credit]')?.focus();}}if(e.dataset.color){state.colors[e.dataset.color]=e.value;persist();renderList();renderSchedule();}});
$('search').addEventListener('input',renderList);$('semesterFilter').addEventListener('change',renderList);$('listFilter').addEventListener('change',renderList);$('colorMode').addEventListener('change',e=>{state.colorMode=e.target.value;persist();renderList();renderSchedule();});
$('profileButton').onclick=()=>openProfile();
// The profile saves as it changes, like everything else here; closing it can no longer lose an edit.
const studyFilter=()=>{if(state.studySemester&&Number(state.studySemester)<=10)$('semesterFilter').value=state.studySemester;};
for(const id of ['entryYear','studySemester','passedComplete'])$(id).addEventListener('change',()=>{state.entryYear=$('entryYear').value;const semester=$('studySemester').value,moved=semester!==state.studySemester;state.studySemester=semester;state.passedComplete=$('passedComplete').checked;persist();if(moved)studyFilter();render();});
$('saveProfile').onclick=()=>closeDialog($('profileDialog'));
$('fillRail').onclick=$('fillWeek').onclick=fillCourses;
$('dayTabs').onclick=e=>{const tab=e.target.closest('button');if(tab)showDay(tab.dataset.day==='all'?'all':Number(tab.dataset.day));};
$('dayTabs').onkeydown=e=>{
 const tabs=[...$('dayTabs').children],at=tabs.findIndex(t=>t.getAttribute('aria-pressed')==='true');
 const to={ArrowLeft:at-1,ArrowRight:at+1,Home:0,End:tabs.length-1}[e.key];
 if(to===undefined)return;e.preventDefault();
 const tab=tabs[(to+tabs.length)%tabs.length];showDay(tab.dataset.day==='all'?'all':Number(tab.dataset.day),true);tab.focus();
};
{
 // A clear sideways swipe (twice as wide as it is tall) turns the day; a vertical scroll never does.
 let x=0,y=0,touchId=null;
 $('calendarWrap').addEventListener('touchstart',e=>{
  if(e.touches.length!==1){touchId=null;return;}
  const t=e.touches[0];touchId=t.identifier;x=t.clientX;y=t.clientY;
 },{passive:true});
 $('calendarWrap').addEventListener('touchcancel',()=>{touchId=null;},{passive:true});
 $('calendarWrap').addEventListener('touchend',e=>{
  if(touchId===null)return;
  const t=[...e.changedTouches].find(c=>c.identifier===touchId);
  if(!t)return;
  touchId=null;
  if(!phoneLayout.matches||phoneDay==='all'||$('dayTabs').hidden)return;
  const dx=t.clientX-x,dy=t.clientY-y;
  if(Math.abs(dx)<56||Math.abs(dx)<2*Math.abs(dy))return;
  const day=phoneDay+(dx<0?1:-1);if(day>=0&&day<5)showDay(day);
 },{passive:true});
}
// "/" or Ctrl/Cmd+K jumps to the search; Enter there adds the course when only one is left.
document.addEventListener('keydown',event=>{
 const isSlash=event.key==='/'&&!event.ctrlKey&&!event.metaKey&&!event.altKey;
 const isModK=(event.ctrlKey||event.metaKey)&&!event.altKey&&event.key.toLowerCase()==='k';
 if((!isSlash&&!isModK)||event.target.isContentEditable||event.target.closest('input,textarea,select')||document.querySelector('dialog[open]'))return;
 event.preventDefault();
 if(drawerMode.matches&&!railOpen())setRail(true,event.target instanceof HTMLElement?event.target:null,true);
 $('search').focus();
});
$('search').addEventListener('keydown',event=>{if(event.key!=='Enter')return;const rows=$('courseList').querySelectorAll('.course');if(rows.length===1)toggleCourse(rows[0].dataset.course,false);});
$('sourcesButton').onclick=()=>{setSyncStatus('');$('sourcesDialog').showModal();};$('guideButton').onclick=()=>$('guideDialog').showModal();$('provider').onchange=e=>{state.provider=e.target.value;persist();};$('refresh').onclick=refresh;$('importFile').onchange=importHtml;$('saveCopy').onclick=downloadCopy;$('printButton').onclick=()=>window.print();
// The course rail: docked beside the week on wide screens; up to 1180px a drawer (side panel on tablets,
// bottom sheet on phones). The floating button reaches it from anywhere in a long week.
const drawerMode=matchMedia('(max-width:1180px)'),phone=matchMedia('(max-width:860px)'),pushMode=matchMedia('(min-width:961px) and (max-width:1180px)');
const overlayRail=()=>phone.matches||(drawerMode.matches&&!pushMode.matches);
const RAIL_INERT=['.masthead','.hero','.schedule-panel','footer','#railFab'];
function syncRailModal(shown){
 const modal=shown&&overlayRail(),sb=$('courseSidebar');
 if(modal){sb.setAttribute('role','dialog');sb.setAttribute('aria-modal','true');}
 else{sb.removeAttribute('role');sb.removeAttribute('aria-modal');}
 for(const sel of RAIL_INERT){const el=document.querySelector(sel);if(el)el.inert=modal;}
}
let railOpener=null;
function railOpen(){return drawerMode.matches?document.body.classList.contains('rail-open'):!document.body.classList.contains('wide-layout');}
function setRail(open,opener,instant=false){
 const sb=$('courseSidebar');
 if(instant)sb.classList.add('is-instant');
 if(drawerMode.matches)document.body.classList.toggle('rail-open',open);else document.body.classList.toggle('wide-layout',!open);
 if(instant){void sb.offsetWidth;requestAnimationFrame(()=>sb.classList.remove('is-instant'));}
 const shown=railOpen();
 syncRailModal(shown);
 for(const attr of ['aria-label','title'])$('focusSchedule').setAttribute(attr,shown?'Απόκρυψη μαθημάτων':'Εμφάνιση μαθημάτων');
 for(const id of ['focusSchedule','railFab'])$(id).setAttribute('aria-expanded',String(shown));
 hoveredCourse='';highlightCourse();fitCalendar();
 if(shown&&opener&&(drawerMode.matches||opener.id==='railFab')){railOpener=drawerMode.matches?opener:null;(phone.matches?$('railClose'):$('search')).focus({preventScroll:true});}
 // A frame later: the rail button only becomes visible (and focusable) once its visibility transition has started.
 // Only if focus is still in the drawer or was dropped: a click on the week or a Tab out already moved it on.
 else if(!shown&&railOpener){
  const back=railOpener;railOpener=null;
  const give=()=>{const a=document.activeElement;if(!a||a===document.body||$('courseSidebar').contains(a))back.focus({preventScroll:true});};
  // A frame may still be too early on the phone, so it tries again once the button's transition has run.
  requestAnimationFrame(()=>{give();if(document.activeElement!==back)back.addEventListener('transitionrun',give,{once:true});});
 }
}
$('focusSchedule').onclick=event=>{
 const change=()=>setRail(!railOpen(),$('focusSchedule'));
 // The week's width would snap: a short crossfade bridges it (not from the keyboard, not under reduced motion).
 if(document.startViewTransition&&!reducedMotion.matches&&event.detail!==0)document.startViewTransition(change).ready.catch(()=>{});else change();
};
$('skipToWeek').onclick=()=>($('calendarWrap').hidden?$('scheduleTitle'):$('calendarWrap')).focus();
$('conflictJump').onclick=$('checkJump').onclick=()=>{$('checks').open=true;$('checks').scrollIntoView({block:'start'});$('checks').firstElementChild.focus({preventScroll:true});};
$('railFab').onclick=()=>setRail(true,$('railFab'));
$('railClose').onclick=()=>setRail(false);
drawerMode.addEventListener('change',()=>{document.body.classList.remove('rail-open');railOpener=null;setRail(railOpen());});
pushMode.addEventListener('change',()=>syncRailModal(railOpen()));
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&drawerMode.matches&&railOpen()&&!document.querySelector('dialog[open]'))setRail(false,null,true);});
document.addEventListener('keydown',event=>{
 if(event.key!=='Tab'||!railOpen()||!overlayRail()||document.querySelector('dialog[open]'))return;
 const focusables=[...$('courseSidebar').querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter(el=>el.offsetParent!==null);
 if(!focusables.length)return;
 const first=focusables[0],last=focusables.at(-1),active=document.activeElement;
 if(event.shiftKey&&(active===first||!$('courseSidebar').contains(active))){event.preventDefault();last.focus();}
 else if(!event.shiftKey&&(active===last||!$('courseSidebar').contains(active))){event.preventDefault();first.focus();}
});
// Tablets close the drawer as the press starts; the phone's scrim waits for the click, or that click would fall through
// to the block under the scrim once it is gone. Where the week is pushed aside (styles.css) nothing is covered, so a
// press on the week leaves the drawer open.
document.addEventListener('pointerdown',event=>{if(!phone.matches&&!pushMode.matches&&drawerMode.matches&&railOpen()&&!event.target.closest('#courseSidebar,#focusSchedule,#railFab,dialog'))setRail(false);});
document.addEventListener('click',event=>{if(phone.matches&&railOpen()&&!event.target.closest('#courseSidebar,#railFab,dialog'))setRail(false);});
// Tabbing out of the drawer closes it instead of leaving it open over the page (a pushed-aside week is not covered, and a
// press on a block there moves focus too).
$('courseSidebar').addEventListener('focusout',event=>{if(drawerMode.matches&&railOpen()&&event.relatedTarget&&!event.relatedTarget.closest('#courseSidebar,dialog'+(pushMode.matches?',.schedule-panel':'')))setRail(false);});
// The phone sheet follows a finger dragged down from its handle or heading. Velocity is averaged over the last 80ms. It
// closes past 80px, or past 24px when that speed would carry it (projected 499ms on) past half its height; a flick back
// up or a cancelled touch springs it back. Dragged up it meets a rubber band, and a press mid-flight catches it there.
const sidebar=$('courseSidebar');let sheetDrag=null,sheetClearTimer=0;
const sheetVelocity=now=>{const recent=sheetDrag.samples.filter(s=>now-s[0]<=80),a=recent[0],b=recent.at(-1);return recent.length>1&&b[0]>a[0]?(b[1]-a[1])/(b[0]-a[0]):0;};
sidebar.addEventListener('pointerdown',event=>{if(sheetDrag||!event.isPrimary||event.pointerType!=='touch'||!phone.matches||!railOpen()||event.target.closest('button')||event.clientY>sidebar.querySelector('.panel-heading').getBoundingClientRect().bottom)return;clearTimeout(sheetClearTimer);const from=Math.max(0,new DOMMatrix(getComputedStyle(sidebar).transform).m42);sheetDrag={id:event.pointerId,y:event.clientY-from,dy:from,samples:[[event.timeStamp,event.clientY]]};sidebar.setPointerCapture(event.pointerId);sidebar.style.transition='none';sidebar.style.transform=`translateY(${from}px)`;});
sidebar.addEventListener('pointermove',event=>{if(sheetDrag?.id!==event.pointerId)return;const raw=event.clientY-sheetDrag.y;sheetDrag.dy=Math.max(0,raw);sheetDrag.samples.push([event.timeStamp,event.clientY]);sidebar.style.transform=`translateY(${raw<0?-40*(1-1/(-raw/40+1)):raw}px)`;});
for(const type of ['pointerup','pointercancel'])sidebar.addEventListener(type,event=>{
 if(sheetDrag?.id!==event.pointerId)return;
 const v=sheetVelocity(event.timeStamp),dy=sheetDrag.dy,close=type==='pointerup'&&v>-.2&&(dy>80||dy>24&&dy+v*499>sidebar.offsetHeight/2);
 sheetDrag=null;
 const dist=close?Math.max(0,sidebar.offsetHeight-dy):dy,speed=Math.max(0.65,Math.abs(v)),dur=Math.round(Math.min(320,Math.max(110,dist/speed)));
 const clear=()=>{clearTimeout(sheetClearTimer);if(!sheetDrag)sidebar.style.transition='';};
 clearTimeout(sheetClearTimer);sheetClearTimer=setTimeout(clear,dur+80);
 sidebar.addEventListener('transitionend',clear,{once:true});
 sidebar.style.transition=`transform ${dur}ms var(${close?'--ease':'--ease-drawer'})`;
 sidebar.style.transform='';
 if(close)setRail(false);
});
setRail(railOpen());
const dataMenu=$('dataMenu');let dataMenuClosing=false;
function closeDataMenu(refocus=false,instant=false){
 if(!dataMenu.open||dataMenuClosing)return;
 const menu=dataMenu.querySelector('.data-menu-actions');
 const finish=()=>{dataMenu.open=false;dataMenuClosing=false;if(refocus)queueMicrotask(()=>{if(!document.querySelector('dialog[open]'))dataMenu.querySelector('summary').focus();});};
 if(instant||reducedMotion.matches||!menu){finish();return;}
 dataMenuClosing=true;
 exit(menu,{opacity:[1,0],transform:['none','scale(.96) translateY(-4px)']},finish,140);
}
dataMenu.addEventListener('click',event=>{if(event.target.closest('button'))closeDataMenu(true,event.detail===0);},true);
dataMenu.addEventListener('focusout',event=>{if(!dataMenu.contains(event.relatedTarget))closeDataMenu(false,false);});
document.addEventListener('click',event=>{if(!dataMenu.contains(event.target))closeDataMenu(false,false);});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&dataMenu.open){closeDataMenu(true,true);event.preventDefault();}});
$('courseList').addEventListener('pointerover',event=>{if(event.pointerType==='touch')return;hoveredCourse=event.target.closest('.course')?.dataset.course||'';highlightCourse();});
$('courseList').addEventListener('pointerout',event=>{hoveredCourse=event.relatedTarget?.closest('.course')?.dataset.course||'';highlightCourse();});
for(const type of ['focusin','focusout'])$('courseList').addEventListener(type,()=>queueMicrotask(highlightCourse));
// Hovering or focusing a conflicting block traces the blocks it collides with.
function tracePartners(event){
 for(const b of $('calendar').querySelectorAll('.trace'))b.classList.remove('trace');
 const block=event.type==='pointerout'||event.type==='focusout'?null:event.target.closest('.meeting.conflict');
 if(block)for(const id of block.dataset.partners.split(' ').filter(Boolean))$('calendar').querySelector(`[data-event="${CSS.escape(id)}"]`)?.classList.add('trace');
}
for(const type of ['pointerover','pointerout','focusin','focusout'])$('calendar').addEventListener(type,tracePartners);
$('calendar').addEventListener('pointerover',event=>{if(!finePointer.matches||event.pointerType==='touch')return;setLinkedCourse(event.target.closest('.meeting')?.dataset.detail||'');});
$('calendar').addEventListener('pointerout',event=>{if(!finePointer.matches||event.pointerType==='touch')return;setLinkedCourse(event.relatedTarget?.closest?.('#calendar .meeting')?.dataset.detail||'');});

reducedMotion.addEventListener('change',()=>{if(reducedMotion.matches)document.getAnimations().filter(a=>a.timeline===document.timeline).forEach(a=>a.cancel());});
renderGuide();
$('guideContent').insertAdjacentHTML('beforeend','<details><summary>Αναλυτικές σημειώσεις οδηγού και παραπομπές</summary><ul>'+(GUIDE.rules||[]).map(r=>`<li>${esc(r.text)} <small>(σ. ${esc(r.pages.join(', '))})</small></li>`).join('')+'</ul></details>');
// A published snapshot newer than the saved data (the nightly refresh, .github/workflows/refresh-data.yml) is taken in
// the way a manual refresh is: meeting choices are remapped, selected courses that left the catalog are kept, and the
// report lists what changed. Data the visitor refreshed more recently than the snapshot stays.
const fetchedAt=d=>Math.max(...[d.catalogFetchedAt,d.fall?.fetchedAt,d.spring?.fetchedAt].map(t=>Date.parse(t)||0));
let adopted=null;
if(data!==initialData&&fetchedAt(initialData)>fetchedAt(data)){
 const next=structuredClone(initialData);next.catalog=preserveCatalog(next.catalog);
 adopted=replaceSources(next);persist();
}
studyFilter();render();if(storageWarning)notify(storageWarning,true);
if(adopted?.changes.length){
 notify('Το ωρολόγιο ενημερώθηκε αυτόματα από την επίσημη πηγή. Οι επιλογές μαθημάτων διατηρήθηκαν.'+(adopted.unresolved?' Υπάρχουν παλιές επιλογές συναντήσεων που χρειάζονται επανέλεγχο στις λεπτομέρειες των μαθημάτων.':''),adopted.unresolved>0);
 showUpdateReport(adopted.changes);
}

let calendarWidth=0;
new ResizeObserver(entries=>{const width=entries[0].contentRect.width;if(width!==calendarWidth){calendarWidth=width;fitCalendar();}}).observe($('calendarWrap'));
document.fonts.ready.then(fitCalendar);
matchMedia('print').addEventListener('change',fitCalendar);
const mediaRules=[...document.styleSheets].flatMap(sheet=>[...sheet.cssRules]).filter(rule=>rule.type===CSSRule.MEDIA_RULE);
const printRules=mediaRules.filter(rule=>rule.conditionText==='print');
// Screen-only breakpoints (drawer, phone agenda) must not shape the print measurement, even from a phone.
const screenRules=mediaRules.filter(rule=>rule.conditionText.startsWith('screen')).map(rule=>[rule,rule.media.mediaText]);
window.addEventListener('beforeprint',()=>{
 // Chromium fires beforeprint while screen styles still apply. Measure print styles before pagination.
 printLayoutActive=true;
 // Scroll-linked animations (header dock, floating button, hero recede) must survive printing.
 document.getAnimations().filter(a=>a.timeline===document.timeline).forEach(a=>a.cancel());
 for(const rule of printRules)rule.media.mediaText='all';
 for(const [rule] of screenRules)rule.media.mediaText='not all';
 fitCalendar();
});
window.addEventListener('afterprint',()=>{
 for(const rule of printRules)rule.media.mediaText='print';
 for(const [rule,text] of screenRules)rule.media.mediaText=text;
 printLayoutActive=false;
 fitCalendar();
});

// Read by the loader in index.html: a script that threw part-way still fires onload.
window.plannerBooted=true;
