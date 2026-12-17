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
