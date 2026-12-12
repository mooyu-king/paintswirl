import {
  pigments, maxDrops, maxAttempts, carAttempts, isCarModel, countDrops, emptyRecipe, mixPaint, today, getChallenge, replaySession,
  practiceColorCount, grade,
} from './pigments.js';

const byId = id => document.getElementById(id);
const carModes=byId('car-modes');
const freeForm=byId('free-paint');
const freePicker=byId('free-picker');
const freeHex=byId('free-hex');
const carOnly=document.documentElement.hasAttribute('data-car-only');
const svgNamespace = 'http://www.w3.org/2000/svg';
const carPicker = byId('daily-vehicle');
const carChoices = carPicker.querySelectorAll('input[name="car-model"]');
const onGameSite = Boolean(byId('player-root'));

function controlIcon(name) {
  const icon=document.createElementNS(svgNamespace,'svg');
  icon.setAttribute('class','ui-icon');
  icon.setAttribute('viewBox','0 0 24 24');
  icon.setAttribute('aria-hidden','true');
  icon.setAttribute('focusable','false');
  const drawing=document.createElementNS(svgNamespace,'use');
  drawing.setAttribute('href',`#${name}`);
  icon.append(drawing);
  return icon;
}
const storagePrefix = 'chroma-garage:v1:';
const prefersStill = matchMedia('(prefers-reduced-motion: reduce)');
const pigmentButtons = [];
let mixingTool = 'knife';
const allowedModes = carOnly ? ['car','custom'] : ['color','car','custom','practice'];
const modeNames = {color:'Daily Color',car:'Daily Challenge',custom:'Free Paint',practice:'Practice'};
let mode = allowedModes.includes(location.hash.slice(1)) ? location.hash.slice(1) : allowedModes[0];
let practiceIndex = 0;
let challenge;
let session;
let practiceSession;
let view = 'mix';
let progress = 0;
let angle = 0;
let selected = null;
let carRun = null;
let undoStack = [];
let animation = 0;
let drag = null;
let mixingPoint = null;
let copying = false;
let submitting = false;
let studio = null;
let storageAvailable = true;
const freeColorKey='paint-swirl:free-coat';
const defaultCoat='#365A72';
const isBooth=()=>mode==='car' || mode==='custom';
const isDaily=()=>mode==='car' || mode==='color';
const normalizeHex=value=>/^#?[0-9a-f]{6}$/i.test(value.trim()) ? '#' + value.trim().replace(/^#/,'').toUpperCase() : null;
let freeCoat;
let freeModel;
let freeSpray;
// 只为写入失败的日题保留页内副本，正常存档仍通过 storage 事件跨标签同步。
const pendingSaves=new Map();

const key = () => `${storagePrefix}${mode}:${challenge.key}`;
const feedback = message => byId('feedback').textContent = message;
const attemptLimit=()=>mode==='car' ? carAttempts : maxAttempts;
const restoreSession = raw => replaySession(raw,challenge.hex,isBooth() ? 'car' : mode,challenge.model);

function readSave(storageKey) {
  if(pendingSaves.has(storageKey)) return pendingSaves.get(storageKey);
  try {
    const stored=localStorage.getItem(storageKey);
    if(stored!==null || !carOnly) return JSON.parse(stored);
    // 独立车漆页旧版用两个不同的前缀。只读唯一匹配的旧日题或自选色，不删除原记录。
    const free=storageKey===freeColorKey;
    const suffix=free ? ':free-coat' : ':v1:car:'+challenge.key;
    const matches=Object.keys(localStorage).filter(name=>name.endsWith(suffix) &&
      /^[a-z]+-[a-z]+$/.test(name.slice(0,-suffix.length)));
    if(matches.length!==1) return null;
    const previous=JSON.parse(localStorage.getItem(matches[0]));
    if(free) return typeof previous==='string' ? normalizeHex(previous) : null;
    return Array.isArray(previous?.recipe) && Array.isArray(previous?.attempts) ? previous : null;
  } catch {
    return null;
  }
}

function renderPaintCode() {
  const hex=mode==='custom' ? freeCoat : mode==='car' ? session.attempts[0]?.hex : null;
  byId('paint-code').hidden=!hex;
  byId('coat-dot').style.backgroundColor=hex??'';
  byId('coat-score').hidden=mode!=='car' || !hex;
  byId('coat-score').textContent=mode==='car' && hex ? session.attempts[0].score+'/100' : '';
  updatePreview();
  byId('paint-hex').value=hex??'';
  byId('paint-rgb').value=hex ? hex.slice(1).match(/../g).map(pair=>parseInt(pair,16)).join(', ') : '';
  byId('paint-copy-status').textContent='';
}

