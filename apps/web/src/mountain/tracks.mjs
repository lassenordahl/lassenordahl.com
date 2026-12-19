// Animal tracks in the forest snow.
//
// Each trail is one animal going from tree to tree. From ski distance a trail
// is a fine stitched line through the woods; up close each print is a small
// blue dent with a lit far edge. Hares leave a bound (two long hind prints
// ahead of two small front ones), foxes a single neat line, deer paired
// slots with a drag between them.
import * as T from 'three'

const UP=.0014 // prints sit just proud of the snow they are pressed into
const SIZE=1.7 // prints are drawn larger than life, so a trail still reads from ski distance

/**
 * @param surface (x, z) -> ground height
 * @param trees   [{x, z, h}] the forest
 * @param blocked (x, z, pad) -> true where there should be no tracks (pistes, lakes, buildings)
 */
export function animalTracks(surface,trees,blocked,seed=178){
 let s=(seed^0x7a11)>>>0
 const rand=()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296)
 const pos=[],uv=[],shade=[],index=[]
 // Trees by 2-unit cell, to find the next one to head for.
 const cells=new Map(),key=(x,z)=>Math.floor(x/2)*4096+Math.floor(z/2)
 for(const t of trees){
  const k=key(t.x,t.z)
  if(!cells.has(k))cells.set(k,[])
  cells.get(k).push(t)
 }
 function nextTree(x,z,hx,hz){
  let best=null,score=-Infinity
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)for(const t of cells.get(key(x+2*i,z+2*j))??[]){
   const dx=t.x-x,dz=t.z-z,d=Math.hypot(dx,dz)
   if(d<.5||d>3.2)continue
   // Mostly onward, with some wandering.
   const v=(dx*hx+dz*hz)/d+.9*rand()-.12*d
   if(v>score){score=v;best=t}
  }
  return best
 }
 // One print: a quad lying on the slope, long axis along (fx, fz).
 function print(x,z,fx,fz,length,width,depth){
  const y=surface(x,z),e=.02
  const gx=(surface(x+e,z)-surface(x-e,z))/(2*e),gz=(surface(x,z+e)-surface(x,z-e))/(2*e)
  const base=pos.length/3
  length*=SIZE;width*=SIZE
  for(const [a,b] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
   const ox=fx*a*length-fz*b*width,oz=fz*a*length+fx*b*width
   pos.push(x+ox,y+gx*ox+gz*oz+UP,z+oz)
   // In the quad's own frame, where the sun comes from: the far wall of a dent is the lit one.
   uv.push(a,b)
   shade.push(.9*ox-.44*oz<0?1:0,depth)
  }
  index.push(base,base+1,base+2,base,base+2,base+3)
 }
 const starts=trees.filter(t=>Math.hypot(t.x,t.z)<24)
 const trails=Math.min(95,Math.floor(starts.length/22))
 for(let n=0;n<trails;n++){
  const from=starts[Math.floor(rand()*starts.length)]
  const kind=rand()<.5?'hare':rand()<.6?'fox':'deer'
  let x=from.x+.08,z=from.z+.05,a=rand()*6.283,hx=Math.cos(a),hz=Math.sin(a)
  let target=nextTree(x,z,hx,hz),beat=0
  const stride=kind==='hare'?.095:kind==='fox'?.034:.05
  const steps=Math.floor((4+rand()*7)/stride)
  for(let i=0;i<steps&&target;i++){
   // Steer for a point beside the tree, not its trunk.
   const tx=target.x+.09*hz-x,tz=target.z-.09*hx-z,td=Math.hypot(tx,tz)
   if(td<.16){target=nextTree(x,z,hx,hz);continue}
   const turn=.22
   hx+=turn*(tx/td-hx)+.05*(rand()-.5);hz+=turn*(tz/td-hz)+.05*(rand()-.5)
   // Nothing walks dead straight: a slow weave either side of the line.
   const weave=.09*Math.sin(i*stride*8+n)
   ;[hx,hz]=[hx-weave*hz,hz+weave*hx]
   const hl=Math.hypot(hx,hz);hx/=hl;hz/=hl
   x+=hx*stride;z+=hz*stride
   if(blocked(x,z,.06))break
   const lx=-hz,lz=hx
   // The furrow the animal leaves between prints: faint, but it carries the line from far off.
   print(x-hx*stride*.5,z-hz*stride*.5,hx,hz,stride*.42,kind==='fox'?.0028:.0052,.3)
   if(kind==='hare'){
    // Hind feet land ahead, side by side; front feet behind, one after the other.
    print(x+lx*.007,z+lz*.007,hx,hz,.0085,.0034,.9)
    print(x-lx*.007,z-lz*.007,hx,hz,.0085,.0034,.9)
    print(x-hx*.02+lx*.002,z-hz*.02+lz*.002,hx,hz,.0036,.003,.7)
    print(x-hx*.03-lx*.002,z-hz*.03-lz*.002,hx,hz,.0036,.003,.7)
   }else if(kind==='fox'){
    const w=(beat++%2?1:-1)*.0012
    print(x+lx*w,z+lz*w,hx,hz,.0042,.0034,.8)
   }else{
    const w=(beat++%2?1:-1)*.0065
    print(x+lx*w,z+lz*w,hx,hz,.0062,.0036,1)
    print(x+lx*w-hx*.012,z+lz*w-hz*.012,hx,hz,.009,.0016,.45) // the hoof drags out of deep snow
   }
  }
 }
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 geometry.setAttribute('shade',new T.Float32BufferAttribute(shade,2))
 geometry.setIndex(index)
 const mesh=new T.Mesh(geometry,new T.ShaderMaterial({
  vertexShader:`attribute vec2 shade;varying vec2 st,sh;void main(){st=uv;sh=shade;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec2 st,sh;
  void main(){
   float r=length(st);
   float dent=1.-smoothstep(.45,1.,r);
   // Blue shadow in the hole, a thin bright lip on the wall facing the sun.
   float lip=smoothstep(.55,.8,r)*(1.-smoothstep(.8,1.,r))*sh.x;
   vec3 color=mix(vec3(.27,.4,.66),vec3(1.02,1.,.95),lip);
   gl_FragColor=vec4(color,max(dent*.8*sh.y,lip*.6*sh.y));
  }`,
  transparent:true,depthWrite:false,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-3,
 }))
 mesh.name='Animal tracks'
 mesh.renderOrder=-1
 mesh.frustumCulled=false
 mesh.userData.prints=index.length/6
 return mesh
}
