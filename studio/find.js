// Search includes the other language and the exact names used by the SDK.
function commandSearch() {
  const commands=[];
  const normalize=s=>s.toLowerCase().replace(/ё/g,'е').replace(/[_./·—|…]+/g,' ').replace(/\s+/g,' ').trim();
  const add=(name,group,sym,fn,aliases='',hotkey='')=>{
    commands.push({name,group,sym,fn,hotkey,titles:aliases.split('|').map(normalize),terms:normalize([name,group,aliases].join(' '))});
  };
  const make=L('Create','Создать'),actions=L('Project','Проект'),accent=L('Add effect','Добавить эффект');
  const basic=['newType','newLetters','newShape','new3d','newDrawing','newInk','newParticles','newLab','newContact','newCamera','newLines','newShader','newFilter','newSvg','newMesh','newImage','newPins'];
  const layer=selected();
  const ops=['ideas','scenes','story','filmDemo','take','perform','handles','organize','timeBrush','pen','sculpt',...basic,'importAudio','captions','cue','settings','open','save','export','perf','fresh',
    'linkMode','time','focus','zoomReset','language','help'];
  if(layer) {
    ops.push('copy',layer.locked?'unlock':'lock','visibility');
    if(!layer.locked)ops.push('rename','bind','accent','forward','back');
    if(!layer.locked&&layer.shape!=='camera')ops.push('mattes');
    if(allowTransform(layer))ops.push(...alignKeys);
    if(layer.shape==='shader' && !layer.locked)ops.push('editShader');
    if(layer.shape==='image'&&!layer.locked)ops.push('warpEditor');
    if(layer.shape==='sketch'&&!layer.locked)ops.push('editInk');
    if(['tube','lathe','solid'].includes(layer.shape)&&!layer.locked)ops.push('editDrawing');
    if(exportableMesh(layer))ops.push('exportMesh');
    if(T.canMap(layer)&&!layer.locked)ops.push('decalImage');
    if(['text','letters'].includes(layer.shape)&&!layer.locked)ops.push('typeIdeas');
  }
  const glyphs={newInk:'nib',editInk:'edit',newDrawing:'cube3d',editDrawing:'pen',exportMesh:'download',organize:'layers',newPins:'pins',newContact:'spark',newLab:'orbit',mattes:'layers',newType:'text',newLetters:'letters',newShape:'circle',new3d:'box',newParticles:'spark',newCamera:'camera',newLines:'line',newMesh:'box',
    newSvg:'path',newImage:'image',newShader:'shader',ideas:'spark',scenes:'scenes',importAudio:'music',captions:'text',sculpt:'flower'};
  const aliases={newInk:'sketch|ink|pen|brush|animator|cel|flipbook|onion skin|stroke|рисование|рисунок|перо|штрихи|набросок|калька|покадровая|морфинг',
    newDrawing:'3d|draw in 3d|draw 3d|pen|sculpt|tube|lathe|extrude|solid|vase|pottery|wire|tubes|объем|3д|нарисовать|тело вращения|ваза|трубка|глина|экструзия|провод|контуры|профиль|керамика|рельеф|рисунок',
    timeBrush:'paint timing|brush time|time brush|sweep|stroke|кисть|время|ритм|кисть времени|провести|рисовать ритм',organize:'layers|find layers|solo|folders|слои|найти слои|соло|папки|список слоев',
    newPins:'photo|animate new image|motion pins|living photo|оживить фото|фото|анимация картинки|живое изображение',
    warpEditor:'pins|anchors|puppet|animate picture|warp|morph|motion pins|точки движения|оживить картинку|кукла|деформация|анимация изображения',
    handles:'scale|rotate|3D|snap|align|привязка|масштаб|вращение|повернуть|выровнять',
    alignBoth:'center|centre|центр|по центру|выровнять',
    newContact:'interaction|trail|contact|brush|след влияния|реакция|контакт|кисть|взаимодействие',
    help:'guide|quick start|shortcuts|помощь|справка|быстрый старт|горячие клавиши|подсказки',
    typeIdeas:'animate text|kinetic type|анимация текста|титры',newType:'text|title|текст|надпись|анимация текста',filmDemo:'sample signal garden showreel film demo монтаж демо фильм пример ролик клип',story:'sequence cut edit movie clip join transition film монтаж переходы клип фильм склейка',perform:'mouse interaction capture cursor pressure pointer input жесты движения курсор мышь нажатия запись управление сцена',mattes:'alpha track matte mask cutout luma яркость альфа маска вырезать',newLab:'physics физика симуляция частицы ткань gravity school marbles billiards string cloth',newLetters:'3d шрифт надпись заголовок type signal mono текст',sculpt:'ink particle morph text word текст слово переход морфинг частицы',new3d:'3d cube куб сфера',newShape:'диск квадрат фигура',
    importAudio:'audio звук музыка ритм bpm',newMesh:'obj модель',newSvg:'path кривая',
    newCamera:'облет наезд zoom pan',language:'английский русский english russian язык',ideas:'animate presets анимировать пресеты шаблон',export:'video png gif mp4 webm zip html видео',settings:'canvas size|duration|fps|resolution|размер холста|холст|длительность|фон|background'};
  if(layer && ['text','letters'].includes(layer.shape)&&!layer.locked)aliases.newType='text|title|текст|надпись';
  const live=playing;
  add(tr('pause'),actions,'pause',()=>pause(),'pause|stop|пауза|стоп|остановить',live?'Space':'');
  add(tr('play'),actions,'play',()=>start(),'play|playback|start playback|запустить|воспроизведение|проиграть',live?'':'Space');
  for(const key of ops){
    add(tr(key),basic.includes(key)?make:actions,glyphs[key]||(iconPath[key]?key:'right'),()=>go(key,byAction(key)||byAction('size')),
      key+'|'+dictionary[key]+'|'+(aliases[key]||''),keys[key]);
  }
  if(layer) {
    const seen=new Set();
    for(const row of $all('[data-row]',panel)){
      const k=row.dataset.row,id=row.closest('details')?.dataset.group;
      if(seen.has(k)||!id)continue;
      const item=row.querySelector('input,select');
      if(!item)continue;
      seen.add(k);
      const name=row.querySelector('.legend')?.textContent || tr(k);
      add(name,tr(id),'edit',()=>{
        expanded.add(id);
        document.body.classList.remove('focus');
        select(layer.id,true);
        const row=$all('[data-row]',panel).find(r=>r.dataset.row===k&&r.closest('details').dataset.group===id);
        row?.scrollIntoView({block:'center'});
        const input=row?.querySelector('input.value')||row?.querySelector('select,input');
        input?.focus({preventScroll:true});
        if(input?.type==='number')input.select();
      },k+'|'+(dictionary[k]||'')+'|'+(C.controls[k]?.slice(4).join('|')||''));
    }
    if(!layer.locked && layer.mods.length<16)C.modifiers.forEach((k,i)=>{
      const ru=optionRU.modifiers.split('|')[i];
      add(optionLabel('modifiers',k),accent,'wave',()=>{
        if(compact())document.body.classList.add('props');
        insertModifier(k);
      },k+' '+ru+' modifier effect эффект');
    });
    if(!layer.locked&&layer.shape!=='camera') {
      for(const field of ['shape','layout','motion','material','links','simulation']){
        const list=C.selectors[field];
        C[list].forEach((value,i)=>{
          if(field==='shape'&&['camera','image','mesh'].includes(value))return;
          if(value==='path'&&!layer.path.length)return;
          const name=optionLabel(list,value);
          add(name,tr(field),'right',()=>{
            applyChoice(field,value);
            if(compact())document.body.classList.add('props');
          },value+' '+optionRU[list].split('|')[i]+' '+(dictionary[field]||''));
        });
      }
    }
  }
  for(const l of [...scene.layers].reverse()){
    add(l.name,tr('layer'),glyph(l),()=>{
      select(l.id,true);
      revealLayer();
      if(seconds()<l.start||seconds()>=(l.end||scene.duration))jump(frameFor(l.start));
    },l.id+' '+layerKeywords(l));
  }
  const placeholder=L('Try “camera”, “size” or “SVG”','Например, «камера», «размер» или SVG');
  modal(tr('find'),'<input type="search" autocomplete="off" id="searchBox" aria-label="'+esc(tr('find'))+
    '" placeholder="'+esc(placeholder)+'" role="combobox" aria-controls="found" aria-expanded="true">'+
    '<div id="found" role="listbox"></div>');
  dialog.classList.add('finder');
  const input=el('searchBox'),list=el('found');
  let chosen=0,results=[];
  const show=()=>{
    const query=normalize(input.value), words=query.split(' ');
    const score=item=>{
      if(!query)return 0;
      const title=normalize(item.name);
      if(layer?.shape==='image'&&item.name===tr('warpEditor')&&
        (title===query||item.titles.includes(query)))return -3;
      if(item.group===make && (title===query||item.titles.includes(query)))return -2;
      if(title===query && item.group===tr('layer'))return -1;
      return title===query||item.titles.includes(query)?0:title.startsWith(query)?1:title.includes(query)?2:item.terms.includes(' '+query+' ')?3:4;
    };
    results=commands.filter(item=>words.every(w=>item.terms.includes(w))).sort((a,b)=>score(a)-score(b)).slice(0,120);
    chosen=0;
    list.innerHTML=results.map((a,i)=>'<button role="option" tabindex="-1" aria-selected="'+(!i)+'" id="found-'+i+'" data-result="'+i+'">'+
      icon(a.sym,16)+'<span>'+esc(a.name)+'</span><small>'+esc(a.hotkey||a.group)+'</small></button>').join('')||
      '<p class="muted">'+esc(L('No matches','Совпадений нет'))+'</p>';
    list.scrollTop=0;
    input.setAttribute('aria-activedescendant',results.length?'found-0':'');
  };
  function choose(i){
    const c=results[i];
    if(!c)return;
    const playBefore=wasPlaying;
    dismiss(false);
    c.fn();
    if(playBefore&&!dialog.open&&!playing&&['edit','wave'].includes(c.sym)&&!document.activeElement?.matches('input,select'))start();
  }
  input.addEventListener('keydown',e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'){e.preventDefault();dismiss();return;}
    if(e.key==='Enter'){e.preventDefault();choose(chosen);return;}
    if(!results.length || !['ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();
    list.children[chosen].setAttribute('aria-selected','false');
    chosen=(chosen+(e.key==='ArrowDown'?1:-1)+results.length)%results.length;
    const target=list.children[chosen];
    target.setAttribute('aria-selected','true');
    target.scrollIntoView({block:'nearest'});
    input.setAttribute('aria-activedescendant',target.id);
  });
  input.oninput=show;
  list.onclick=e=>{const b=e.target.closest('button[data-result]');if(b)choose(+b.dataset.result);};
  show();input.focus();
}