function updatePreview() {
  if(!session || !isBooth()) return;
  const color=mode==='custom' ? freeCoat : challenge.hex;
  const result=mode==='car' && view==='car-results' && session.attempts[0];
  const flat=byId('flat-preview');
  flat.hidden=Boolean(studio?.carReady());
  flat.style.background=result ? `linear-gradient(to right,${color} 50%,${result.hex} 50%)` : color;
  byId('orbit-controls').hidden=!flat.hidden;
  byId('canvas-hint').hidden=!flat.hidden || !!result;
  byId('coat-label').textContent=flat.hidden ? 'Applied color' : 'Base color';
  canvas.tabIndex=flat.hidden ? 0 : -1;
  canvas.setAttribute('aria-hidden',String(!flat.hidden));
}

function showStorageNotice() {
  const notice=byId('storage-notice');
  notice.hidden=mode==='practice' || !pendingSaves.has(mode==='custom'?freeColorKey:key());
  notice.textContent=notice.hidden ? '' : 'Saved in this tab only. Reloading may lose your progress.';
}

async function copyPaintCode(format) {
  const field=byId('paint-'+format);
  const code=field.value;
  const activeMode=mode;
  if(!code) return;
  try {
    await navigator.clipboard.writeText(code);
    if(mode===activeMode && field.value===code) byId('paint-copy-status').textContent=format.toUpperCase()+' copied.';
  } catch {
    if(mode!==activeMode || field.value!==code) return;
    field.focus();
    field.select();
    byId('paint-copy-status').textContent='Code selected. Use your device’s Copy command.';
  }
}

function snapshot() {
  return {
    recipe:[...session.recipe],
    mixed:session.mixed,
    attempts:session.attempts.map(attempt=>attempt.recipe),
    undo:[...undoStack],
    ...(mode==='car' ? {model:session.model} : {}),
  };
}

function save() {
  const record=snapshot();
  if(mode==='practice') {
    practiceSession=record;
    return;
  }
  try {
    const saved=readSave(key());
    const current=restoreSession(saved);
    if(current.attempts.length>record.attempts.length) {
      if(mode==='car') {
        session=current;
        presentCarResult();
        return;
      }
      session.attempts=current.attempts;
      record.attempts=current.attempts.map(attempt=>attempt.recipe);
    }
    localStorage.setItem(key(),JSON.stringify(record));
    pendingSaves.delete(key());
    storageAvailable=true;
  } catch {
    storageAvailable=false;
    pendingSaves.set(key(),record);
  }
  showStorageNotice();
  if(!storageAvailable) return;
  try {
    for(let i=localStorage.length-1;i>=0;i--) {
      const name=localStorage.key(i);
      if(name?.startsWith(storagePrefix) && name.slice(-10)<today(new Date(Date.now()-32*86400000))) {
        localStorage.removeItem(name);
      }
    }
  } catch { /* 清理旧记录失败不影响已保存的本轮。 */ }
}

function load(raw) {
  session=restoreSession(raw);
  undoStack=[];
  if(Array.isArray(raw?.undo) && raw.undo.length<=maxDrops &&
    raw.undo.every(i=>Number.isInteger(i) && i>=0 && i<pigments.length)) {
    const actual=emptyRecipe();
    raw.undo.forEach(i=>actual[i]++);
    if(actual.every((n,i)=>n===session.recipe[i])) undoStack=[...raw.undo];
  }
  if(undoStack.length!==countDrops(session.recipe)) {
    undoStack=session.recipe.flatMap((n,i)=>Array(n).fill(i));
  }
  progress=session.mixed ? 1 : 0;
  angle=0;
}

function colorChip(swatch, code, hex) {
  byId(swatch).style.backgroundColor=hex??'';
  byId(swatch).classList.toggle('empty',!hex);
  byId(code).textContent=hex??'—';
}

function syncPaint() {
  studio?.mix({recipe:session.recipe,hex:mixPaint(session.recipe),progress,angle,point:mixingPoint,tool:mixingTool});
  const number=Math.floor(progress*100);
  byId('stir-progress').value=number;
  byId('progress-number').textContent=`${number}%`;
}

