import {inIce} from './chute.mjs'
import {onRun} from './groom.mjs'
import * as T from 'three'
import {larchGeometry} from './larch.mjs'
import {stonePineGeometry} from './stone-pine.mjs'
import {spruceGeometry,spruceMaterial} from '../glade/sculpted.mjs'

// Collapse neighbouring brush marks, keeping snow and needles separate.
// Morph to the very same vertices before switching index buffers.
function detailLevels(full,resolution){
 const {position,paint,normal}=full.attributes
 const buckets=new Map(),ids=[]
 const points=[],colors=[],normals=[],indices=[]
 for(let i=0;i<position.count;i++){
  const v=new T.Vector3().fromBufferAttribute(position,i)
  const key=full.userData.cluster?.[i] ?? [paint.getX(i),...v.toArray().map(x=>Math.round(x*resolution))].join(':')
  if(!buckets.has(key))buckets.set(key,{id:buckets.size,sum:new T.Vector3(),wash:new T.Vector3(),n:new T.Vector3(),count:0})
  const b=buckets.get(key)
  ids.push(b.id)
  b.count++
  b.sum.add(v)
  b.wash.add(new T.Vector3().fromBufferAttribute(paint,i))
  b.n.add(new T.Vector3().fromBufferAttribute(normal,i))
 }
 for(const b of buckets.values()){
  points.push(...b.sum.divideScalar(b.count).toArray())
  colors.push(...b.wash.divideScalar(b.count).toArray())
  if(b.n.lengthSq()<1e-10)b.n.set(0,1,0)
  normals.push(...b.n.normalize().toArray())
 }
 delete full.userData.cluster
 const index=full.index.array
 for(let i=0;i<index.length;i+=3){
  const a=ids[index[i]],b=ids[index[i+1]],c=ids[index[i+2]]
  if(a!==b&&a!==c&&b!==c)indices.push(a,b,c)
 }
 const far=new T.BufferGeometry()
 for(const [name,data] of Object.entries({position:points,normal:normals,paint:colors})){
  const attr=new T.Float32BufferAttribute(data,3)
  far.setAttribute(name,attr)
  far.setAttribute('low_'+name,attr)
  const target=new T.BufferAttribute(new Float32Array(ids.length*3),3)
  ids.forEach((id,i)=>target.copyAt(i,attr,id))
  full.setAttribute('low_'+name,target)
 }
 far.setIndex(indices)
 return [full,far]
}

function canopy(form){
 const mat=spruceMaterial()
 if(form==='larch')mat.fragmentShader=mat.fragmentShader.replace(
  'vec3(.027,.09,.17),vec3(.055,.54,.54)','vec3(.062,.079,.145),vec3(.59,.32,.17)')
 mat.vertexShader=`
 attribute vec3 low_position,low_normal,low_paint;
 attribute vec2 exposure;
 varying float lit;
 `+mat.vertexShader.replace('wash=paint;',`
   lit=exposure.x;
   vec3 point=mix(position,low_position,exposure.y);
   vec3 axis=mix(normal,low_normal,exposure.y);
   wash=mix(paint,low_paint,exposure.y);
 `).replace('*position/', '*point/').replace('*normal;', '*axis;').replace('vec4(position,','vec4(point,')
 mat.fragmentShader='varying float lit;'+mat.fragmentShader
  .replace('vec3(-1.,.7,.18)','vec3(.90,.81,-.44)')
  .replace('gl_FragColor=vec4(color*localLight,1.);',`
   float up=smoothstep(-.45,.82,normalize(n).y);
   float foot=1.-smoothstep(.07,.33,p.y);
   vec3 sky=mix(vec3(.30,.45,.66),vec3(.61,.74,.89),up);
   vec3 cool=mix(vec3(.065,.15,.225)+.36*fir,sky,wash.x);
   vec3 day=mix(color,sky,.17+.18*foot);
   color=mix(cool,day,lit)*(.93+.07*wash.y);
   color=mix(color,mix(vec3(.42,.56,.74),vec3(.8,.86,.92),lit),.18*foot);
   gl_FragColor=vec4(color+fleck*.025,1.);
  `)
 return mat
}

