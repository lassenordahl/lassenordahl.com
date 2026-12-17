import {winter} from './winter.mjs'
import {gridSize as n} from "./core.mjs"

export function parseSeed(value){
  if(value==null)return 178
  if(!/^-?\d+$/.test(value)||Number(value)<-2147483648||Number(value)>4294967295)
    throw Error('Expected a 32-bit integer mountain seed')
  return Number(value)
}

// Reuse only the common grid axis. The original patch sampled Float32
// corners, its extensions double-precision lattice points, then applied
// powder to eligible corners before refining the four-face cells.
export function regenerate(buffer,seed){
  const data=new Float32Array(buffer)
  const count=n*n+(n-1)**2
  if(data.length!==n+2*count)throw Error('Incomplete mountain grid')
  const H=winter(seed),powder=H.sites.find(p=>p.id===2)
  const step=9/105
  function coord(x){
    const i=Math.round((x+4.5)/step)
    return i>=0&&i<=105?x:i*step-4.5
  }
  function store(i,{bed,depth}){
    data[n+i]=bed+depth
    data[n+count+i]=depth
  }
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const x=data[i],z=data[j]
    let a=H.rawLayers(coord(x),coord(z))
    if(Math.hypot(x-powder.x,z-powder.z)<5 && Math.fround(a.depth)>=.025 &&
      H.nearby(x,z).some(({site,t,q})=>site.seed===powder.seed&&H.powderWeight(t,q)>0)){
      const b=H.layers(x,z)
      if(Math.fround(b.depth)!==Math.fround(a.depth))a=b
    }
    store(j*n+i,a)
    if(i<n-1&&j<n-1)store(n*n+j*(n-1)+i,H.layers(
      Math.fround((x+data[i+1])/2),Math.fround((z+data[j+1])/2)))
  }
  return buffer
}
