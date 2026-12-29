function gallery(insert=null){
  const kind={
    'Nocturne':tr('inkTitle'),
    'Heliotrope':tr('drawing3d'),
    'Cat & Clockwork':tr('timeBrush'),
    'Kingfisher':tr('warpTitle'),
    'Golden current':tr('contactTitle'),
    'Solar silk':L('Particles','Частицы'),'China blue':'3D','Undercurrent':tr('newShader'),
    'Synapse':tr('links'),'Cathode':L('Type','Текст'),'Shift register':'2D','Pollen press':'2D',
    'Signal mono':L('3D type','3D-текст'),'Deep listening':L('Interactive','Курсор'),'Aeolian engine':tr('physics'),'Snow line':L('Mask','Маска'),'Moon jelly':L('Instrument','Инструмент')
  };
  const hints={
    'Nocturne':L('Beaded arc · Use Edit drawings and try a blink with Match by shape turned off.',
      'Нажми «Править рисунки», отключи «Подбирать по форме» и посмотри, как изменится дуга при моргании.'),
    'Heliotrope':L('Porcelain · Try Diameter 0.095 and Undulation 0.35. Choose another glaze under Color & light → Texture.',
      'Porcelain · Поставь «Диаметр» на 0,095, «Волнение» на 0,35. В «Цвет и свет» → «Текстура» есть другие глазури.'),
    'Cat & Clockwork':L('Press W to repaint the footlights. Reduce the throw to 45 px for a gentler wave.',
      'Нажми W и нарисуй другую волну огней рампы. Уменьши размах до 45 пкс для плавного движения.'),
    'Kingfisher':L('Open Motion pins → Animate picture, then move an arrow on either wing.',
      'Открой «Точки движения» → «Оживить картинку» и передвинь стрелку на крыле.'),
    'Golden current':L('Gilding · Set Trail to 0.6 s for a shorter wake behind the koi.',
      'Gilding · Поставь «След, с» на 0,6, чтобы золотой след за карпом стал короче.'),
    'Undercurrent':L('Crest · Change the motion speed to see the two tides drift apart.',
      'Crest · Измени скорость движения, чтобы волны разошлись.'),
    'Synapse':L('Strands · Change the stroke width of the connections.',
      'Strands · Попробуй другую толщину линий.'),
    'Aeolian engine':L('String 2 · Try Influence in Physics to compare the motion.',
      'String 2 · Измени «Влияние» в разделе «Физика» и проследи за струной.'),
    'China blue':L('Porcelain · Try 12 copies in Geometry.','Porcelain · Измени число копий на 12.'),
    'Cathode':L('Double-click SIGNAL on the canvas to type your own word.','Дважды нажми на SIGNAL на холсте и введи своё слово.'),
    'Signal mono':L('Headline · Edit the 3D title in Text.','Headline · Замени заголовок в разделе «Текст».'),
    'Shift register':L('Headline · Replace SHIFT in Text.','Headline · Замени SHIFT в разделе «Текст».'),
    'Deep listening':L('Move over the eclipse. Hold Shift and press to send a signal.',
      'Веди курсор по небу. Зажми Shift и нажми на холст для сигнала.'),
    'Moon jelly':L('Move over the jellyfish. Press I to record a performance.','Поводи курсором над медузой. Нажми I, чтобы записать жест.'),
    'Snow line':L('Watch the snow turn a title from English to Russian.','Снег меняет язык заголовка с английского на русский.'),
    'Solar silk':L('Ribbon · Try a different pattern.','Ribbon · Попробуй другую раскладку частиц.'),
    'Pollen press':L('Butterfly · Drag a diamond to retime the flight.','Butterfly · Сдвинь ромб на дорожке, чтобы изменить время полёта.')
  };
  // Land directly on an editable layer instead of the last decorative mark.
  const lesson={
    'Golden current':['Gilding','contactTitle','contact_time'],
    'Nocturne':['Beaded arc · north','inkTitle','editInk'],
    'Heliotrope':['Porcelain','drawing3d','pipe'],
    'Cat & Clockwork':['Footlights','timeBrush','trace_lift'],
    'Kingfisher':['Wingbeat','warpTitle','warpEditor'],
    'Undercurrent':['Crest','motion','speed'],
    'Synapse':['Strands','links','stroke'],
    'China blue':['Porcelain','geometry','count'],
    'Solar silk':['Ribbon','layout','layout'],
    'Cathode':['SIGNAL','text','text'],
    'Signal mono':['Headline','text','text'],
    'Shift register':['Headline','text','text'],
    'Aeolian engine':['String 2','physics','lab_mix'],
    'Snow line':['Paper en','masking','mask_mix'],
    'Moon jelly':['Pressure wave','motion','amount'],
    'Deep listening':['Corona','geometry','size']
  };
  const count=n=>n+' '+L(n===1?'layer':'layers',n%100>=11&&n%100<=14?'слоёв':n%10===1?'слой':n%10>=2&&n%10<=4?'слоя':'слоёв');
  cardsDialog(insert?L('Add a scene','Добавь сцену'):tr('songs'),LIBRARY.map((raw,i)=>({name:raw.name,get model(){return T.project(exampleAt(i));},offset:raw.name==='Nocturne'?.275:raw.name==='Heliotrope'?.4:raw.name==='Cat & Clockwork'?.275:raw.name==='Golden current'?.1375:raw.name==='Aeolian engine'?.45625:raw.name==='Snow line'?.60875:raw.name==='Moon jelly'?.21875:.18,note:kind[raw.name]||tr('physics'),detail:count(exampleCount(raw))})),{
    caption:insert?L('Adds a new clip after the selection.','Новый клип появится после выделенного.'):null,
    activate:async (_,i)=>{
      const project=exampleAt(i);
      if(insert)return insert(project,i);
      await replaceScene(project,{play:true});
      if(lesson[project.name])revealLesson(...lesson[project.name]);
      if(hints[project.name])status(hints[project.name],5500);
    }
  });
}
function revealLesson(name,section,prop){
  const l=scene.layers.find(row=>row.name===name);
  if(!l)return;
  expanded.add(section);
  select(l.id);revealLayer();
  const group=panel.querySelector('[data-group="'+section+'"]');
  const item=prop==='text'?el('text-entry'):group?.querySelector('[data-row="'+prop+'"],[data-go="'+prop+'"],[data-meta="'+prop+'"]');
  if(item){
    if(!hiddenMotion)item.classList.add('teaching');
    const d=item.getBoundingClientRect(),r=panel.getBoundingClientRect();
    if(d.bottom>r.bottom-24||d.top<r.top+45)
      panel.scrollTop+=group.getBoundingClientRect().top-r.top-44;
  }
}
const autumn=['#ff7041','#ffe9b0','#8ee9f2','#fe799a','#e1b4ff','#9baafe','#faead7','#e8ff7e'];
const themes=[
  ['#74ddea','#ff9361'],['#bcb8ff','#baefe3'],['#a941ff','#ff639e'],['#ff3319','#f6e5c4'],
  ['#42ed9f','#f3ffb0'],['#fff2dc','#ed9b3e'],['#407ef7','#b8e4ff'],['#ffb8df','#823dff']
];
const nextColor=current=>autumn[(autumn.indexOf(current)+1)%autumn.length];
function remix(l) {
  const idx=themes.findIndex(q=>q[0]===l.color);
  const pair=themes[(idx+1)%themes.length];
  l.color=pair[0];l.end_color=pair[1];l.seed=(l.seed+12347)%16777216;
}
function newItem(type) {
  const r=Math.min(scene.width,scene.height);
  const bg=parseInt(scene.background.slice(1),16);
  const darkInk=!scene.transparent&&.2126*(bg>>16)+.7152*((bg>>8)&255)+.0722*(bg&255)>145;
  const shapeDefaults={
    newCamera:{shape:'camera',color:'#b5a7fa',start:scene.layers.some(l=>l.shape==='camera')?seconds():0},
    newShape:{shape:'disc',size:r*.19,color:'#ffa15e'},
    newLetters:{shape:'letters',size:r*.19,material:'chrome',text:'SIGNAL',extrusion:.29,
      rx:-7,ry:24,rz:-7,color:'#ff9057',shine:.8,keys:[
        {field:'ry',time:0,value:24,ease:'sine'},{field:'ry',time:scene.duration*.5,value:-24,ease:'sine'},
        {field:'ry',time:scene.duration,value:24,ease:'sine'}]},
    newType:{shape:'text',size:r*.165,text:'TESSERA',color:darkInk?'#191c24':'#f8f2e7'},
    newParticles:{shape:'disc',layout:'phyllotaxis',count:1100,radius:r*.34,size:r*.009,
      motion:'vortex',turns:2.4,color:'#83e9ff',end_color:'#ff8a62',glow:.35,shift:1,palette:'pulse'},
    new3d:{shape:'cube',size:r*.34,material:'satin',tilt:18,turn:25,motion:'tumble',color:'#ff9c65'},
    newLines:{shape:'disc',size:3,layout:'ring',count:139,radius:r*.364,links:'skip',skip:49,
      stroke:1.75,motion:'tide',amount:.72,color:'#6ddcfd',end_color:'#ffb464',shift:1,palette:'pulse'},
    newFilter:{shape:'shader',size:scene.height,sx:scene.width/scene.height,shader:'fluted',locked:false,
      screen:true,backdrop:true,p1:.34,p2:.68,p3:.54,p4:.29,color:'#8ec6e7',end_color:'#ffb166'},
    newShader:{shape:'shader',size:scene.height,sx:scene.width/scene.height,shader:'silk',
      color:'#53e0ff',end_color:'#ef784d'}
  };
  if(!shapeDefaults[type])return;
  edit(()=>addLayer({name:tr(type),...shapeDefaults[type]}));
  changeMode('select');
  if(type==='newType'||type==='newLetters'){
    const input=el('text-entry');
    input.focus();input.select();
  }
}
function layerMenu(target) {
  const types=[['newShape','circle'],['newType','text'],['newLetters','letters'],['new3d','box'],['newDrawing','cube3d'],['newInk','nib'],['newParticles','spark'],['newLab','orbit'],['newContact','spark'],['newLines','line'],
    ...(selected()&&!selected().locked&&selected().shape!=='camera'?[['mattes','layers']]:[]),
    ['newShader','shader'],['newFilter','layers'],['newCamera','camera'],['sculpt','flower'],'-',['newImage','image'],['newPins','pins'],['newSvg','path'],['newMesh','stack']];
  popup(target,types);
}
function layerOptions(target) {
  const l=selected();if(!l)return;
  const i=scene.layers.indexOf(l);
  popup(target,[
    ['rename','edit',tr('rename'),l.locked],['copy','duplicate'],[l.locked?'unlock':'lock',l.locked?'unlock':'lock'],
    ['visibility',l.enabled?'hidden':'eye',tr(l.enabled?'hide':'show')],'-',
    ['forward','up',tr('forward'),i===scene.layers.length-1||l.locked],
    ['back','down',tr('back'),i===0||l.locked],['bind','music',tr('bind'),l.locked],
    ['accent','palette',tr('accent'),l.locked],'-',['remove','trash',tr('remove'),l.locked]
  ]);
}
function removeLayer(l) {
  if(!l||l.locked)return;
  const i=scene.layers.indexOf(l);
  edit(()=>{
    T.dropLayers(scene,[l.id]);
    sel=scene.layers[Math.max(0,i-1)]?.id||'';
    selectedKey=null;
  });
}
function quickGuide() {
  const sections=lang==='ru'?[
    ['Начни со сцены','Открой «Сцены», выбери пример. Пробел включает и останавливает просмотр. Меняй число копий, раскладку и движение. Все изменения можно отменить.'],
    ['Нарисуй в объёме','Нажми D. Проведи линию, чтобы сделать трубку. В режиме «Вращение» нарисуй одну сторону вазы. В режиме «Объём» нарисуй силуэт и вырежи в нём отверстие.'],
    ['Проведи волну','Нажми W. Нарисуй линию по объектам и выбери «Переворот». Ползунок «Проход» меняет скорость всей волны. L открывает список слоёв, где можно отметить сразу несколько.'],
    ['Работай на холсте','Нажми E. Потяни угол, чтобы изменить размер, или используй круглые ручки для поворота и наклона. Стрелки сдвигают на пиксель. Shift удерживает ось, Ctrl или ⌘ отключает привязку. V убирает рамку.'],
    ['Создай движение','Выбери слой и поставь ромб рядом с параметром. Перемести оранжевый указатель и измени значение. Нажми ромб на шкале для настройки кривой.'],
    ['Работай с кадрами','Z приблизит кадры у указателя, Shift+Z покажет всё. Ctrl или ⌘ с колесом меняет масштаб, а со стрелками влево и вправо переходит между событиями.'],
    ['Собери фильм','Нажми B. Кнопка «Добавить сцену» в монтаже откроет галерею. S разрежет клип. У второго клипа выбери входящий переход.'],
    ['Попробуй рисунок','Перо рисует траекторию. Если выбран одиночный объект, он пойдёт по линии. Для сложной группы появится новая комета. В меню «Слой» есть «Морфинг частиц…» для перехода между словами.'],
    ['Привяжи ритм','Кнопка с волной открывает локальное аудио и субтитры. Кликни правой кнопкой по параметру, чтобы связать его с басом, курсором или метками.'],
    ['Сыграй сцену','В Moon jelly нажми I, затем нажми на холст и води курсором. Пробел завершит запись движения и нажатий. Для движения одного слоя используй R.'],
    ['Сохрани результат','Проект .tessera можно редактировать. Для готового видео открой «Экспорт». Выбери HTML, если движение должно реагировать на курсор.']
  ]:[
    ['Start from a scene','Open Scenes and choose an example. Space toggles playback. Try changing the copies, pattern and motion. Each edit can be undone.'],
    ['Draw in 3D','Press D. Trace one line to make a tube. In Lathe, sketch one side of a vase. In Solid, draw a silhouette and cut a hole in it.'],
    ['Send a wave','Press W. Trace a line across your objects and choose Flip. Adjust Travel to change how quickly the wave crosses the picture. Use L to check multiple layers first.'],
    ['Work on the canvas','Press E. Drag a corner to scale, or use the round handles to rotate and tilt. Arrows nudge by a pixel. Hold Shift to lock an axis, Ctrl or ⌘ to bypass snapping. V hides the handles.'],
    ['Animate a parameter','Click a diamond beside a value. Move the orange playhead and change the value. Click a diamond on the timeline to edit its easing.'],
    ['Zoom into frames','Z zooms to frames at the playhead. Shift+Z fits the timeline. Ctrl or ⌘ with the wheel zooms at the cursor. Hold it with the left or right arrow to step between events.'],
    ['Assemble a film','Press B to open Montage. Add a scene and choose a transition on the second clip. Split at the playhead with S.'],
    ['Draw motion','Use the pen to draw a path for a single shape. On a group it creates a new comet. Choose Layer → Particle morph… to turn one word into another.'],
    ['Sync a beat','The waveform button opens local audio and captions. Right-click a parameter to link it to bass, pointer movement or markers.'],
    ['Perform a scene','Open Moon jelly and press I. Click and move on the canvas. Space ends the take and keeps the motion and presses. Press R to animate a single layer.'],
    ['Save your work','Save downloads an editable .tessera project. Export renders media. HTML keeps the interaction live.']
  ];
  modal(tr('help'),'<div class="guide">'+sections.map(([a,b])=>'<h3>'+a+'</h3><p>'+b+'</p>').join('')+
    '<h3>'+tr('shortcuts')+'</h3><div class="shortcuts">'+Object.entries(keys).filter(([k])=>k!=='pause').map(([k,v])=>'<div class="row"><span>'+tr(k)+'</span><kbd>'+v+'</kbd></div>').join('')+
    '</div></div><div class="actions">'+command('scenes','scenes',tr('songs'),'primary')+'</div>',true);
}