function show(next) {
  if(view!==next) drag=null;
  view=next;
  if(!isBooth()) {
    byId('flat-preview').hidden=true;
    canvas.tabIndex=0;
    canvas.removeAttribute('aria-hidden');
  }
  studio?.show(view);
  byId('show-deck').setAttribute('aria-pressed',String(view==='mix'));
  byId('show-cards').setAttribute('aria-pressed',String(view==='cards'));
  byId('stage-label').textContent={mix:'Pigment studio',car:'Paint booth',cards:'Color match','car-results':'Paint comparison'}[view];
  byId('studio').closest('.stage').dataset.view=view;
  byId('orbit-controls').hidden=view!=='car' && view!=='car-results';
  byId('card-labels').hidden=view!=='cards';
  byId('car-labels').hidden=view!=='car-results';
  byId('car-score-link').hidden=view!=='car-results';
  byId('canvas-hint').hidden=view!=='mix' && view!=='car';
  byId('studio').setAttribute('aria-label',{
    mix:'3D pigment studio. Tap a jar, drag the selected tool, or press Enter to mix.',
    car:'3D paint booth. Arrow keys rotate the car.',
    'car-results':'Two 3D vehicles. Target finish on the left, your finish on the right. Arrow keys rotate both cars together.',
    cards:'Two held color cards showing the target on the left and your mix on the right.',
  }[view]);
  byId('canvas-hint').textContent=view==='mix' ?
    'Tap a jar to scoop · Drag to mix' : 'Drag to rotate the car';
  if(!studio) status(isBooth() ? '3D unavailable · Color preview' : '3D is unavailable. You can still mix and score below.');
  else if(view==='car' || view==='car-results') studio.selectCar(session.model);
  updatePreview();
}

function showCards(animate=true) {
  const attempt=session.attempts[selected];
  if(!attempt) return;
  byId('card-target').textContent=challenge.hex;
  byId('card-mix').textContent=attempt.hex;
  const mainPigment=attempt.recipe.reduce((largest, count, index) => count > attempt.recipe[largest] ? index : largest, 0);
  studio?.compareColors(challenge.hex,attempt.hex,pigments[mainPigment].hex,animate && !prefersStill.matches);
  show('cards');
}

function status(message,retry=false) {
  byId('scene-status').textContent=message;
  byId('scene-status').hidden=!message;
  byId('retry-vehicle').hidden=!retry;
  updatePreview();
}

byId('retry-vehicle').addEventListener('click',()=>{
  if(isBooth() && studio) studio.selectCar(session.model);
});

function presentCarResult() {
  const attempt=session.attempts[0];
  if(!attempt) return;
  carRun=null;
  selected=0;
  progress=1;
  byId('car-target').textContent=challenge.hex;
  byId('car-mix').textContent=attempt.hex;
  byId('car-stage-score').textContent=`${attempt.score}/100`;
  studio?.setCarComparison(challenge.hex,attempt.hex);
  show('car-results');
}

function openResultCard() {
  byId('result-title').focus({preventScroll:true});
  byId('scorecard').scrollIntoView({block:'start',behavior:prefersStill.matches?'instant':'smooth'});
}

function recipeText(recipe) {
  return recipe.flatMap((amount,i)=>amount ? [`${amount} ${pigments[i].name}`] : []).join(' + ');
}

function mixedFeedback() {
  const hex=mixPaint(session.recipe);
  return session.attempts.some(attempt=>attempt.hex===hex) ? 'You already scored this color. Change the pigment ratio to try again.' : 'Mixed and ready to score.';
}

const scoreFormat=new Intl.NumberFormat('en',{maximumFractionDigits:1});

function renderAttempts() {
  const list=byId('attempts');
  const active=document.activeElement?.dataset?.attempt;
  const attempts=carRun ? [] : session.attempts;
  const limit=attemptLimit();
  list.replaceChildren();
  for(let i=0;i<limit;i++) {
    const li=document.createElement('li');
    const attempt=attempts[i];
    const button=document.createElement(attempt ? 'button' : 'span');
    button.className='attempt-tile';
    const chip=document.createElement('span');
    chip.className='attempt-color';
    chip.setAttribute('aria-hidden','true');
    if(attempt) {
      button.type='button';
      button.dataset.attempt=i;
      button.setAttribute('aria-pressed',String(selected===i));
      button.setAttribute('aria-controls','match-reading');
      const label=`Compare attempt ${i+1}, ${attempt.score} out of 100`;
      button.setAttribute('aria-label',label);
      button.title=label;
      chip.style.backgroundColor=attempt.hex;
    } else {
      button.classList.add('attempt-empty');
    }
    const name=document.createElement('span');
    name.className='attempt-name';
    name.textContent=`Try ${i+1}`;
    const score=document.createElement('strong');
    score.textContent=attempt ? scoreFormat.format(attempt.score) : '—';
    button.append(chip,name,score,controlIcon('cards'));
    li.append(button);
    list.append(li);
  }
  if(active!==undefined) list.querySelector(`[data-attempt="${active}"]`)?.focus({preventScroll:true});
  const attempt=attempts[selected];
  const used=attempts.length;
  const finished=used===limit;
  byId('result-total').textContent=used ? scoreFormat.format(attempts.reduce((sum,item)=>sum+item.score,0)) : '—';
  byId('result-status').textContent=finished && mode!=='practice' ? 'Complete · next round at 00:00 UTC' : mode==='car' ? 'One coating today' : `${used} of ${limit} attempts`;
  byId('result-extra').hidden=!attempt;
  byId('copy-result').hidden=!attempt;
  byId('show-cards').hidden=!attempt || mode==='car';
  byId('review-cards').disabled=!studio;
  byId('target-recipe').hidden=!finished;
  if(attempt) {
    byId('flat-target').style.backgroundColor=challenge.hex;
    byId('flat-mix').style.backgroundColor=attempt.hex;
    byId('flat-target-hex').textContent=challenge.hex;
    byId('flat-mix-hex').textContent=attempt.hex;
    byId('match-attempt').textContent=`Attempt ${selected+1}`;
    byId('match-score').textContent=`${attempt.score}/100`;
    byId('match-distance').textContent=`Color difference ΔE₀₀ ${attempt.distance.toFixed(2)}`;
    byId('match-notes').textContent=attempt.notes;
    byId('recipe').textContent=`Your recipe · ${recipeText(attempt.recipe)}`;
  }
  byId('target-recipe').textContent=finished ? `Target recipe · ${recipeText(challenge.recipe)}` : '';
}

