// Structural edits preserve painter order and never duplicate an asset payload.
(function(T){
  'use strict';
  function related(scene,ids){
    const found=new Set(ids),queue=[...found],edges=new Map();
    for(const l of scene.layers)for(const source of [l.parent,l.matte,l.contact]){
      if(!source)continue;
      if(!edges.has(source))edges.set(source,[]);
      if(!edges.has(l.id))edges.set(l.id,[]);
      edges.get(source).push(l.id);edges.get(l.id).push(source);
    }
    for(let i=0;i<queue.length;i++)for(const id of edges.get(queue[i])||[]){
      if(found.has(id))continue;
      found.add(id);queue.push(id);
    }
    return found;
  }
  function cloneLayers(scene,ids){
    const wanted=new Set(ids),layers=scene.layers.filter(l=>wanted.has(l.id));
    if(scene.layers.length+layers.length>1024)throw new T.SceneError('layers','1024');
    const taken=new Set(scene.layers.map(l=>l.id)),map=new Map();
    let n=1;
    // Deterministic labels also make the output of a scripted edit stable.
    for(const l of layers){
      let id;
      do id='copy-'+n++;while(taken.has(id));
      map.set(l.id,id);taken.add(id);
    }
    const copies=layers.map(l=>{
      const copy=T.layer({...l,id:map.get(l.id),name:l.name.slice(0,510).replace(/[\ud800-\udbff]$/,'')+' 2',locked:false});
      for(const field of ['parent','contact','matte'])if(map.has(l[field]))copy[field]=map.get(l[field]);
      return copy;
    });
    T.graph(scene.layers.concat(copies));
    return copies;
  }
  function dropLayers(scene,ids){
    const pending=new Set(ids),removed=new Set(),assets=new Set();
    scene.layers=scene.layers.filter(l=>{
      if(!pending.has(l.id)||l.locked)return true;
      removed.add(l.id);assets.add(l.asset);assets.add(l.decal);
      return false;
    });
    for(const l of scene.layers){
      if(removed.has(l.parent))l.parent='';
      if(removed.has(l.matte))l.matte='';
      if(removed.has(l.contact)){l.contact='';l.contact_pin=0;}
      assets.delete(l.asset);assets.delete(l.decal);
    }
    assets.delete('');
    if(assets.size)scene.assets=scene.assets.filter(a=>!assets.has(a.id));
    return removed.size;
  }
  Object.assign(T,{related,cloneLayers,dropLayers});
})(globalThis.Tessera);
