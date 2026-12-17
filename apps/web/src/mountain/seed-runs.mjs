import {makeRun} from './groom.mjs'

// Compare complete corridors before altering the shared height field. The
// middle can be graded; at both ends the natural fall line must carry through.
function survey(points,h,blocked){
 const run=makeRun(0,points)
 const heights=[]
 let cost=0,quiet=0,longest=0
 const n=Math.ceil(run.length/.12),step=run.length/n
 for(let i=0;i<=n;i++){
  const s=i*step,{x,z,dx,dz,weight}=run.at(s)
  if(blocked(x,z,1.17))return
  const y=h(x,z)
  heights.push(y)
  const cross=Math.max(Math.abs(h(x+.45*dz,z-.45*dx)-y),Math.abs(h(x-.45*dz,z+.45*dx)-y))
  cost+=cross**2+5*Math.max(0,cross-.35)**2
  if(!i)continue
  const grade=(heights[i-1]-y)/step
  if(weight<.75&&(grade<.1||grade>1.6))cost+=80
  cost+=(grade-.57)**2*(1+6*(1-weight))
  if(grade<.05||grade>1.1)cost+=3*(1-weight)
  if(weight===1&&grade>.16&&grade<.9)quiet+=step
  else quiet=0
  longest=Math.max(longest,quiet)
  if(Math.abs(s-3)<.3)cost+=2*(grade-.45)**2
 }
 if(heights[0]-heights[n]<3)return
 return {points,run,cost,longest}
}

// Test for a short, nearly level contour before committing to a pair.
function crossing(a,b,h,blocked){
 let best=Infinity
 for(let s=1.4;s<a.length-2.4;s+=.38){
  const p=a.at(s),y=h(p.x,p.z)
  for(const d of [-.8,-.4,0,.4,.8]){
   const q=b.at(s+d),drop=y-h(q.x,q.z)
   if(Math.abs(drop)<.13||Math.abs(drop)>.46)continue
   let error=0
   for(let i=1;i<8;i++){
    const t=i/8,x=p.x+t*(q.x-p.x),z=p.z+t*(q.z-p.z)
    if(blocked(x,z,.6)){error=Infinity;break}
    error=Math.max(error,Math.abs(h(x,z)-y+t*drop))
   }
   best=Math.min(best,error)
  }
 }
 return best
}

export function seedRuns(h,seed,blocked=()=>false){
 const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
 const pairs=[],fields=[]
 const rotation=random()*2*Math.PI
 for(let i=0;i<96;i++){
  const angle=rotation+i*Math.PI/48
  const dx=Math.sin(angle),dz=Math.cos(angle)
  const start=4.8+random()*1.6,phase=random()*2*Math.PI
  // Offset siblings share a winding contour, leaving room for a short bench.
  const lanes=[-1,1].map(side=>{
   const points=Array.from({length:6},(_,k)=>{
    const r=start+k*2.08
    const u=side*1.28+.62*Math.sin(phase+1.56*k+.18*side)
    return [r*dx+u*dz,r*dz-u*dx]
   })
   return survey(points,h,blocked)
  })
  for(const lane of lanes)if(lane)fields.push({...lane,angle})
  if(lanes.every(Boolean)){
   lanes.sort((a,b)=>a.cost-b.cost)
   const contour=crossing(lanes[0].run,lanes[1].run,h,blocked)
   pairs.push({angle,lanes,cost:lanes[0].cost+lanes[1].cost+200*Math.min(.6,contour)})
  }
 }
 const score=f=>f.cost+8*Math.max(0,3-f.longest)
 fields.sort((a,b)=>score(a)-score(b))
 pairs.sort((a,b)=>a.cost-b.cost)
 for(const {angle,lanes} of pairs){
  const field=fields.find(f=>Math.cos(f.angle-angle)<.3)
  if(field)return [...lanes,field].map(({points},id)=>makeRun(id,points))
 }
 throw Error('No clear downhill district on this mountain')
}
