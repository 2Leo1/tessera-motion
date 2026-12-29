// Import routes, not markup. Every result remains editable using the same
// layout, timing and signal controls as a hand-drawn path.
function vectors(text,name) {
  const shape=T.svgDrawing(engine.motion,text), paths=shape.paths;
  const l=selected(),usable=l&&!l.locked&&!['camera','shader'].includes(l.shape)&&!l.parent;
  const choose=option('line',L('Trace the outline','Прорисовать линии'),true)+
    option('particles',L('Release particles','Рассыпать на частицы'))+
    option('comet',L('Send a comet','Запустить комету'))+
    (usable?option('ride',L('Animate selected layer','Провести выбранный слой')):'');
  const indices=option('all',L('All contours','Все контуры'),true)+
    paths.map((p,i)=>option(i,'#'+(i+1)+' · '+p.points.length/3+' '+L('vertices','верш.'),false)).join('');
  form(tr('traceSvg'),'<canvas id="outline" width="720" height="340"></canvas>'+
    formRow(L('Action','Действие'),dropdown('id="outline-mode"',choose,tr('motion')))+
    formRow(L('Path','Контур'),dropdown('id="outline-part"',indices,tr('path')))+
    formRow(tr('color'),'<input type="color" id="outline-color" value="#81d8ff">')+
    formRow(L('Density','Плотность'),numField('outline-count',Math.min(8000,Math.max(800,paths.length*50)),16,65536,1))+
    '<p class="muted" id="outline-help"></p>',()=>{
      const mode=el('outline-mode').value,n=+el('outline-count').value,color=el('outline-color').value;
      const list=parts(),route=mode==='comet'||mode==='ride';
      const needed=route?(mode==='comet'?1:0):mode==='particles'?1:list.length;
      if(needed+scene.layers.length>1024)throw new Error(L('Select a single contour or use particles.','Выбери отдельный контур или частицы.'));
      const total=list.reduce((s,p)=>s+p.length,0);
      const points=list.map(p=>T.path(engine.motion,p.points,clamp(Math.round(n*p.length/total),route?64:4,65536)));
      const r=radius(),dt=scene.duration,unit=Math.min(scene.width,scene.height);
      const screen=!!engine.motion.cameras.length;
      if(points.some(p=>!p.length))throw new Error(L('Empty outline','Пустой контур'));
      if(mode==='particles' && points.reduce((s,p)=>s+p.length/3,0)>65536)
        throw new Error(L('Reduce point density','Уменьши плотность'));
      edit(()=>{
        if(route) {
          const z=mode==='ride'?l:addLayer({name,shape:'disc',size:unit*.029,screen,
            color,echoes:24,shutter:Math.min(1,dt*.175),falloff:1,glow:1,wrap_trails:list[0].closed});
          z.path=points[0];z.track=true;z.radius=r;
          if(z.layout==='path')z.layout='single';
          z.keys=z.keys.filter(k=>k.field!=='path_t');
          z.keys.push({field:'path_t',time:z.start,value:0,ease:list[0].closed?'linear':'sine'},
            {field:'path_t',time:z.end||dt,value:1,ease:'linear'});
          expanded.add('path');
        } else if(mode==='particles'){
          const path=points.flat(), count=path.length/3;
          addLayer({name,layout:'path',screen,path,count,radius:r,shape:'disc',target:'sphere',morph:'manual',
            size:clamp(r/Math.sqrt(count)*.42,1.3,18),color,end_color:'#ffb66d',
            glow:.75,shift:1,palette:'pulse',pulse:.36,spread:3,
            keys:[{field:'mix',time:0,value:0,ease:'smooth'},{field:'mix',time:dt*.16,value:0,ease:'quint'},
              {field:'mix',time:dt*.55,value:1,ease:'quint'},{field:'mix',time:dt,value:0,ease:'linear'}]});
        } else {
          for(let i=0;i<points.length;i++){
            const start=points.length===1?0:dt*.24*i/points.length;
            const path=points[i];
            addLayer({name:name+(points.length===1?'':' '+(i+1)),shape:'disc',layout:'path',path,screen,
              count:path.length/3,size:unit*.0031,stroke:unit*.003,radius:r,links:'chain',
              color,end_color:'#fff1d2',palette:'pulse',shift:1,glow:.55,
              keys:[{field:'reveal',time:start,value:0,ease:'sine'},{field:'reveal',time:start+dt*.56,value:1,ease:'sine'},
                {field:'reveal',time:dt*.84,value:1,ease:'sine'},{field:'reveal',time:dt,value:0,ease:'sine'}]});
          }
        }
        frame=frameFor(mode==='ride'?l.start:0);
      });
      wasPlaying=!hiddenMotion;
    },{ok:tr('traceSvg'),extras:'<button type="button" class="soft" id="outline-3d">'+icon('cube3d',16)+L('Make 3D','В объём')+'</button>'});
  const parts=()=>el('outline-part').value==='all'?paths:[paths[+el('outline-part').value]];
  el('outline-3d').onclick=()=>drawVolume(null,parts(),name);
  const radius=()=>Math.min(8192,.78*scene.width/Math.max(shape.aspect[0],.001),.78*scene.height/Math.max(shape.aspect[1],.001));
  const redraw=()=>{
    const mode=el('outline-mode').value, item=el('outline-part'), route=mode==='comet'||mode==='ride';
    item.options[0].disabled=route;
    if(route&&item.value==='all') item.value=String(paths.indexOf(paths.reduce((a,b)=>a.length>b.length?a:b)));
    el('outline-color').disabled=mode==='ride';
    const canvas=el('outline'),ctx=canvas.getContext('2d');
    ctx.fillStyle=scene.background;ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.strokeStyle=el('outline-color').value;
    ctx.lineWidth=3.25;ctx.lineJoin='round';ctx.lineCap='round';
    const scale=Math.min(630/Math.max(.001,shape.aspect[0]),280/Math.max(.001,shape.aspect[1]));
    for(const {points:p} of parts()) {
      ctx.beginPath();
      for(let j=0;j<p.length;j+=3)ctx.lineTo(360+p[j]*scale,170+p[j+1]*scale);
      ctx.stroke();
    }
    el('outline-help').textContent=L('Geometry only. Fills, text and scripts are ignored.','Импортируются контуры. Заливки, текст и скрипты пропускаются.');
  };
  el('outline-mode').onchange=el('outline-part').onchange=el('outline-color').oninput=redraw;
  redraw();
}
