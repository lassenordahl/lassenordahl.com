import {regenerate} from './terrain.mjs'
import {winter} from './winter.mjs'
import {generate} from './tiles.mjs'
import {BufferAttribute,BufferGeometry} from 'three'
import {gradeTile} from './groom.mjs'
import {rimNormal,apronCover} from './core.mjs'
import {wildField} from './wild.mjs'

const districts=new Map(),sent=new Set()

self.onmessage=({data:{key,xs,zs,seed,core}})=>{
  if(core){
    self.postMessage(regenerate(core,seed),[core])
    return
  }
  // A fresh generator bounds the lifetime of all procedural snow caches.
  const h=winter(seed)
  const tile=generate(h,xs,zs)
  // Knolls, drops and kickers in the open snow (wild.mjs), under whatever the groomers then cut.
  const wild=wildField(h)
  for(let v=0;v<tile.positions.length;v+=3)tile.positions[v+1]+=wild.lift(tile.positions[v],tile.positions[v+2])
  const lifted={layers:(x,z)=>{const {bed,depth}=h.layers(x,z);return {bed:bed+wild.lift(x,z),depth}}}
  const grid=new BufferGeometry()
  grid.setAttribute('position',new BufferAttribute(tile.positions,3))
  grid.setAttribute('snow',new BufferAttribute(tile.snow,1))
  gradeTile(grid,h,districts)
  tile.groom=grid.attributes.groom.array
  // Normals for the tile's rim, from the height function (see rimNormals).
  const {positions}=tile,rim=new Float32Array(positions.length)
  const n=xs.length,m=zs.length
  for(let j=0;j<m;j++)for(let i=0;i<n;i++){
    if(i&&j&&i<n-1&&j<m-1)continue
    const a=3*(j*n+i)
    rim.set(rimNormal(lifted,positions[a],positions[a+2]),a)
  }
  tile.rim=rim
  // The ring of true cover samples just beyond the tile (see apronCover).
  tile.apron=apronCover(new Float32Array(n*m),xs,zs,(x,z)=>h.layers(x,z).depth).grid
  // The districts this tile was graded with, once each, for the skier's own reading of the ground.
  const surveys=[]
  for(const [name,profiles] of districts)if(!sent.has(name)){
    sent.add(name)
    surveys.push([name,profiles])
  }
  self.postMessage({key,surveys,...tile},Object.values(tile).map(a=>a.buffer))
}
