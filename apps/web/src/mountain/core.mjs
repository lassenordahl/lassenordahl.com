import * as T from 'three'

export const gridSize=512
// Seed 178: one shared X/Z axis, then heights and snow in row-major order.
// Every cell has a fifth vertex at its center; keep the original four faces.
export function unpack(buffer) {
  const data = new Float32Array(buffer)
  const n = gridSize, cells = (n - 1) ** 2, vertices = n*n + cells
  if (data.length !== n + 2*vertices) throw Error('Incomplete mountain')
  const axis = data.slice(0,n)
  const positions = new Float32Array(vertices*3)
  const indices = new Uint32Array(cells*12)
  function vertex(i,x,z) {
    positions[3*i] = x
    positions[3*i+1] = data[n+i]
    positions[3*i+2] = z
  }
  for(let z=0;z<n;z++) for(let x=0;x<n;x++) {
    const a=z*n+x,b=a+n
    vertex(a,axis[x],axis[z])
    if(x===n-1 || z===n-1) continue
    const cell=z*(n-1)+x,m=n*n+cell
    vertex(m,(axis[x]+axis[x+1])/2,(axis[z]+axis[z+1])/2)
    indices.set([a,b,m,b,b+1,m,b+1,a+1,m,a+1,a,m],cell*12)
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.BufferAttribute(positions,3))
  geometry.setAttribute('snow',new T.BufferAttribute(data.subarray(n+vertices),1))
  geometry.setIndex(new T.BufferAttribute(indices,1))
  return {geometry,axis}
}

// Average vertex normals over their triangle neighbours so the snow shades as
// one surface instead of a lattice of facets. The rim is pinned so streamed
// tiles still meet their neighbours; so are mogul vertices, whose bumps are
// only a few vertices wide.
export function smoothNormals(geometry,passes=2){
  const normal=geometry.attributes.normal,index=geometry.index
  if(!normal||!index)return geometry
  const n=normal.array,p=geometry.attributes.position.array,idx=index.array
  const groom=geometry.attributes.groom?.array
  const count=normal.count
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity
  for(let i=0;i<count;i++){
    const x=p[3*i],z=p[3*i+2]
    if(x<x0)x0=x;if(x>x1)x1=x;if(z<z0)z0=z;if(z>z1)z1=z
  }
  const pinned=new Uint8Array(count)
  for(let i=0;i<count;i++){
    const x=p[3*i],z=p[3*i+2]
    if(x<=x0||x>=x1||z<=z0||z>=z1)pinned[i]=1
    else if(groom&&groom[4*i+2]>0&&Math.abs(groom[4*i+3]-2)<.25)pinned[i]=1
  }
  const sum=new Float32Array(n.length)
  for(let pass=0;pass<passes;pass++){
    sum.set(n)
    for(let t=0;t<idx.length;t+=3){
      const a=3*idx[t],b=3*idx[t+1],c=3*idx[t+2]
      for(let k=0;k<3;k++){
        sum[a+k]+=.5*(n[b+k]+n[c+k])
        sum[b+k]+=.5*(n[a+k]+n[c+k])
        sum[c+k]+=.5*(n[a+k]+n[b+k])
      }
    }
    for(let i=0;i<count;i++){
      if(pinned[i])continue
      const j=3*i,l=Math.hypot(sum[j],sum[j+1],sum[j+2])||1
      n[j]=sum[j]/l;n[j+1]=sum[j+1]/l;n[j+2]=sum[j+2]/l
    }
  }
  normal.needsUpdate=true
  return geometry
}

// Snow cover per grid vertex, for a smooth per-pixel rock edge. Interpolating
// cover across the fan triangles gives the edge saw teeth one cell wide.
export const coverScale=.08
export function coverTexture(snow,nx,nz){
  const data=new Uint8Array(nx*nz)
  for(let i=0;i<nx*nz;i++)data[i]=Math.round(255*Math.min(1,Math.max(0,snow[i]/coverScale)))
  const tex=new T.DataTexture(data,nx,nz,T.RedFormat)
  tex.unpackAlignment=1
  tex.magFilter=tex.minFilter=T.NearestFilter
  tex.needsUpdate=true
  return tex
}
// The core axis is piecewise uniform; map a world coordinate to its
// fractional vertex index exactly.
export function axisIndex(axis){
  const pieces=[]
  for(let i=1;i<axis.length;i++){
    const d=axis[i]-axis[i-1]
    if(!pieces.length||Math.abs(d-pieces.at(-1).d)>1e-4)pieces.push({i:i-1,x:axis[i-1],d})
  }
  const f=v=>`(${v.toFixed(6)})`
  return `float coreIndex(float x){
    ${pieces.slice(1).map((p,k)=>`if(x<${f(p.x)})return ${f(pieces[k].i)}+(x-${f(pieces[k].x)})/${f(pieces[k].d)};`).join('\n    ')}
    return ${f(pieces.at(-1).i)}+(x-${f(pieces.at(-1).x)})/${f(pieces.at(-1).d)};
  }`
}
// Pad a grid of cover with one ring of true samples, so the smooth lookup on
// either side of a shared edge sees the same neighbours.
export function apronCover(snow,xs,zs,depthAt){
  const nx=xs.length,nz=zs.length,w=nx+2,h=nz+2
  const X=i=>i<0?2*xs[0]-xs[1]:i>=nx?2*xs[nx-1]-xs[nx-2]:xs[i]
  const Z=j=>j<0?2*zs[0]-zs[1]:j>=nz?2*zs[nz-1]-zs[nz-2]:zs[j]
  const grid=new Float32Array(w*h)
  for(let j=-1;j<=nz;j++)for(let i=-1;i<=nx;i++){
    const inside=i>=0&&j>=0&&i<nx&&j<nz
    grid[(j+1)*w+i+1]=inside?snow[j*nx+i]:depthAt(X(i),Z(j))
  }
  return {grid,w,h}
}
// Mapping for the padded grid. x: 1 for the core axis (an index offset),
// else the origin and uniform step.
export function axisMapping(values,axis){
  const inCore=values[0]>=axis[0]&&values.at(-1)<=axis.at(-1)
  const step=values[1]-values[0]
  return inCore?new T.Vector4(1,axis.indexOf(values[0])-1,0,0):new T.Vector4(0,0,values[0]-step,step)
}
// Shared edges between the core and its tiles, or between two tiles, take
// their normals from the height function itself, never from one side's
// triangles, so neighbours agree and no seam shows in the light.
// Two spans match the breadth of the smoothed interior normals.
export function rimNormal(H,x,z){
  const h=(u,v)=>{const {bed,depth}=H.layers(u,v);return bed+depth}
  let nx=0,nz=0
  for(const e of [.17,.34]){
    nx+=(h(x-e,z)-h(x+e,z))/(2*e)
    nz+=(h(x,z-e)-h(x,z+e))/(2*e)
  }
  nx/=2;nz/=2
  const l=Math.hypot(nx,1,nz)
  return [nx/l,1/l,nz/l]
}
export function rimNormals(geometry,H){
  const p=geometry.attributes.position.array,n=geometry.attributes.normal.array
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity
  for(let i=0;i<p.length;i+=3){
    x0=Math.min(x0,p[i]);x1=Math.max(x1,p[i]);z0=Math.min(z0,p[i+2]);z1=Math.max(z1,p[i+2])
  }
  for(let i=0;i<p.length;i+=3){
    const x=p[i],z=p[i+2]
    if(x>x0&&x<x1&&z>z0&&z<z1)continue
    n.set(rimNormal(H,x,z),i)
  }
  geometry.attributes.normal.needsUpdate=true
}
