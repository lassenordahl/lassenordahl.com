import {BufferAttribute} from 'three'

const metre=.03, fieldMetres=84, length=fieldMetres*metre
function ease(t){
  t=Math.min(1,Math.max(0,t))
  return t*t*(3-2*t)
}

// Prefer a sustained fall line to a steep pitch separated by flat shelves.
function chooseStart(run,surface){
  const step=length/14
  let best=Infinity,start
  const heights=[]
  for(let i=0;i*step<=run.length;i++){
    const {x,z,weight}=run.at(i*step)
    heights.push(weight>.95?surface(x,z):NaN)
    if(i<14)continue
    let score=0
    for(let j=i-14;j<i;j++){
      const grade=(heights[j]-heights[j+1])/step
      if(!(grade>.12&&grade<.95)){score=Infinity;break}
      score+=(grade-.48)**2
    }
    if(score<best){best=score;start=(i-14)*step}
  }
  return start
}

// Metres down and across the piste. Swing the troughs from side to side
// between successive turns, with a longer uphill shoulder than downhill face.
function relief(d,x){
  const ends=ease((Math.min(d,fieldMetres-d)-1.5+.8*Math.sin(.93*x))/12)
  const sides=ease((10-Math.abs(x)+.45*Math.sin(.38*d))/3)
  if(!ends||!sides)return 0
  const phase=Math.PI*(d+.52*Math.sin(.42*x+.21*d)+.36*Math.sin(.67*d-.3*x))/3.65
  const lane=x+.82*ends*Math.cos(phase)+.36*Math.sin(.29*d+.47*x)
  const ridge=Math.cos(2*Math.PI*lane/3.9)
  const row=Math.cos(2*phase-.32*Math.cos(2*phase))
  const height=.31+.044*Math.sin(1.1*x+.5*d)+.03*Math.cos(.87*d-.6*x)
  return metre*ends*sides*height*(ridge+(.55+.36*ridge)*row)
}

// Split only edges with both ends in the field. A triangle straddling
// its boundary shares the same midpoint chain as the refined side.
function refine(mesh,inside){
  const n=inside.length,src=mesh.index.array
  const edges=new Map(),parents=[],patch=[]
  let count=0
  function mid(a,b){
    const key=Math.min(a,b)*2**24+Math.max(a,b)
    if(edges.has(key))return edges.get(key)
    const i=n+parents.length/2
    parents.push(a,b)
    edges.set(key,i)
    return i
  }
  function split(a,b,c,depth,edgeOnly){
    if(!depth){patch.push(a,b,c);return}
    const ab=mid(a,b)
    if(edgeOnly){
      split(a,ab,c,depth-1,true);split(ab,b,c,depth-1,true)
      return
    }
    const bc=mid(b,c),ca=mid(c,a)
    split(a,ab,ca,depth-1);split(ab,b,bc,depth-1)
    split(ca,bc,c,depth-1);split(ab,bc,ca,depth-1)
  }
  for(let i=0;i<src.length;i+=3){
    const a=src[i],b=src[i+1],c=src[i+2]
    if(inside[a]&&inside[b])split(a,b,c,3,!inside[c])
    else if(inside[b]&&inside[c])split(b,c,a,3,true)
    else if(inside[c]&&inside[a])split(c,a,b,3,true)
    else {src[count++]=a;src[count++]=b;src[count++]=c}
  }
  const result=new Uint32Array(count+patch.length)
  result.set(src.subarray(0,count))
  result.set(patch,count)
  mesh.setIndex(new BufferAttribute(result,1))
  for(const [name,{array,itemSize:k,normalized}] of Object.entries(mesh.attributes)){
    const data=new array.constructor((n+parents.length/2)*k)
    data.set(array)
    for(let i=0,j=n*k;i<parents.length;i+=2){
      const a=k*parents[i],b=k*parents[i+1]
      for(let t=0;t<k;t++)data[j++]=(data[a+t]+data[b+t])*.5
    }
    mesh.setAttribute(name,new BufferAttribute(data,k,normalized))
  }
  return count
}

// Bin the new triangles only; queries elsewhere retain the carved surface.
function patchSampler(mesh,first,surface){
  const p=mesh.attributes.position.array,idx=mesh.index.array,bins=new Map()
  const cell=x=>Math.floor(x/.055)
  for(let i=first;i<idx.length;i+=3){
    const a=3*idx[i],b=3*idx[i+1],c=3*idx[i+2]
    const x0=cell(Math.min(p[a],p[b],p[c])),x1=cell(Math.max(p[a],p[b],p[c]))
    const z0=cell(Math.min(p[a+2],p[b+2],p[c+2])),z1=cell(Math.max(p[a+2],p[b+2],p[c+2]))
    for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++){
      const key=x+4096*z
      if(!bins.has(key))bins.set(key,[])
      bins.get(key).push(i)
    }
  }
  return (x,z)=>{
    const bin=bins.get(cell(x)+4096*cell(z))
    if(bin)for(const i of bin){
      const a=3*idx[i],b=3*idx[i+1],c=3*idx[i+2]
      const bx=p[b]-p[a],bz=p[b+2]-p[a+2],cx=p[c]-p[a],cz=p[c+2]-p[a+2]
      const dx=x-p[a],dz=z-p[a+2],det=bx*cz-bz*cx
      const u=(dx*cz-dz*cx)/det,v=(bx*dz-bz*dx)/det
      if(u>=-1e-7&&v>=-1e-7&&u+v<=1.0000001)return (1-u-v)*p[a+1]+u*p[b+1]+v*p[c+1]
    }
    return surface(x,z)
  }
}

export function shapeMoguls(mesh,runs,surface){
  const run=runs.find(r=>r.id===2)
  if(!run)return surface
  const start=chooseStart(run,surface)
  if(start===undefined)return surface
  mesh.userData.moguls=run.at(start+length/2)
  const {groom,normal}=mesh.attributes
  const inside=new Uint8Array(groom.count)
  for(let i=0;i<inside.length;i++){
    const d=groom.getY(i)-start
    inside[i]=groom.getW(i)===run.id&&Math.abs(groom.getX(i))<.44&&d>-.14&&d<length+.14
  }
  const first=refine(mesh,inside)
  const {position:p,groom:g}=mesh.attributes
  for(let i=0;i<p.count;i++){
    if(i<inside.length&&!inside[i])continue
    const dy=relief((g.getY(i)-start)/metre,g.getX(i)/metre)
    p.setY(i,p.getY(i)+dy*ease((g.getZ(i)-.5)*2))
  }
  mesh.computeVertexNormals()
  const normals=mesh.attributes.normal
  for(let i=0;i<inside.length;i++)if(!inside[i])normals.copyAt(i,normal,i)
  return patchSampler(mesh,first,surface)
}