function render() {
  const count=countDrops(session.recipe);
  const isCar=isBooth();
  const custom=mode==='custom';
  const finished=session.attempts.length===attemptLimit();
  const hex=session.mixed ? mixPaint(session.recipe) : null;
  const matching=session.attempts.some(attempt=>attempt.hex===hex);
  byId('challenge-title').textContent=modeNames[mode];
  byId('challenge-date').textContent=custom ? '' : mode==='practice' ? `${practiceIndex + 1} / ${practiceColorCount}` : `${challenge.key} UTC`;
  byId('target-label').textContent=mode==='practice' ? challenge.name : 'Target';
  byId('result-title').textContent=isCar ? 'Car paint results' : mode==='practice' ? 'Practice results' : 'Daily results';
  carModes.hidden=!isCar;
  freeForm.hidden=!custom;
  document.querySelector('.console').toggleAttribute('data-free-paint',custom);
  byId('main').toggleAttribute('data-booth',isCar);
  byId('main').toggleAttribute('data-finished',mode==='car' && finished && !carRun);
  showStorageNotice();
  byId('daily-vehicle-limit').hidden=custom;
  carPicker.hidden=!isCar || finished;
  if(isCar) {
    carPicker.disabled=finished || Boolean(carRun);
    for(const choice of carChoices) choice.checked=choice.value===session.model;
  }
  byId('scorecard').toggleAttribute('data-car',isCar);
  byId('result-total-label').textContent=isCar?'Final score':'Total score';
  byId('result-maximum').textContent=` / ${attemptLimit()*100}`;
  byId('pigment-title').textContent=isCar?'Add to spray cup':'Pigments';
  byId('mixing-tools').hidden=isCar;
  byId('car-stir-text').hidden=!isCar;
  byId('submit').hidden=isCar;
  byId('view-controls').hidden=isCar || session.attempts.length===0;
  byId('new-practice').hidden=mode!=='practice';
  byId('scorecard').hidden=mode==='practice' || custom || (mode==='car' && (!finished || !!carRun));
  colorChip('target-swatch','target-hex',challenge.hex);
  colorChip('mix-swatch','mix-hex',hex);
  byId('drop-count').textContent=`${count}/${maxDrops} drops`;
  byId('undo').disabled=byId('clear').disabled=!count || finished || Boolean(carRun);
  byId('daily-home').hidden=mode!=='color' || session.attempts.length===0;
  byId('open-leaderboard').hidden=!onGameSite || mode!=='color' || session.attempts.length===0;
  const clearLabel=isCar?'Empty spray cup':'Empty mixing deck';
  byId('clear').title=clearLabel;
  byId('clear').setAttribute('aria-label',clearLabel);
  byId('stir').disabled=!count || session.mixed || Boolean(animation) || finished || Boolean(carRun);
  const stirLabel=isCar?'Mix and spray':'Mix paint';
  byId('stir').title=stirLabel;
  byId('stir').setAttribute('aria-label',stirLabel);
  byId('orbit-left').disabled=byId('orbit-right').disabled=Boolean(carRun);
  const reviewLabel=isCar?'View 3D vehicle comparison':'View 3D color cards';
  byId('review-cards').title=reviewLabel;
  byId('review-cards').setAttribute('aria-label',reviewLabel);
  byId('submit').disabled=!session.mixed || finished || matching || submitting;
  byId('submit').title=matching && !finished ? 'This color was already scored' : 'Score mix';
  pigmentButtons.forEach((button,i)=>{
    button.disabled=count>=maxDrops || finished || Boolean(carRun);
    button.lastElementChild.textContent=session.recipe[i];
    button.setAttribute('aria-label',`Add ${pigments[i].full}, ${session.recipe[i]} drops added`);
  });
  syncPaint();
  if(isDaily()) renderAttempts();
  renderPaintCode();
}

