// Within the original patch use its nonuniform vertex spacing on both axes.
// The first row of every outer strip therefore shares all its boundary vertices.
const strips=15, width=4, subdivisions=24
export function axisStrip(axis,k) {
  if(k>=0 && k<strips){
    const start=i=>Math.round((axis.length-1)*i/strips)
    return axis.slice(start(k),start(k+1)+1)
  }
  const low=k<0,edge=low?axis[0]:axis.at(-1)
  return Float32Array.from({length:subdivisions+1},(_,i)=>
    edge+width*((low?k:k-strips)+i/subdivisions))
}

export function tilesNear(axis,x,z,radius){
  const stripsNear=value=>{
    const result=[]
    const lo=Math.min(0,Math.floor((value-radius-axis[0])/width))
    const hi=Math.max(strips-1,strips+Math.floor((value+radius-axis.at(-1))/width))
    const test=i=>{
      const a=axisStrip(axis,i)
      const d=Math.max(0,a[0]-value,value-a.at(-1))
      if(d<radius)result.push([i,d])
    }
    if(value-radius<axis[0])for(let i=lo;i<=Math.min(-1,Math.floor((value+radius-axis[0])/width));i++)test(i)
    for(let i=0;i<strips;i++)test(i)
    if(value+radius>axis.at(-1))for(let i=Math.max(strips,strips+Math.floor((value-radius-axis.at(-1))/width));i<=hi;i++)test(i)
    return result
  }
  const result=[],zs=stripsNear(z)
  for(const [i,dx] of stripsNear(x))for(const [j,dz] of zs){
    if(i>=0&&i<strips&&j>=0&&j<strips)continue
    const distance=Math.hypot(dx,dz)
    if(distance<radius)result.push({i,j,key:i+':'+j,distance})
  }
  return result.sort((a,b)=>a.distance-b.distance)
}

export function generate(H,xs,zs){
  const n=xs.length,size=n*zs.length
  const positions=new Float32Array(size*3),snow=new Float32Array(size)
  const indices=new Uint16Array(6*(n-1)*(zs.length-1))
  let k=0
  for(let j=0;j<zs.length;j++)for(let i=0;i<n;i++){
    const x=xs[i],z=zs[j],a=j*n+i
    const {bed,depth}=H.layers(x,z)
    positions.set([x,bed+depth,z],a*3)
    snow[a]=depth
    if(i&&j){
      indices.set([a-n-1,a-1,a-n,a-1,a,a-n],k)
      k+=6
    }
  }
  return {positions,snow,indices}
}
