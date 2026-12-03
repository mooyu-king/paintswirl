import {
  pigments, maxDrops, maxAttempts, carAttempts, isCarModel, countDrops, emptyRecipe, mixPaint, today, getChallenge, replaySession,
  practiceColorCount, grade,
} from './pigments.js';

const byId = id => document.getElementById(id);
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
const allowedModes = ['color','car','practice'];
const modeNames = {color:'Daily Color',car:'Daily Car Paint',practice:'Practice'};
let mode = allowedModes.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'color';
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

const key = () => `${storagePrefix}${mode}:${challenge.key}`;
const feedback = message => byId('feedback').textContent = message;
const attemptLimit=()=>mode==='car' ? carAttempts : maxAttempts;
const restoreSession = raw => replaySession(raw,challenge.hex,mode,challenge.model);

function readSave(storageKey) {
  try {
    return JSON.parse(localStorage.getItem(storageKey));
  } catch {
    return null;
  }
}

function snapshot() {
  return {
    recipe:session.recipe,
    mixed:session.mixed,
    attempts:session.attempts.map(attempt=>attempt.recipe),
    undo:undoStack,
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
    for(let i=localStorage.length-1;i>=0;i--) {
      const name=localStorage.key(i);
      if(name?.startsWith(storagePrefix) && name.slice(-10)<today(new Date(Date.now()-32*86400000))) {
        localStorage.removeItem(name);
      }
    }
    storageAvailable=true;
  } catch {
    storageAvailable=false;
  }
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
  if(!studio) status('3D is unavailable. You can still mix and score below.');
  else if(view==='car' || view==='car-results') studio.selectCar(session.model);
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

function status(message) {
  byId('scene-status').textContent=message;
  byId('scene-status').hidden=!message;
}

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
  const isCar=mode==='car';
  const finished=session.attempts.length===attemptLimit();
  const hex=session.mixed ? mixPaint(session.recipe) : null;
  const matching=session.attempts.some(attempt=>attempt.hex===hex);
  byId('challenge-title').textContent=modeNames[mode];
  byId('challenge-date').textContent=mode==='practice' ? `${practiceIndex + 1} / ${practiceColorCount}` : `${challenge.key} UTC`;
  byId('target-label').textContent=mode==='practice' ? challenge.name : 'Target';
  byId('result-title').textContent={color:'Daily results',car:'Car paint results',practice:'Practice results'}[mode];
  carPicker.hidden=!isCar;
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
  byId('scorecard').hidden=mode==='practice';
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
  if(mode!=='practice') renderAttempts();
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
  mode=nextMode;
  challenge=getChallenge(mode,mode==='practice' ? practiceIndex : today());
  load(mode==='practice' ? practiceSession : readSave(key()));
  selected=session.attempts.length ? session.attempts.length-1 : null;
  if(mode==='car') {
    if(session.attempts.length) presentCarResult();
    else {
      studio?.setCarTarget(challenge.hex);
      show('car');
    }
  } else if(session.attempts.length===maxAttempts) showCards(false);
  else show('mix');
  document.querySelector(`#modes input[value="${mode}"]`).checked=true;
  feedback(session.attempts.length===attemptLimit() ? 'Challenge complete.' :
    mode==='car' ? 'Choose a vehicle, then add pigment to the spray cup.' : session.mixed ? mixedFeedback() : 'Add paint to begin.');
  byId('share-fallback').hidden=true;
  render();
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
  if(!countDrops(session.recipe) || carRun || session.attempts.length) return;
  if(studio && !studio.carReady()) {
    studio.selectCar(session.model);
    feedback('Wait until your selected vehicle is ready.');
    return;
  }
  const run={key:key(),recipe:[...session.recipe],model:session.model};
  carRun=run;
  render();
  byId('studio').scrollIntoView({block:'nearest',behavior:prefersStill.matches?'instant':'smooth'});
  feedback('Blending pigment in the spray cup…');

  const active=()=>carRun===run && key()===run.key;
  const commit=()=>{
    if(!active()) return;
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
      if(!active()) return;
      presentCarResult();
      render();
      feedback(`${attempt.score}/100 · ${attempt.notes}. ${storageAvailable?'Today’s coating is complete.':'Browser storage is unavailable.'}`);
    };
    if(studio && !prefersStill.matches) studio.sprayCar(attempt.hex,finish);
    else finish();
  };
  const finishBlend=async()=>{
    animation=0;
    if(navigator.locks) await navigator.locks.request(run.key,commit);
    else commit();
  };
  if(prefersStill.matches || !studio) {
    void finishBlend();
    return;
  }
  let started;
  function blend(now) {
    if(!active()) return;
    if(studio.hasPendingPour()) {
      animation=requestAnimationFrame(blend);
      return;
    }
    started??=now;
    progress=Math.min(1,(now-started)/1300);
    angle=progress*6;
    syncPaint();
    if(progress===1) void finishBlend();
    else animation=requestAnimationFrame(blend);
  }
  animation=requestAnimationFrame(blend);
}

function addPigment(i) {
  if(countDrops(session.recipe)>=maxDrops || session.attempts.length>=attemptLimit() || carRun) return;
  edit(()=>{
    session.recipe=[...session.recipe];
    session.recipe[i]++;
    undoStack.push(i);
  },true);
  if(!prefersStill.matches && session.attempts.length<attemptLimit()) {
    if(mode==='car') studio?.pourPigment(i);
    else studio?.scoop(i);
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
carPicker.addEventListener('change',event=>{
  const model=event.target.value;
  if(mode!=='car' || carRun || session.attempts.length || !isCarModel(model)) return;
  session.model=model;
  show('car');
  save();
  render();
});
window.addEventListener('hashchange',()=>{
  const requested=location.hash.slice(1);
  if(allowedModes.includes(requested) && mode!==requested) start(requested);
});
window.addEventListener('storage',event=>{
  if(mode==='practice' || event.key!==key() || !event.newValue) return;
  const incoming=restoreSession(readSave(key()));
  if(incoming.attempts.length<=session.attempts.length) return;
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
  if(mode==='car' || submitting) return;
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
    if(key()!==currentKey || !session.mixed || candidate.some((n,i)=>n!==session.recipe[i])) return;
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
  if(!document.hidden && mode!=='practice' && challenge.key!==today()) start(mode);
});
window.setInterval(()=>{
  if(mode!=='practice' && challenge.key!==today()) start(mode);
},30000);

try {
  studio=(await import('./studio.js')).createStudio(canvas,status);
} catch {
  document.querySelector('.stage').classList.add('no-3d');
  status('3D is unavailable in this browser. Color mixing and scoring are still available.');
}
start(mode);