function resetMotion() {
  cancelAnimationFrame(animation);
  animation=0;
  drag=null;
  mixingPoint=null;
}

function start(nextMode) {
  resetMotion();
  studio?.stopScooping();
  studio?.cancelCarEffects();
  carRun=null;
  freeSpray=null;
  mode=nextMode;
  challenge=getChallenge(isBooth() ? 'car' : mode,mode==='practice' ? practiceIndex : today());
  load(mode==='custom' ? null : mode==='practice' ? practiceSession : readSave(key()));
  selected=session.attempts.length ? session.attempts.length-1 : null;
  if(mode==='custom') {
    freeCoat??=normalizeHex(String(readSave(freeColorKey)??''))??defaultCoat;
    session.model=freeModel??session.model;
    freeHex.value=freeCoat;
    freePicker.value=freeCoat;
    byId('free-error').textContent='';
    freeHex.removeAttribute('aria-invalid');
    studio?.setCarTarget(freeCoat);
    show('car');
  } else if(mode==='car') {
    if(session.attempts.length) presentCarResult();
    else {
      studio?.setCarTarget(challenge.hex);
      show('car');
    }
  } else if(session.attempts.length===maxAttempts) showCards(false);
  else show('mix');
  document.querySelector(`#modes input[value="${isBooth() ? 'car' : mode}"]`).checked=true;
  if(isBooth()) carModes.querySelector(`input[value="${mode}"]`).checked=true;
  feedback(mode==='custom' ? 'Choose a color and spray it on your vehicle.' : session.attempts.length===attemptLimit() ? 'Challenge complete.' :
    mode==='car' ? 'Choose a vehicle, then add pigment to the spray cup.' : session.mixed ? mixedFeedback() : 'Add paint to begin.');
  byId('share-fallback').hidden=true;
  render();
}

function refreshDay() {
  if(!challenge || !isDaily() || challenge.key===today()) return false;
  start(mode);
  feedback('A new UTC day has started. Check the new target before submitting.');
  return true;
}

// 嵌入文档会随内容增高。横屏依据外层可见区域移动预览，不产生第二条滚动条。
function followBooth() {
  const host=window.frameElement;
  const viewport=host ? window.parent : window;
  const root=document.documentElement;
  const desk=document.querySelector('.workstation');
  const stage=canvas.closest('.stage');
  let tick=0;
  function place() {
    tick=0;
    const wide=innerWidth>=520 && viewport.innerHeight<=520 && viewport.innerWidth>viewport.innerHeight;
    root.toggleAttribute('data-wide-booth',wide);
    if(!wide || !isBooth()) return;
    const available=Math.max(150,viewport.innerHeight-(host && carOnly ? 160 : 24));
    stage.style.setProperty('--booth-max',available*16/9+'px');
    const top=(host?.getBoundingClientRect().top??0)+desk.getBoundingClientRect().top;
    const shift=Math.min(desk.clientHeight-stage.offsetHeight,Math.max(0,10-top));
    stage.style.setProperty('--booth-shift',Math.max(0,shift)+'px');
  }
  function schedule() {
    if(!tick) tick=requestAnimationFrame(place);
  }
  const observer=new ResizeObserver(schedule);
  observer.observe(desk);
  viewport.addEventListener('resize',schedule);
  viewport.addEventListener('scroll',schedule,{passive:true});
  window.addEventListener('pagehide',event=>{
    if(event.persisted) return;
    observer.disconnect();
    viewport.removeEventListener('resize',schedule);
    viewport.removeEventListener('scroll',schedule);
  });
  place();
}

function revealBooth() {
  canvas.scrollIntoView({block:'nearest',behavior:prefersStill.matches?'instant':'smooth'});
}

function edit(action, preserveScoop=false) {
  if(session.attempts.length>=attemptLimit() || carRun) return;
  resetMotion();
  if(!preserveScoop) {
    studio?.stopScooping();
    if(mode==='car') studio?.cancelCarEffects();
  }
  action();
  session.mixed=false;
  progress=0;
  show(mode==='car'?'car':'mix');
  save();
  feedback(mode==='car' ? session.attempts.length ? 'Today’s coating is complete.' : 'Mix & spray when your recipe is ready.' : 'Mix to reveal the blended color.');
  render();
}

function finishMix() {
  if (!countDrops(session.recipe)) return;
  animation=0;
  progress=1;
  session.mixed=true;
  save();
  feedback(mixedFeedback());
  render();
}

