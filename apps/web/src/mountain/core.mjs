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
