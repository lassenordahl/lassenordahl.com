import {regenerate} from './terrain.mjs'
import {winter} from './winter.mjs'
import {generate} from './tiles.mjs'
import {BufferAttribute,BufferGeometry} from 'three'
import {gradeTile} from './groom.mjs'

const districts=new Map()

self.onmessage=({data:{key,xs,zs,seed,core}})=>{
  if(core){
    self.postMessage(regenerate(core,seed),[core])
    return
  }
  // A fresh generator bounds the lifetime of all procedural snow caches.
  const h=winter(seed)
  const tile=generate(h,xs,zs)
  const grid=new BufferGeometry()
  grid.setAttribute('position',new BufferAttribute(tile.positions,3))
  grid.setAttribute('snow',new BufferAttribute(tile.snow,1))
  gradeTile(grid,h,districts)
  tile.groom=grid.attributes.groom.array
  self.postMessage({key,...tile},Object.values(tile).map(a=>a.buffer))
}
