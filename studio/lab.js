// Simulations are layer recipes, so the entire inspector, key editor and
// parenting model work on the result. Solver output stays in Blood.
const ballRun = l => l.simulation==='billiards'||l.simulation==='marbles';
function labSize(l) {
  const d=engine.motion.e.tm_diameter(C.simulations.indexOf(l.simulation),Math.min(256,l.count));
  return T.adjust('size',Math.round(d*l.radius*10)/10);
}
function ballFit(l){
  return ballRun(l) && !l.keys.some(q=>q.field==='size') && !l.bindings.some(q=>q.field==='size')
    && Math.abs(l.size-labSize(l))<.055;
}
function labPreset(simulation){
  const r=Math.min(scene.width,scene.height);
  const preset={
    marbles:{count:56,shape:'sphere',material:'satin',palette:'random',shine:.86,
      color:'#15cdbd',end_color:'#ffe197',seed:25},
    billiards:{count:16,shape:'sphere',material:'satin',shine:1.04,palette:'alternate',
      color:'#f8eaca',end_color:'#ff552e',seed:4},
    cloth:{count:144,shape:'disc',size:r*.007,stroke:r*.002,links:'grid',
      rx:-15,ry:27,rz:-8,color:'#45efd7',end_color:'#ff8a4c'},
    string:{count:80,shape:'disc',size:r*.009,stroke:r*.0028,links:'chain',
      color:'#f285ce',end_color:'#ffa34c',echoes:6,shutter:.18,falloff:.53,glow:.66,rz:-8},
    school:{count:150,shape:'octahedron',material:'satin',sx:2.9,turn:25,tilt:22,size:r*.019,
      color:'#358bff',end_color:'#f0ffd7',palette:'random',echoes:4,shutter:.13,falloff:.52,rz:-18,seed:4},
    gravity:{count:225,shape:'disc',size:r*.009,echoes:8,falloff:.9,shutter:.2,glow:.46,rx:-32,rz:16,
      color:'#ff8757',end_color:'#7988fc',blend:'screen',seed:22}
  }[simulation];
  const wide=simulation==='string'||simulation==='school';
  const aspect=Math.max(scene.width,scene.height)/r;
  if(wide&&scene.height>scene.width)preset.rz+=90;
  const radius=Math.round(r*(wide?Math.min(simulation==='school'?.63:.71,.44*aspect):
    simulation==='cloth'?Math.min(.535,.41*scene.width/r):.437));
  const l={name:optionLabel('simulations',simulation),simulation,radius,...preset};
  if(ballRun(l))l.size=labSize(l);
  return l;
}
function newLab(){
  const offsets=[.36,.011,.6,.41,.69,.32];
  const items=C.simulations.slice(1).map((id,i)=>{
    const layer=labPreset(id);
    return {name:layer.name,layer,offset:offsets[i],model:T.project({
      background:'#0c101b',width:scene.width,height:scene.height,duration:4,layers:[layer]
    })};
  });
  cardsDialog(tr('physics'),items,{tag:'lab',
    info:L('Select a simulation to add a layer. Edit the shapes, time and forces independently.',
      'Выбери симуляцию для нового слоя. Формы, время и силу воздействия можно менять по отдельности.'),
    activate:item=>{
      edit(()=>{
        expanded.add('physics');
        addLayer(item.layer);
        frame=frameFor(hiddenMotion?scene.duration*item.offset:0);
      });
      changeMode('select');
      if(!hiddenMotion)start();
    }
  });
}
function labPanel(l){
  let ui=field('simulation','simulation','orbit');
  if(l.simulation==='none')return ui+command('newLab','plus');
  ui+=slider('lab_mix')+
    row('lab_auto','<label class="screen-check"><input type="checkbox" data-meta="lab_auto" '+(l.lab_auto?'checked':'')+'>'+
      esc(L('Follow clip','По длине клипа'))+'</label>')+(l.lab_auto?'':slider('lab_time'));
  if(l.count>256)ui+='<p class="notice">'+esc(L('Extra copies interpolate between 256 bodies.',
    'Свыше 256 точек копии заполняют промежутки между ними.'))+'</p>';
  if(ballRun(l))ui+=command('labFit','circle');
  ui+=command('labSeed','shuffle');
  if(l.start<(l.end||scene.duration)){
    if(l.keys.some(k=>k.field==='lab_time'))ui+='<p class="notice">'+
      esc(L('Playback presets replace Sim time keys.','Режим воспроизведения заменит ключи фазы.'))+'</p>';
    ui+=command('labLoop','loop')+command('labReverse','leftStep');
  }
  return ui;
}
function changeLab(key){
  const l=selected();
  if(!l||l.locked||l.simulation==='none')return;
  if(key==='labSeed')return edit(()=>{l.seed=(l.seed+1)>>>0;});
  if(key==='labFit'){
    if(ballRun(l))edit(()=>{setField('size',labSize(l));});
    return;
  }
  const a=l.start,b=l.end||scene.duration;
  if(b<=a)return;
  pause();
  edit(()=>{
    const keys=l.keys.filter(k=>k.field!=='lab_time');
    const add=(time,value,ease='sine')=>keys.push({field:'lab_time',time,value,ease});
    if(key==='labLoop'){
      add(a,0);add((a+b)*.5,1);add(b,0);
    }else{
      add(a,1,'linear');add(b,0,'linear');
    }
    if(keys.length>262144)throw new Error(L('Too many keys','Слишком много ключей'));
    l.keys=keys.sort((a,b)=>a.time-b.time);
    l.lab_auto=false;
    selectedKey=null;
    frame=frameFor(a);
  });
  if(!hiddenMotion)start();
}