function autoStir() {
  if(mode==='car') {
    startCarCoating();
    return;
  }
  if(!countDrops(session.recipe) || session.mixed || animation || session.attempts.length>=maxAttempts) return;
  show('mix');
  if(prefersStill.matches) {
    finishMix();
    return;
  }
  mixingPoint=null;
  let startTime;
  const initial=progress;
  const initialAngle=angle;
  function animate(now) {
    if(studio?.hasPendingScoop()) {
      animation=requestAnimationFrame(animate);
      return;
    }
    startTime??=now;
    const time=Math.min(1,(now-startTime)/1850);
    progress=initial+(1-initial)*time;
    angle=initialAngle+time*4.8;
    if(time===1) finishMix();
    else {
      syncPaint();
      animation=requestAnimationFrame(animate);
    }
  }
  animation=requestAnimationFrame(animate);
  byId('stir').disabled=true;
  feedback('Blending paint…');
}

function startCarCoating() {
  if(refreshDay()) return;
  if(!countDrops(session.recipe) || carRun || session.attempts.length) return;
  studio?.finishPour();
  const run={key:key(),recipe:[...session.recipe],model:session.model};
  carRun=run;
  render();
  revealBooth();
  feedback('Blending pigment in the spray cup…');

  const active=()=>carRun===run && key()===run.key;
  const commit=()=>{
    if(!active() || refreshDay()) return;
    const saved=restoreSession(readSave(run.key));
    if(saved.attempts.length) {
      session=saved;
      presentCarResult();
      feedback('Today’s coating was completed in another tab.');
      render();
      return;
    }
    const submitted=restoreSession({recipe:run.recipe,attempts:[run.recipe],model:run.model});
    session=submitted;
    progress=1;
    syncPaint();
    save();
    if(!active()) return;
    const attempt=submitted.attempts[0];
    feedback('Spraying your mixed paint…');
    const finish=()=>{
      if(!active() || refreshDay()) return;
      presentCarResult();
      render();
      feedback(`${attempt.score}/100 · ${attempt.notes}. ${storageAvailable?'Today’s coating is complete.':'Browser storage is unavailable.'}`);
    };
    if(studio?.carReady() && !prefersStill.matches) studio.sprayCar(attempt.hex,finish);
    else finish();
  };
  const finishBlend=async()=>{
    animation=0;
    try {
      if(navigator.locks) await navigator.locks.request(run.key,commit);
      else commit();
    } catch(error) {
      if(error.name==='SecurityError') commit();
      else throw error;
    }
  };
  if(prefersStill.matches || !studio?.carReady()) {
    void finishBlend();
    return;
  }
  let started;
  function blend(now) {
    if(!active()) return;
    started??=now;
    progress=Math.min(1,(now-started)/1000);
    angle=progress*6;
    syncPaint();
    if(progress===1) void finishBlend();
    else animation=requestAnimationFrame(blend);
  }
  animation=requestAnimationFrame(blend);
}

function addPigment(i) {
  if(!session || refreshDay()) return;
  if(countDrops(session.recipe)>=maxDrops || session.attempts.length>=attemptLimit() || carRun) return;
  edit(()=>{
    session.recipe=[...session.recipe];
    session.recipe[i]++;
    undoStack.push(i);
  },true);
  if(!prefersStill.matches && session.attempts.length<attemptLimit()) {
    if(mode==='car') {
      if(studio?.carReady()) studio.pourPigment(i);
    } else studio?.scoop(i);
  }
}

for(const [i,pigment] of pigments.entries()) {
  const button=document.createElement('button');
  const drop=document.createElement('i');
  drop.setAttribute('aria-hidden','true');
  drop.append(controlIcon('droplet'));
  const label=document.createElement('span');
  label.textContent=pigment.name;
  const count=document.createElement('span');
  button.type='button';
  button.className='pigment';
  button.title=pigment.full;
  button.style.setProperty('--pigment',pigment.hex);
  button.append(drop,label,count);
  button.addEventListener('click',()=>addPigment(i));
  pigmentButtons.push(button);
  byId('pigments').append(button);
}