// A scalloped pocket of snow follows the local tangent of the slope.
// Its outside edge tapers below the ground, not onto a camera-facing plane.
function pocket(capacity){
 const position=[],index=[],steps=14
 for(const [ring,rise] of [[0,-.03],[.072,.022],[.134,.016],[.215,-.02]]){
  const first=position.length/3
  for(let i=0;i<steps;i++){
   const a=2*Math.PI*i/steps,r=ring*(1+.15*Math.sin(3*a)+.08*Math.cos(5*a))
   position.push(r*Math.cos(a),rise+.009*Math.sin(4*a)*ring/.15,r*Math.sin(a))
   const u=first+i,v=first+(i+1)%steps
   if(first)index.push(u-steps,v,u,v-steps,v,u-steps)
  }
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(position,3))
 g.setAttribute('slope',new T.InstancedBufferAttribute(new Float32Array(capacity*3),3))
 g.setIndex(index)
 const mat=new T.ShaderMaterial({
  vertexShader:`attribute vec3 slope; varying vec4 tint;
   void main(){
    vec3 offset=mat3(instanceMatrix)*position;
    offset.y+=dot(slope.xy,offset.xz);
    float d=length(position.xz); float rim=smoothstep(.06,.16,d);
    float sun=clamp(slope.z+.06*position.x/.2,0.,1.);
    float side=dot(normalize(offset.xz+vec2(.00001)),vec2(.898,-.439));
    vec3 edge=mix(vec3(.47,.62,.82),vec3(.99,.97,.92),sun);
    tint=vec4(mix(vec3(.12,.22,.40),edge,rim*(.65+.35*side)),.74*(1.-smoothstep(.07,.208,d)));
    gl_Position=projectionMatrix*viewMatrix*vec4(instanceMatrix[3].xyz+offset,1.);
   }`,
  transparent:true,depthWrite:false,
  fragmentShader:`varying vec4 tint;void main(){gl_FragColor=tint;}`
 })
 return new T.InstancedMesh(g,mat,capacity)
}

export const treeForms={
 mature:()=>spruceGeometry(),
 young:()=>spruceGeometry(426,.58,'young'),
 wind:()=>spruceGeometry(367,.69,'wind'),
 pine:()=>stonePineGeometry(),
 larch:()=>larchGeometry(),
}

function hash(x,z,k){
 const n=Math.sin(x*87.2+z*143.7+k*19.03)*48974.31
 return n-Math.floor(n)
}

// World-space patches cross tile edges. Prefer wind-shaped crowns on exposed shoulders.
export function treeSite(x,y,z,original,yaw,light,dx,dz){
 const r=hash(x,z,178),u=hash(x,z,179),species=hash(x,z,452)
 const exposed=T.MathUtils.clamp(.41+.22*y+.25*Math.cos(2*x-z),0,1)
 const patch=Math.sin(1.54*x+Math.cos(2*z))*Math.sin(2.1*z+.6*x)
 const copse=.5+.5*Math.cos(x*2.6+Math.sin(z*2.2)+z*.5)
 const larch=.055+.20*copse*(1-exposed)+.045*light
 const pine=.075+.17*(1-copse)+.09*exposed
 let form='mature',h=.32+.105*u
 if(species<larch){
  form='larch'
  h=.265+.142*u
 }else if(species<larch+pine){
  form='pine'
  h*=.82
 }else if(r<.115+.39*exposed){
  form='wind'
  h=.235+.103*u
  yaw=-1.04+.35*(u-.5)
 }else if(r<.41+.21*exposed+.14*patch){
  form='young'
  h=.145+.105*u
 }
 h=Math.min(h,original*1.14)
 const variation=Math.sin(85*x+37*z)
 const width=form==='mature'?1.13+.20*variation:1+.11*variation
 const sink=form==='larch' ? .045 : .085+.023*variation
 return {x,y,z,h,yaw,light,dx,dz,form,width,sink}
}

export function plantCore(sites,height,excluded){
 const result=[]
 for(const [x,,z,h,yaw,light] of sites){
  if(inIce(x,z)||excluded?.(x,z,.14))continue
  const d=.12*h
  const dx=(height(x+d,z)-height(x-d,z))/(2*d)
  const dz=(height(x,z+d)-height(x,z-d))/(2*d)
  result.push(treeSite(x,height(x,z),z,h,yaw,light,dx,dz))
 }
 return result
}

export async function forest(material,scene,height,groves,excluded){
 const sites=await fetch('clear.json').then(r=>r.json())
 const core=plantCore(sites,height,excluded)
 groves.set('core',core)
 material.uniforms.roots.value=contacts(core)
 return plantBatches(scene,groves,sites.length)
}

