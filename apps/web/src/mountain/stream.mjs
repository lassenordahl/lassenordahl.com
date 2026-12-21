import {rampSites,rampMesh} from './ramps.mjs'
import {lodge} from './groom.mjs'
import {ledge} from './ledge.mjs'
import {stands,contacts} from './trees.mjs'
import * as T from 'three'
import {axisStrip,tilesNear} from './tiles.mjs'
import {smoothNormals,coverTexture,axisMapping} from './core.mjs'
import {winter} from './winter.mjs'
import {wildField} from './wild.mjs'

export function stream(axis,core,scene,material,groves,redraw,fail,seed=178){
  const worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'})
  const live=new Map()
  const wild=wildField(winter(seed))
  let wanted=[],busy=false
  // Neighbouring tiles must include shadows cast across their common edge.
  function refreshContacts(key){
    const [i,j]=key.split(':').map(Number)
    for(let x=i-1;x<=i+1;x++)for(let z=j-1;z<=j+1;z++){
      const tile=live.get(x+':'+z)
      if(!tile)continue
      const {roots,rootFrame:{value:frame}}=tile.material.uniforms
      const sites=[]
      for(let u=x-1;u<=x+1;u++)for(let v=z-1;v<=z+1;v++){
        const group=groves.get(u+':'+v)
        if(group)sites.push(...group)
      }
      roots.value?.dispose()
      roots.value=contacts(sites,frame.z*64,frame.x,frame.y)
    }
  }
  function pump(){
    if(busy)return
    const tile=wanted.find(t=>!live.has(t.key))
    if(!tile)return
    busy=true
    worker.postMessage({key:tile.key,seed,xs:axisStrip(axis,tile.i),zs:axisStrip(axis,tile.j)})
  }
  worker.onerror=fail
  worker.onmessage=({data:{key,positions,snow,indices,groom,rim,apron,surveys=[]}})=>{
    busy=false
    for(const [name,profiles] of surveys)lodge(seed,name,profiles)
    if(wanted.some(t=>t.key===key)){
      // Copy the frozen border verbatim, including its Float32 rounding.
      for(let v=0;v<snow.length;v++){
        const x=positions[v*3],z=positions[v*3+2]
        if(x<axis[0]||z<axis[0]||x>axis.at(-1)||z>axis.at(-1))continue
        const index=axis.indexOf(x)+axis.length*axis.indexOf(z)
        positions[v*3+1]=core.position.getY(index)
        snow[v]=core.snow.getX(index)
      }
      const g=new T.BufferGeometry()
      g.setAttribute('position',new T.BufferAttribute(positions,3))
      g.setAttribute('snow',new T.BufferAttribute(snow,1))
      g.setAttribute('groom',new T.BufferAttribute(groom,4))
      const zero=new T.BufferAttribute(new Float32Array(snow.length),1)
      g.setAttribute('glacier',zero)
      g.setAttribute('shelter',zero)
      g.setIndex(new T.BufferAttribute(indices,1))
      g.computeVertexNormals()
      // Rim normals come from the height function so neighbours agree.
      const normal=g.attributes.normal.array
      for(let v=0;v<rim.length;v+=3)if(rim[v]||rim[v+1]||rim[v+2])normal.set(rim.subarray(v,v+3),v)
      const bounds=new T.Box3().setFromBufferAttribute(g.attributes.position)
      const {min,max}=bounds
      const frame=new T.Vector3(Math.round((min.x+max.x)*32)/64,Math.round((min.z+max.z)*32)/64,
        Math.ceil(Math.max(max.x-min.x,max.z-min.z)+.5))
      const surface=ledge(g)
      smoothNormals(surface,surface===g?2:1)
      let nx=1
      while(positions[3*nx+2]===positions[2])nx++
      const nz=snow.length/nx
      const xs=Array.from({length:nx},(_,i)=>positions[3*i])
      const zs=Array.from({length:nz},(_,j)=>positions[3*j*nx+2])
      // Final cover inside, the worker's true samples in the ring around it.
      for(let j=0;j<nz;j++)apron.set(snow.subarray(j*nx,(j+1)*nx),(j+1)*(nx+2)+1)
      // The refined north-face ledge keeps its own per-vertex cover.
      const tileMaterial=new T.ShaderMaterial({
        vertexShader:material.vertexShader,fragmentShader:material.fragmentShader,
        uniforms:{...material.uniforms,roots:{value:null},rootFrame:{value:frame},
          coverMap:{value:coverTexture(apron,nx+2,nz+2)},coverSize:{value:new T.Vector2(nx+2,nz+2)},
          coverX:{value:axisMapping(xs,axis)},coverZ:{value:axisMapping(zs,axis)},
          coverOn:{value:surface===g?1:0}}
      })
      const mesh=new T.Mesh(surface,tileMaterial)
      // Nothing grows on the line of a knoll, a drop or a kicker (wild.mjs).
      const trees=stands(g).filter(t=>!wild.clear(t.x,t.z))
      groves.set(key,trees)
      const packed=[]
      for(let i=0;i<snow.length;i++)if(groom[4*i+2]>0)packed.push([positions[i*3],positions[i*3+2]])
      const ramps=rampSites(g,trees.map(({x,y,z,h})=>[x,y,z,h]),(x,z)=>
        (z<-30&&z>-39&&Math.abs(x-4.5)<4)||packed.some(([u,v])=>(u-x)**2+(v-z)**2<.09))
      if(ramps.length)mesh.add(rampMesh(g,ramps))
      live.set(key,mesh)
      refreshContacts(key)
      scene.add(mesh)
      redraw()
    }
    pump()
  }
  return (x,z,radius)=>{
    wanted=tilesNear(axis,x,z,radius+6)
    const keys=new Set(wanted.map(t=>t.key))
    for(const [key,mesh] of live)if(!keys.has(key)){
      mesh.material.uniforms.roots.value.dispose()
      mesh.material.uniforms.coverMap.value.dispose()
      mesh.material.dispose()
      mesh.traverse(child=>child.geometry.dispose())
      scene.remove(mesh)
      groves.delete(key)
      live.delete(key)
    }
    pump()
    return wanted.every(t=>t.distance>=radius||live.has(t.key))
  }
}
