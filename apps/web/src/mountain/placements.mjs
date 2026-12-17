import {planRoutes} from './lifts.mjs'

function randomSource(seed){
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
}

export function liftPlan(h,seed,lip,chute){
  const natural=(x,z,pad=0)=>Math.hypot(x-lip.x,z-lip.z)<1.75+pad||
    Math.hypot(x-chute.x,z-chute.z)<1.75+pad
  const routes=planRoutes(h,seed,natural)
  function blocked(x,z,pad=0){
    if(natural(x,z,pad))return true
    return routes.some(line=>{
      const a=line[0],b=line.at(-1),dx=b.x-a.x,dz=b.z-a.z
      const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz)))
      return Math.hypot(x-a.x-t*dx,z-a.z-t*dz)<pad+.23||
        Math.hypot(x-a.x,z-a.z)<pad+.42||Math.hypot(x-b.x,z-b.z)<pad+.42
    })
  }
  return {routes,blocked}
}

// Prefer a steep, locally planar face where all three rows track the contour.
export function guardSites(h,seed,blocked){
  const rand=randomSource(seed^0x71ad),sites=[]
  for(const material of ['timber','steel']){
    let best=Infinity,winner
    for(let i=0;i<280;i++){
      const a=rand()*2*Math.PI,r=2.8+rand()*4
      const x=r*Math.cos(a),z=r*Math.sin(a)
      if(blocked(x,z,.7)||sites.some(([u,v])=>Math.hypot(u-x,v-z)<1.8))continue
      const dx=(h(x+.25,z)-h(x-.25,z))*2,dz=(h(x,z+.25)-h(x,z-.25))*2
      const grade=Math.hypot(dx,dz)
      if(grade<.52||grade>1.12)continue
      let score=Math.abs(grade-.73)*.07
      for(const u of [-.32,0,.32])for(const v of [-.32,0,.32])
        score+=Math.abs(h(x+u,z+v)-h(x,z)-u*dx-v*dz)
      if(score<best){best=score;winner=[x,z,material,seed+sites.length*3]}
    }
    if(winner)sites.push(winner)
  }
  return sites
}

export function forestSites(g,seed,blocked){
  const rand=randomSource(seed^0x973b),sites=[]
  const {position:p,snow,normal}=g.attributes
  const phase=rand()*2*Math.PI
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),z=p.getZ(i),r=Math.hypot(x,z)
    if(r<4||r>22||snow.getX(i)<.055||normal.getY(i)<.71)continue
    const patch=Math.sin(1.3*x+.5*z+phase)+Math.cos(.95*z-.4*x-phase)
    if(patch<.2||rand()>.083||blocked(x,z,.16))continue
    const light=.4+.55*Math.max(0,.9*normal.getX(i)+.81*normal.getY(i)-.44*normal.getZ(i))
    sites.push([x,p.getY(i),z,.31+.16*rand(),rand()*Math.PI*2,Math.min(1,light)])
  }
  return sites
}
