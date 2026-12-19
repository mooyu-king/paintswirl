(()=>{
 const data=[{"title":"Color Matching","path":"/color-matching/","cover":"/arcade/color-matching/colormatching-cover.webp","source":"https://colormatching.games","hook":"Mix five shades from chip to canvas","drill":[["Finish","Your green matches the hue but looks chalky after a drop of White. What would you test first?","Undo the White","Add more White","0","Undo restores the previous depth so you can judge both greens."],["Batch size","Which orange base leaves more space for adjusting the hue?","Three Rose and three Yellow","One Rose and one Yellow","1","Both start with equal shares. Two drops leave ten places for corrections."]]}],host=location.hostname,home=()=>location.pathname==='/',select=s=>document.querySelector(s)
 document.addEventListener('keydown',e=>{
 if(e.key==='Escape')for(const menu of document.querySelectorAll('.arc-extra[open],.footer-games[open]')){
 menu.open=false;menu.querySelector('summary').focus()
 }})
 addEventListener('pageshow',()=>document.querySelectorAll('.footer-games').forEach(m=>m.open=false))
 const player=select('.arc-player')
 if(!player)return
 const current=data.find(g=>g.path===location.pathname||g.path===location.pathname+'/')
 const open=select('#arc-open'),back=select('#arc-back'),zoom=select('#arc-zoom'),msg=select('#arc-status'),box=select('.arc-window')
 let frame,timer,deadline
 function stop(){clearInterval(timer);clearTimeout(deadline)}
 function reset(){stop();delete player.dataset.ready;player.classList.remove('arc-full');if(document.fullscreenElement===player)document.exitFullscreen().catch(()=>{});sync();frame?.remove();frame=null;box.classList.remove('arc-running');open.hidden=false;back.hidden=true;msg.textContent='';open.focus({preventScroll:true})}
 window.addEventListener('message',e=>{
 if(!frame||e.source!==frame.contentWindow||e.origin!==current.source||e.data!=='game-ready')return
 stop();msg.textContent='';player.dataset.ready='yes'
 })
 open.onclick=()=>{
 stop();frame?.remove();delete player.dataset.ready
 frame=document.createElement('iframe');frame.title=current.title;frame.allowFullscreen=true;frame.referrerPolicy='strict-origin-when-cross-origin'
 if(matchMedia('(max-width: 640px) and (orientation: portrait)').matches&&!document.fullscreenElement){player.classList.add('arc-full');sync()}
 frame.src=current.source+'/play/';box.classList.add('arc-running');open.hidden=true;back.hidden=false;box.append(frame);msg.textContent='Opening game…';box.scrollIntoView({block:'center',behavior:'instant'})
 timer=setInterval(()=>frame?.contentWindow?.postMessage('check-game',current.source),350)
 deadline=setTimeout(()=>{reset();msg.textContent='The game did not respond. Try again or open the official site.';open.querySelector('span').textContent='Try again'},22000)
 }
 back.onclick=reset
 zoom.onclick=async()=>{if(document.fullscreenElement){await document.exitFullscreen();return}
 if(player.classList.contains('arc-full'))player.classList.remove('arc-full')
 else try{await player.requestFullscreen()}catch{player.classList.add('arc-full')}
 sync()}
 function sync(){zoom.querySelector('span').textContent=document.fullscreenElement||player.classList.contains('arc-full')?'Exit':'Full screen'}
 document.addEventListener('fullscreenchange',sync)
 document.addEventListener('keydown',e=>{if(e.key==='Escape'){player.classList.remove('arc-full');sync()}})
 const drill=select('.arc-drill'),buttons=[...drill.querySelectorAll('button[data-answer]')]
 let q=0,hits=0
 function question(){const step=current.drill[q];drill.querySelector('h3').textContent=step[1];drill.querySelector('small').textContent=step[0].toUpperCase()+' · '+(q+1)+' / 2';buttons.forEach((b,i)=>{b.disabled=false;b.querySelector('span').textContent=step[i+2]});drill.querySelector('output').textContent='';drill.querySelector('.arc-next').hidden=true}
 buttons.forEach((b,i)=>b.onclick=()=>{const step=current.drill[q],ok=i==step[4];if(ok)hits++;buttons.forEach(a=>a.disabled=true);const next=drill.querySelector('.arc-next');next.hidden=false;next.textContent=q?'↻ Practice again':'Next decision →';drill.querySelector('output').textContent=(ok?'Correct. ':'Try a different approach. ')+step[5]+'  Score '+hits+' / 2'})
 drill.querySelector('.arc-next').onclick=()=>{q=1-q;if(!q)hits=0;question();buttons[0].focus()}
 question()
})();