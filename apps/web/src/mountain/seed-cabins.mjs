// Survey the whole foundation: a level centre can sit on a sharp cornice.
function survey(surface,x,z){
 const y=surface(x,z)
 let dx=0,dz=0,relief=0
 for(let i=0;i<8;i++){
  const u=Math.sin(i*Math.PI/4),v=Math.cos(i*Math.PI/4)
  const rise=surface(x+.12*u,z+.12*v)-y
  relief=Math.max(relief,Math.abs(rise))
  if(!(relief<.043))return
  dx-=rise*u
  dz-=rise*v
 }
 // Run the long ridge along the contour to keep the uphill eave clear.
 return {relief,yaw:Math.atan2(dx,dz)+Math.PI/2}
}

export function seedCabins(surface,routes,seed,blocked){
 const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 const sites=[],cabins=[]
 for(const route of routes)for(const pole of route){
  const terminal=pole===route[0]||pole===route.at(-1)
  for(let i=0;i<(terminal?1500:800);i++){
   const angle=random()*Math.PI*2,d=.65+random()*2.75
   const x=pole.x+d*Math.sin(angle),z=pole.z+d*Math.cos(angle)
   const ground=survey(surface,x,z)
   if(!ground||blocked(x,z,.24))continue
   const score=ground.relief+.004*d+.005*random()
   sites.push({x,z,yaw:ground.relief<.004?angle+Math.PI:ground.yaw,score})
  }
 }
 for(const {x,z,yaw} of sites.sort((a,b)=>a.score-b.score)){
  if(cabins.some(([a,b])=>Math.hypot(a-x,b-z)<.55))continue
  cabins.push([x,z,yaw,178+cabins.length])
  if(cabins.length===9)break
 }
 return cabins
}
