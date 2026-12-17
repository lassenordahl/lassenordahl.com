import test from 'node:test'
import assert from 'node:assert/strict'
import {BufferAttribute,PlaneGeometry} from 'three'
import {shapeMoguls} from '../src/mountain/moguls.mjs'

const run={id:2,length:2.52,at:s=>({x:0,z:s,weight:1})}
const base=(x,z)=>-.48*z
function piste(){
  const mesh=new PlaneGeometry(1.2,3,14,36).rotateX(-Math.PI/2).translate(0,0,1.26)
  const p=mesh.attributes.position
  const g=new BufferAttribute(new Float32Array(p.count*4),4)
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),z=p.getZ(i)
    p.setY(i,base(x,z))
    g.setXYZW(i,x,z,1,Math.abs(x)<.49?2:1)
  }
  mesh.setAttribute('groom',g)
  mesh.computeVertexNormals()
  return mesh
}

test('flat, cliff and non-mogul runs retain their original geometry',()=>{
  const mesh=piste(),original=mesh.index
  for(const grade of [0,1.4]){
    const surface=(x,z)=>-grade*z
    assert.equal(shapeMoguls(mesh,[run],surface),surface)
  }
  assert.equal(shapeMoguls(mesh,[{...run,id:1}],base),base)
  assert.equal(mesh.index,original)
})

test('managed field has connected troughs, varying crests and quiet margins',()=>{
  const mesh=piste(),surface=shapeMoguls(mesh,[run],base)
  const relief=(x,z)=>(surface(x*.03,z*.03)-base(x*.03,z*.03))/.03
  for(let z=15;z<70;z++){
    let lanes=0,low=false
    for(let x=-7;x<=7;x+=.1){
      const y=relief(x,z)
      if(y<-.07&&!low)lanes++
      low=y<-.07
    }
    assert(lanes>=3,`${lanes} troughs at ${z}m`)
  }
  const peaks=[]
  for(let z=15;z<70;z+=.1){
    const y=relief(0,z)
    if(y>.2&&y>relief(0,z-.1)&&y>=relief(0,z+.1))peaks.push(y)
  }
  assert(peaks.length>=8)
  assert(Math.max(...peaks)-Math.min(...peaks)>.08)
  for(const sign of [-1,1])for(let i=0;i<80;i++){
    assert(Math.abs(relief(sign*11.5,i))<.001)
    assert(Math.abs(relief(i/5-8,42+sign*42))<.003)
  }
  assert.equal(surface(3,4),base(3,4))
})

test('refinement keeps shared edges, vertex attributes and height queries aligned',()=>{
  const mesh=piste(),surface=shapeMoguls(mesh,[run],base)
  const p=mesh.attributes.position,idx=mesh.index.array
  for(const a of Object.values(mesh.attributes))assert.equal(a.count,p.count)
  const edges=new Map()
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i],b=idx[i+1],c=idx[i+2]
    for(const [u,v] of [[a,b],[b,c],[c,a]]){
      const key=Math.min(u,v)*p.count+Math.max(u,v)
      edges.set(key,(edges.get(key)||0)+1)
    }
    if(i%111===0){
      const center=k=>(p.getComponent(a,k)+p.getComponent(b,k)+p.getComponent(c,k))/3
      assert(Math.abs(surface(center(0),center(2))-center(1))<1e-6)
    }
  }
  assert.equal([...edges.values()].filter(n=>n===1).length,2*(14+36))
  assert([...edges.values()].every(n=>n<=2))
})
