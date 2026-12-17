import {inIce} from './chute.mjs'
import {onRun} from './groom.mjs'
import * as T from 'three'
import {spruceGeometry,spruceMaterial} from '../glade/sculpted.mjs'
export async function forest(r,scene,height,stands,runs=[]){
 const sites=await fetch('clear.json').then(r=>r.json())
 for(const site of sites)site[1]=height(site[0],site[2])
 stands.set("core",sites.filter(([x,,z])=>!inIce(x,z)&&!onRun(runs,x,z,.13)))
 const mat=spruceMaterial()
 mat.fragmentShader=mat.fragmentShader.replace('vec3(-1.,.7,.18)','vec3(.90,.81,-.44)')
 const tree=new T.InstancedMesh(spruceGeometry(),mat,sites.length)
 tree.geometry.setAttribute("sky",new T.InstancedBufferAttribute(new Float32Array(sites.map(s=>s[5])),1))
 mat.vertexShader="attribute float sky; varying float lit;"+mat.vertexShader.replace("wash=paint;","lit=sky;wash=paint;")
 mat.fragmentShader="varying float lit;"+mat.fragmentShader.replace("gl_FragColor=vec4(color*localLight,1.);",`vec3 shade=color*vec3(.44,.53,.67)+vec3(.065,.085,.125); vec3 bright=color*vec3(.96,.91,.84)+vec3(.043,.054,.075); color=mix(shade,bright,lit); gl_FragColor=vec4(color,1.);`)
 tree.frustumCulled=false
 const atlas=new T.WebGLRenderTarget(192,384,{samples:4,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter})
 const cam=new T.OrthographicCamera(-.25,.25,.5,-.5,.01,10)
 cam.position.set(-3,1.22,-1.25);cam.lookAt(0,.5,0)
 tree.setMatrixAt(0,new T.Matrix4())
 tree.geometry.attributes.sky.setX(0,1)
 tree.count=1
 r.setRenderTarget(atlas)
 r.render(tree,cam)
 r.setRenderTarget(null)
 const quad=new T.PlaneGeometry(.5,1)
 quad.translate(0,.5,0)
 const shade=new T.InstancedBufferAttribute(new Float32Array(sites.length),1)
 quad.setAttribute('lit',shade)
 const far=new T.InstancedMesh(quad,new T.ShaderMaterial({
  uniforms:{atlas:{value:atlas.texture}},alphaToCoverage:true,side:T.DoubleSide,
  vertexShader:`attribute float lit;varying float sun;varying vec2 v;
  void main(){sun=lit;v=uv;vec3 base=instanceMatrix[3].xyz;
  vec3 right=normalize(cross(vec3(0.,1.,0.),cameraPosition-base));
  vec3 p=base+(right*position.x+vec3(0.,position.y,0.))*instanceMatrix[0].x;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
  fragmentShader:`uniform sampler2D atlas;varying float sun;varying vec2 v;
  void main(){vec4 c=texture2D(atlas,v); if(c.a<.055)discard;
  vec3 col=c.rgb/max(c.a,.26);
  gl_FragColor=vec4(mix(col*vec3(.46,.56,.74)+vec3(.045,.06,.084),col,sun),min(1.,c.a*1.3));}`
 }),sites.length)
 far.frustumCulled=false
 scene.add(tree,far)
 const M=new T.Matrix4(),S=new T.Vector3(),fr=new T.Frustum(),sphere=new T.Sphere()
 return camera=>{
  camera.updateMatrixWorld()
  fr.setFromProjectionMatrix(M.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
  tree.count=far.count=0
  for(const group of stands.values())for(const [x,y,z,h,yaw,light] of group){
   sphere.center.set(x,y+.45*h,z);sphere.radius=.62*h
   if(!fr.intersectsSphere(sphere))continue
   const useMesh=camera.position.distanceTo(sphere.center)<6.5
   const batch=useMesh?tree:far
   if(batch.count>=sites.length)continue
   const slot=batch.count++
   batch.setMatrixAt(slot,M.makeRotationY(useMesh?yaw:0).scale(S.setScalar(h)).setPosition(x,y-.055*h,z))
   batch.geometry.attributes[useMesh?'sky':'lit'].setX(slot,light)
  }
  tree.instanceMatrix.needsUpdate=far.instanceMatrix.needsUpdate=true
  shade.needsUpdate=tree.geometry.attributes.sky.needsUpdate=true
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
  result.push([x,p.getY(i),z,.31+1.8*u,hash,Math.min(1,light)])
 }
 return result
}