byId('modes').addEventListener('change',event=>{
  if(!allowedModes.includes(event.target.value)) return;
  history.replaceState(null,'',`#${event.target.value}`);
  start(event.target.value);
});
carModes.addEventListener('change',event=>{
  history.replaceState(null,'',`#${event.target.value}`);
  start(event.target.value);
});
freePicker.addEventListener('input',()=>{
  freeHex.value=freePicker.value.toUpperCase();
  byId('free-error').textContent='';
  freeHex.removeAttribute('aria-invalid');
});
freeHex.addEventListener('input',()=>{
  const hex=normalizeHex(freeHex.value);
  if(hex) freePicker.value=hex;
  byId('free-error').textContent='';
  freeHex.removeAttribute('aria-invalid');
});
freeForm.addEventListener('submit',event=>{
  event.preventDefault();
  if(mode!=='custom') return;
  const hex=normalizeHex(freeHex.value);
  if(!hex) {
    byId('free-error').textContent='Enter six HEX digits, for example #365A72.';
    freeHex.setAttribute('aria-invalid','true');
    freeHex.focus();
    return;
  }
  freePicker.value=hex;
  freeHex.value=hex;
  freeCoat=hex;
  try {
    localStorage.setItem(freeColorKey,JSON.stringify(hex));
    pendingSaves.delete(freeColorKey);
  } catch { pendingSaves.set(freeColorKey,hex); }
  showStorageNotice();
  revealBooth();
  const run={};
  freeSpray=run;
  const finish=()=>{
    if(freeSpray!==run) return;
    freeSpray=null;
    feedback(studio?.carReady() ? `Coat applied · ${hex}` : `Paint code ready · ${hex}`);
  };
  renderPaintCode();
  if(studio?.carReady() && !prefersStill.matches) {
    feedback('Spraying paint…');
    studio.sprayCar(hex,finish);
  } else {
    studio?.setCarTarget(hex);
    finish();
  }
});
byId('copy-paint-hex').addEventListener('click',()=>void copyPaintCode('hex'));
byId('copy-paint-rgb').addEventListener('click',()=>void copyPaintCode('rgb'));
carPicker.addEventListener('change',event=>{
  const model=event.target.value;
  if(!isBooth() || carRun || session.attempts.length || !isCarModel(model)) return;
  session.model=model;
  if(mode==='custom') freeModel=model;
  show('car');
  if(mode==='car') save();
  render();
});
window.addEventListener('hashchange',()=>{
  if(!session) return;
  const requested=location.hash.slice(1);
  if(allowedModes.includes(requested) && mode!==requested) start(requested);
});
window.addEventListener('storage',event=>{
  if(!session || !isDaily() || event.key!==key() || !event.newValue) return;
  let incoming;
  try { incoming=restoreSession(JSON.parse(event.newValue)); } catch { return; }
  if(incoming.attempts.length<=session.attempts.length) return;
  pendingSaves.delete(key());
  if(mode==='car') {
    resetMotion();
    session=incoming;
    presentCarResult();
    feedback('Today’s coating was completed in another tab.');
    render();
    return;
  }
  session.attempts=incoming.attempts;
  if(selected===null) selected=session.attempts.length-1;
  if(view==='cards') showCards(false);
  feedback('Attempts updated from another tab.');
  render();
});
byId('show-deck').addEventListener('click',()=>{if(mode!=='car') show('mix');});
byId('show-cards').addEventListener('click',()=>showCards());
byId('car-score-link').addEventListener('click',openResultCard);
byId('review-cards').addEventListener('click',()=>{
  if(mode==='car') presentCarResult();
  else showCards();
  byId('studio').focus({preventScroll:true});
  byId('studio').scrollIntoView({block:'nearest',behavior:prefersStill.matches?'instant':'smooth'});
});
byId('orbit-left').addEventListener('click',()=>studio?.rotate(-.38,!prefersStill.matches));
byId('orbit-right').addEventListener('click',()=>studio?.rotate(.38,!prefersStill.matches));
function nextPracticeColor() {
  practiceIndex=(practiceIndex + 1) % practiceColorCount;
  practiceSession=null;
  start('practice');
  feedback(`Practice target: ${challenge.name}.`);
}
byId('new-practice').addEventListener('click',nextPracticeColor);
byId('undo').addEventListener('click',()=>edit(()=>{
  session.recipe=[...session.recipe];
  const last=undoStack.pop();
  if(last!==undefined) session.recipe[last]--;
}));
byId('clear').addEventListener('click',()=>edit(()=>{
  session.recipe=emptyRecipe();
  undoStack=[];
}));
byId('stir').addEventListener('click',autoStir);
byId('mixing-tools').addEventListener('change', event => {
  if(mode==='car' || event.target.name!=='mixing-tool') return;
  mixingTool = event.target.value;
  show('mix');
  syncPaint();
});
byId('submit').addEventListener('click',async()=>{
  if(isBooth() || submitting || refreshDay()) return;
  if(mode==='practice') {
    if(session.mixed) feedback(`Score: ${grade(challenge.hex,mixPaint(session.recipe)).score}/100`);
    return;
  }
  const currentKey=key();
  const candidate=[...session.recipe];
  let scored=false;
  submitting=true;
  byId('submit').disabled=true;
  function submit() {
    if(refreshDay() || key()!==currentKey || !session.mixed || candidate.some((n,i)=>n!==session.recipe[i])) return;
    if(mode!=='practice' && storageAvailable) {
      const saved=replaySession(readSave(currentKey),challenge.hex);
      if(saved.attempts.length>session.attempts.length) {
        session.attempts=saved.attempts;
      }
    }
    if(session.attempts.length>=maxAttempts) {
      feedback('All three attempts have been used.');
      selected=session.attempts.length-1;
      return;
    }
    const hex=mixPaint(candidate);
    if(session.attempts.some(attempt=>attempt.hex===hex)) {
      feedback(mixedFeedback());
      return;
    }
    const next=replaySession({attempts:[...session.attempts.map(a=>a.recipe),candidate]},challenge.hex);
    session.attempts=next.attempts;
    selected=session.attempts.length-1;
    save();
    const last=session.attempts[selected];
    const done=session.attempts.length===maxAttempts;
    showCards();
    scored=true;
    feedback(`${last.score}/100 · ${last.notes}. ${done ? 'Challenge complete.' : 'Adjust your mix for another try.'}${!storageAvailable && mode!=='practice' ? ' Browser storage is unavailable.' : ''}`);
  }
  try {
    if(navigator.locks && mode!=='practice') await navigator.locks.request(currentKey,submit);
    else submit();
  } finally {
    submitting=false;
    render();
    if(scored && key()===currentKey) openResultCard();
  }
});
byId('attempts').addEventListener('click',event=>{
  const button=event.target.closest('button[data-attempt]');
  if(!button) return;
  selected=Number(button.dataset.attempt);
  byId('share-fallback').hidden=true;
  renderAttempts();
  if(view==='cards') showCards(false);
});
byId('copy-result').addEventListener('click',async()=>{
  const attempt=session.attempts[selected];
  if(!attempt || copying) return;
  const current=key();
  const text=`Paint Swirl Game · ${modeNames[mode]}\n${attempt.score}/100 · ${attempt.hex}\n${recipeText(attempt.recipe)}`;
  copying=true;
  try {
    await navigator.clipboard.writeText(text);
    if(key()===current) feedback('Result copied.');
  } catch {
    if(key()===current) {
      const fallback=byId('share-fallback');
      fallback.hidden=false;
      fallback.value=text;
      fallback.select();
    }
  } finally {
    copying=false;
  }
});

