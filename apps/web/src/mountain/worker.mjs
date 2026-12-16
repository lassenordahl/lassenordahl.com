import {winter} from './winter.mjs'
import {generate} from './tiles.mjs'

self.onmessage=({data:{key,xs,zs}})=>{
  // A fresh generator bounds the lifetime of all procedural snow caches.
  const tile=generate(winter(),xs,zs)
  self.postMessage({key,...tile},Object.values(tile).map(a=>a.buffer))
}
