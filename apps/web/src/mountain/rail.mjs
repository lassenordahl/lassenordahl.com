import {winter} from './winter.mjs'

const tilt=55.7*Math.PI/180
export const presets={
  Course:[1.676,8.624,3.5],
  Moguls:[8.105,-2.554,3],
  Ramp:[6.57667,-8.73662,3],
  Catwalk:[4.12,12.66,5.5],
  Chute:[-7.62744587659,2.79656447447,6.1],
  Summit:[0,0,13],
  Lip:[-6.99237,-3.58527,5],
  Lifts:[-7.465,7.317,6.5],
  Powder:[-13.17,-7.1,7],
}

export function landmark(name,views=presets){
  const [x,z,distance]=views[name]
  return {radius:Math.hypot(x,z),angle:name==='Summit'?247*Math.PI/180:Math.atan2(x,z),distance}
}

export function coordinates({radius,angle}){
  return {x:radius*Math.sin(angle),z:radius*Math.cos(angle)}
}

// Average a moving patch instead of chasing a single rock or a tile's origin.
// Cubic B-spline weights give continuous velocity across sample boundaries.
export function railHeight(axis,surface,seed=178){
  const cache=new Map(),step=.45
  let outer=winter(seed)
  function sample(i,j){
    const key=i+':'+j
    if(cache.has(key))return cache.get(key)
    if(cache.size>=1024){
      cache.clear()
      outer=winter(seed)
    }
    const x=i*step,z=j*step
    const inside=Math.min(x,z)>=axis[0]&&Math.max(x,z)<axis.at(-1)
    const value=inside?surface(x,z):outer(x,z)
    cache.set(key,value)
    return value
  }
  function weights(t){
    return [(1-t)**3/6,(4-6*t*t+3*t**3)/6,(1+3*t+3*t*t-3*t**3)/6,t**3/6]
  }
  return (x,z)=>{
    const u=x/step,v=z/step,i=Math.floor(u),j=Math.floor(v)
    const a=weights(u-i),b=weights(v-j)
    let y=0
    for(let k=0;k<4;k++)for(let l=0;l<4;l++)y+=a[k]*b[l]*sample(i+k-1,j+l-1)
    return y
  }
}

export function aim(camera,view,height){
  const {x,z}=coordinates(view)
  const y=height(x,z),offset=view.distance*Math.cos(tilt)
  camera.position.set(x+offset*Math.sin(view.angle),y+view.distance*Math.sin(tilt),z+offset*Math.cos(view.angle))
  camera.lookAt(x,y,z)
}