const canvas=byId('studio');
canvas.addEventListener('pointerdown',event=>{
  if(!event.isPrimary || event.button!==0 || view==='cards' || carRun) return;
  const pigment=studio?.pigmentAt(event.clientX,event.clientY);
  if(view==='mix' && pigment!==undefined && pigment!==null) {
    addPigment(pigment);
    return;
  }
  const locked=!countDrops(session.recipe) || session.mixed || animation || session.attempts.length>=maxAttempts;
  if(view==='mix' && locked) return;
  const inside=view==='mix' && studio?.mixingPoint(event.clientX,event.clientY);
  if(view==='mix' && !inside) return;
  drag={x:event.clientX,y:event.clientY,id:event.pointerId,inside:Boolean(inside)};
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove',event=>{
  if(drag?.id!==event.pointerId) return;
  const dx=event.clientX-drag.x, dy=event.clientY-drag.y;
  drag.x=event.clientX;
  drag.y=event.clientY;
  if(view==='car' || view==='car-results') studio?.rotate(dx*.013);
  else if(!session.mixed) {
    const point=studio?.mixingPoint(event.clientX,event.clientY);
    if(!point || !drag.inside || studio?.hasPendingScoop()) {
      drag.inside=Boolean(point);
      return;
    }
    mixingPoint=point;
    const distance=Math.min(24,Math.hypot(dx,dy));
    angle+=distance*.012;
    progress=Math.min(1,progress+distance/Math.max(500,canvas.clientWidth*1.23));
    if(progress>=1) finishMix();
    else syncPaint();
  }
});
for(const type of ['pointerup','pointercancel','lostpointercapture']) {
  canvas.addEventListener(type,event=>{if(drag?.id===event.pointerId) drag=null;});
}
canvas.addEventListener('keydown',event=>{
  if(view==='mix' && (event.key==='Enter' || event.key===' ')) {
    event.preventDefault();
    autoStir();
  }
  if((view==='car' || view==='car-results') && !carRun && (event.key==='ArrowLeft' || event.key==='ArrowRight')) {
    event.preventDefault();
    studio?.rotate(event.key==='ArrowLeft' ? -.33 : .33,!prefersStill.matches);
  }
});
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden) refreshDay();
});
window.setInterval(refreshDay,30000);

let moduleTimeout;
try {
  const scene=await Promise.race([
    import('./studio.js'),
    new Promise((_,reject)=>{moduleTimeout=setTimeout(()=>reject(new Error('3D load timed out')),8000);}),
  ]);
  studio=scene.createStudio(canvas,status);
} catch {
  document.querySelector('.stage').classList.add('no-3d');
} finally {
  clearTimeout(moduleTimeout);
}
start(allowedModes.includes(location.hash.slice(1)) ? location.hash.slice(1) : mode);
byId('game-boot').hidden=true;
byId('modes').disabled=false;
byId('main').hidden=false;
if('ResizeObserver' in window) followBooth();
document.documentElement.dataset.studioReady='true';
if(window.parent!==window) window.parent.postMessage('paint-studio-ready',location.origin);
