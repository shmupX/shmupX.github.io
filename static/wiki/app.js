(function(){
  var btn=document.getElementById('menuBtn'), side=document.getElementById('sidebar'), back=document.getElementById('backdrop');
  function setNav(open){
    document.body.classList.toggle('nav-open', open);
    if(btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if(back) back.hidden = !open;
  }
  if(btn) btn.addEventListener('click', function(){ setNav(!document.body.classList.contains('nav-open')); });
  if(back) back.addEventListener('click', function(){ setNav(false); });
  if(side) side.addEventListener('click', function(e){ if(e.target.closest('a')) setNav(false); });
  var act=side && side.querySelector('a.active');
  if(act && act.scrollIntoView) { try{ act.scrollIntoView({block:'nearest'});}catch(e){} }

  var input=document.getElementById('searchInput'), box=document.getElementById('searchResults');
  var INDEX=window.WIKI_INDEX||null, loading=null;
  function loadIndex(){
    if(INDEX) return Promise.resolve(INDEX);
    if(window.WIKI_INDEX){ INDEX=window.WIKI_INDEX; return Promise.resolve(INDEX); }
    if(!loading) loading=new Promise(function(res){
      var s=document.createElement('script'); s.src='./search-index.js';
      s.onload=function(){ INDEX=window.WIKI_INDEX||[]; res(INDEX); };
      s.onerror=function(){ INDEX=[]; res(INDEX); };
      document.head.appendChild(s);
    });
    return loading;
  }
  function hideResults(){ if(box){ box.hidden=true; } }
  function escHtml(s){ return String(s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
  function highlight(text, terms){
    var h=escHtml(text);
    terms.forEach(function(t){ if(!t) return; var re=new RegExp('('+t.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&')+')','ig'); h=h.replace(re,'<mark>$1</mark>'); });
    return h;
  }
  function snippet(text, terms){
    var low=text.toLowerCase(), pos=-1;
    for(var i=0;i<terms.length;i++){ var p=low.indexOf(terms[i]); if(p>=0 && (pos<0 || p<pos)) pos=p; }
    if(pos<0) return text.slice(0,160);
    var start=Math.max(0,pos-60);
    return (start>0?'…':'') + text.slice(start, start+200) + (text.length>start+200?'…':'');
  }
  function search(q){
    var terms=q.toLowerCase().split(/\s+/).filter(Boolean);
    if(!terms.length || !INDEX) return [];
    var out=[];
    INDEX.forEach(function(doc){
      var titleLow=doc.title.toLowerCase();
      var titleHit=terms.every(function(t){ return titleLow.indexOf(t)>=0; });
      if(titleHit) out.push({score:100 + (titleLow.indexOf(terms[0])===0?20:0), href:'./'+doc.slug+'.html', title:doc.title, group:doc.group, snip:(doc.sections[0]||{}).t||''});
      doc.sections.forEach(function(sec){
        var hay=(sec.h+' '+sec.t).toLowerCase();
        if(!terms.every(function(t){ return hay.indexOf(t)>=0; })) return;
        var score=10;
        terms.forEach(function(t){ if(sec.h.toLowerCase().indexOf(t)>=0) score+=15; var c=hay.split(t).length-1; score+=Math.min(c,5); });
        if(titleHit && !sec.h) return;
        out.push({score:score, href:'./'+doc.slug+'.html'+(sec.a?'#'+sec.a:''), title:doc.title+(sec.h?' › '+sec.h:''), group:doc.group, snip:snippet(sec.t, terms)});
      });
    });
    out.sort(function(a,b){ return b.score-a.score; });
    return out.slice(0,25);
  }
  var selIdx=-1;
  function render(q){
    var res=search(q), terms=q.toLowerCase().split(/\s+/).filter(Boolean);
    selIdx=-1;
    if(!q.trim()){ hideResults(); return; }
    if(!res.length){ box.innerHTML='<div class="none">No results for “'+escHtml(q)+'”</div>'; box.hidden=false; return; }
    box.innerHTML=res.map(function(r){ return '<a href="'+r.href+'"><span class="rt">'+highlight(r.title,terms)+'</span><span class="rg">'+escHtml(r.group)+'</span><span class="rs">'+highlight(r.snip,terms)+'</span></a>'; }).join('');
    box.hidden=false;
  }
  if(input){
    input.addEventListener('focus', loadIndex);
    input.addEventListener('input', function(){ var q=input.value; loadIndex().then(function(){ render(q); }); });
    input.addEventListener('keydown', function(e){
      var items=box ? box.querySelectorAll('a') : [];
      if(e.key==='ArrowDown' || e.key==='ArrowUp'){
        if(!items.length) return;
        e.preventDefault();
        selIdx = e.key==='ArrowDown' ? Math.min(selIdx+1, items.length-1) : Math.max(selIdx-1, 0);
        items.forEach(function(a,i){ a.classList.toggle('sel', i===selIdx); });
        items[selIdx].scrollIntoView({block:'nearest'});
      } else if(e.key==='Enter'){
        if(items.length){ (items[selIdx]||items[0]).click(); }
      }
    });
    document.addEventListener('click', function(e){ if(!e.target.closest('.searchbox')) hideResults(); });
  }
  document.addEventListener('keydown', function(e){
    if(e.key==='Escape'){ setNav(false); hideResults(); }
    if(e.key==='/' && document.activeElement!==input && input){ e.preventDefault(); input.focus(); }
  });
})();