export function plantBatches(scene,groves,capacity){
 const trees={}
 for(const [form,generate] of Object.entries(treeForms)){
  const mat=canopy(form)
  trees[form]=detailLevels(generate(),form==='pine'?19:29).map((geometry,level)=>{
   geometry.setAttribute('exposure',new T.InstancedBufferAttribute(new Float32Array(capacity*2),2))
   const mesh=new T.InstancedMesh(geometry,mat,capacity)
   mesh.name='forest/'+form+'/'+(level?'far':'near')
   return mesh
  })
 }
 const base=pocket(capacity)
 const crowns=Object.values(trees).flat()
 const batches=[...crowns,base]
 for(const batch of batches)batch.frustumCulled=false
 scene.add(...batches)
 const M=new T.Matrix4(),S=new T.Vector3(),fr=new T.Frustum(),sphere=new T.Sphere()
 return camera=>{
  camera.updateMatrixWorld()
  fr.setFromProjectionMatrix(M.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
  for(const batch of batches)batch.count=0
  for(const group of groves.values())for(const {x,y,z,h,yaw,light,dx,dz,form,width,sink} of group){
   sphere.center.set(x,y+.45*h,z);sphere.radius=.7*h
   if(!fr.intersectsSphere(sphere)||base.count>=capacity)continue
   const distance=camera.position.distanceTo(sphere.center)/h
   const blend=T.MathUtils.smoothstep(distance,10,18)
   const tree=trees[form][blend===1?1:0]
   M.makeRotationY(yaw).scale(S.setScalar(h)).setPosition(x,y,z)
   base.setMatrixAt(base.count,M)
   base.geometry.attributes.slope.setXYZ(base.count++,dx,dz,light)
   M.scale(S.set(width,1,width)).setPosition(x,y-h*sink,z)
   tree.setMatrixAt(tree.count,M)
   tree.geometry.attributes.exposure.setXY(tree.count++,light,blend)
  }
  for(const batch of batches){
   if(!batch.count)continue
   for(const attr of [batch.instanceMatrix,batch===base?base.geometry.attributes.slope:batch.geometry.attributes.exposure]){
    attr.clearUpdateRanges()
    attr.addUpdateRange(0,batch.count*attr.itemSize)
    attr.needsUpdate=true
   }
  }
 }
}

// Seed sparse stands on supported, snow-covered vertices of streamed tiles.
// Use world coordinates so revisiting a tile yields identical trees.
export function stands(g) {
 const result=[]
 const {position:p,normal:n,snow}=g.attributes
 const bounds=new T.Box3().setFromBufferAttribute(p)
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),z=p.getZ(i)
  if(g.attributes.groom?.getZ(i)>0)continue
  if(x===bounds.max.x||z===bounds.max.z||n.getY(i)<.67||snow.getX(i)<.06)continue
  const patch=Math.sin(1.3*x+.5*z)+Math.cos(.95*z-.4*x)
  if(patch<.2)continue
  const hash=Math.sin(57.17*x+98.71*z)*37211.21
  const u=hash-Math.floor(hash)
  if(u>.075)continue
  const light=.4+.55*Math.max(0,.9*n.getX(i)+.81*n.getY(i)-.44*n.getZ(i))
  result.push(treeSite(x,p.getY(i),z,.31+1.8*u,hash,Math.min(1,light),-n.getX(i)/n.getY(i),-n.getZ(i)/n.getY(i)))
 }
 return result
}

const shadowWidth={mature:.21,wind:.21,young:.16,larch:.145,pine:.245}
const saturate=x=>Math.max(0,Math.min(1,x))
function contacts(sites){
 const n=4096,step=64/n,pixels=new Uint8Array(n*n)
 for(const {x,z,h,form,dx:sx,dz:sz} of sites){
  const reach=Math.ceil(.54*h/step)
  const X=Math.floor(x/step+n/2),Z=Math.floor(z/step+n/2)
  for(let j=Z-reach;j<=Z+reach;j++)for(let i=X-reach;i<=X+reach;i++){
   const dx=(i+.5-n/2)*step-x,dz=(j+.5-n/2)*step-z
   const u=(-.898*dx+.439*dz)/h,v=Math.abs(.439*dx+.898*dz)/h
   const relief=Math.max(-.08,Math.min(.12,(sx*dx+sz*dz)/h))
   const k=2.2*u+relief
   const width=shadowWidth[form]
   const w=u>0?(form==='larch' ? .42 : .69)*saturate((width-.15*k-v)*12)*saturate((1.04-k)*7)*saturate((.5-u)*12):0
   const contact=saturate(1-Math.hypot(dx,dz)/(h*width))**.7
   pixels[j*n+i]=Math.max(pixels[j*n+i],Math.round(255*Math.max(w,contact)))
  }
 }
 const tex=new T.DataTexture(pixels,n,n,T.RedFormat)
 tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter
 tex.generateMipmaps=true;tex.needsUpdate=true
 return tex
}
