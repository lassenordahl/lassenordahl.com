import {rampSites,rampMesh} from './ramps.mjs'
import {ledge} from './ledge.mjs'
import {stands} from './trees.mjs'
import * as T from 'three'
import {axisStrip,tilesNear} from './tiles.mjs'

export function stream(axis,core,scene,material,groves,redraw,fail){
  const worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'})
  const live=new Map()
  let wanted=[],busy=false
  function pump(){
    if(busy)return
    const tile=wanted.find(t=>!live.has(t.key))
    if(!tile)return
    busy=true
    worker.postMessage({key:tile.key,xs:axisStrip(axis,tile.i),zs:axisStrip(axis,tile.j)})
  }
  worker.onerror=fail
  worker.onmessage=({data:{key,positions,snow,indices,groom}})=>{
    busy=false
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
      const mesh=new T.Mesh(ledge(g),material)
      const trees=stands(g)
      groves.set(key,trees)
      const packed=[]
      for(let i=0;i<snow.length;i++)if(groom[4*i+2]>0)packed.push([positions[i*3],positions[i*3+2]])
      const ramps=rampSites(g,trees.map(({x,y,z,h})=>[x,y,z,h]),(x,z)=>
        (z<-30&&z>-39&&Math.abs(x-4.5)<4)||packed.some(([u,v])=>(u-x)**2+(v-z)**2<.09))
      if(ramps.length)mesh.add(rampMesh(g,ramps))
      live.set(key,mesh)
      scene.add(mesh)
      redraw()
    }
    pump()
  }
  return (x,z,radius)=>{
    wanted=tilesNear(axis,x,z,radius+6)
    const keys=new Set(wanted.map(t=>t.key))
    for(const [key,mesh] of live)if(!keys.has(key)){
      mesh.traverse(child=>child.geometry.dispose())
      scene.remove(mesh)
      groves.delete(key)
      live.delete(key)
    }
    pump()
    return wanted.every(t=>t.distance>=radius||live.has(t.key))
  }
}
