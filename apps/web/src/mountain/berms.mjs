// The windrow a snowcat leaves along each side of a groomed run: the snow its
// blade and tiller push out, lying as a low lumpy ridge just outside the
// corduroy. With the run itself cut a little into the slope (groom.mjs), it is
// what makes a piste read as a made thing set into the mountain.
//
// Built once from the runs: `profile` is the shape, the mesh draws it and
// `heightAt` gives the same shape to the skier, who rides over it.
import * as T from 'three'

const CENTRE=.05   // ridge line, outside the edge of the run (mountain units; a metre is .075)
const HALF=.085    // half its width
const HEIGHT=.03   // about 40 cm
const clamp=t=>Math.max(0,Math.min(1,t))
const ease=t=>clamp(t)**2*(3-2*clamp(t))

// Lumps along the ridge: the cat does not leave a ruled line.
function lump(s,id){
 return .78+.16*Math.sin(9.1*s+2.3*id)+.1*Math.sin(23.7*s+id)+.06*Math.sin(51*s-1.7*id)
}
// Height of the ridge `u` outside the run's edge at arc distance s. The run side is the steeper one.
export function profile(u,s,id){
 const d=u-CENTRE-.012*Math.sin(5.3*s+id)
 const t=d<0?d/(HALF*.75):d/(HALF*1.25)
 if(t<=-1||t>=1)return 0
 return HEIGHT*lump(s,id)*Math.cos(.5*Math.PI*t)**2
}

/**
 * runs: [{id, length, at(s)}]. surface(x, z): the ground. open(x, z, run): false where the ridge
 * should be left out (another run crossing, a kicker's in-run).
 * Returns {geometry, heightAt(x, z)}.
 */
export function buildBerms(runs,surface,open=()=>true){
 const pos=[],weights=[],indices=[]
 let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity
 const strips=[]
 for(const run of runs){
  const n=Math.ceil(run.length/.035)
  for(const side of [-1,1]){
   const line=[]
   for(let i=0;i<=n;i++){
    const s=i*run.length/n,p=run.at(s)
    // Across the run: +dz, -dx is one side, the other its mirror.
    const ax=side*p.dz,az=-side*p.dx
    const ex=p.x+ax*p.halfWidth,ez=p.z+az*p.halfWidth
    const w=ease((p.weight-.5)*2)*(open(ex+ax*CENTRE,ez+az*CENTRE,run)?1:0)
    line.push({s,ex,ez,ax,az,w})
   }
   // Ease the ridge in and out where it starts and stops, so it never ends in a step.
   for(let pass=0;pass<4;pass++)for(let i=1;i<line.length-1;i++)line[i].w=Math.min(line[i].w,(line[i-1].w+line[i+1].w)/2+.12)
   strips.push({run,line})
   for(const {ex,ez} of line){
    if(ex<x0)x0=ex;if(ex>x1)x1=ex;if(ez<z0)z0=ez;if(ez>z1)z1=ez
   }
  }
 }
 // --- what the skier rides: the same ridge on a grid ---
 const cell=.02,pad=.3
 x0-=pad;z0-=pad
 const nx=Number.isFinite(x0)?Math.ceil((x1+pad-x0)/cell)+1:1,nz=Number.isFinite(z0)?Math.ceil((z1+pad-z0)/cell)+1:1
 const field=new Float32Array(nx*nz)
 const ACROSS=9
 for(const {run,line} of strips){
  let rows=0
  for(let i=0;i<line.length;i++){
   const {s,ex,ez,ax,az,w}=line[i]
   if(w<=0&&(i===0||line[i-1].w<=0)&&(i===line.length-1||line[i+1].w<=0)){rows=0;continue}
   for(let k=0;k<=ACROSS;k++){
    const u=CENTRE-HALF+k*2*HALF/ACROSS
    const x=ex+ax*u,z=ez+az*u
    const lift=w*profile(u,s,run.id)
    const a=pos.length/3
    pos.push(x,surface(x,z)+lift,z)
    // Solid over the ridge, thinning to nothing at both feet and where it fades out.
    weights.push(ease(Math.min(k,ACROSS-k)/1.6)*ease(w*3))
    if(rows&&k)indices.push(a-ACROSS-2,a-1,a-ACROSS-1,a-1,a,a-ACROSS-1)
   }
   rows++
   // Finer than the mesh for the grid, so no cell in the band is missed.
   if(i<line.length-1){
    const b=line[i+1]
    for(let f=0;f<1;f+=.25)for(let u=CENTRE-HALF;u<=CENTRE+HALF;u+=.01){
     const x=ex+(b.ex-ex)*f+ax*u,z=ez+(b.ez-ez)*f+az*u
     const h=(w+(b.w-w)*f)*profile(u,s+(b.s-s)*f,run.id)
     const k=Math.round((z-z0)/cell)*nx+Math.round((x-x0)/cell)
     if(h>field[k])field[k]=h
    }
   }
  }
 }
 function heightAt(x,z){
  const u=(x-x0)/cell,v=(z-z0)/cell
  if(!(u>=0&&v>=0&&u<nx-1&&v<nz-1))return 0
  const i=u|0,j=v|0,fu=u-i,fv=v-j,k=j*nx+i
  const a=field[k]+(field[k+1]-field[k])*fu,b=field[k+nx]+(field[k+nx+1]-field[k+nx])*fu
  return a+(b-a)*fv
 }
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 geometry.setAttribute('weight',new T.Float32BufferAttribute(weights,1))
 geometry.setIndex(indices)
 geometry.computeVertexNormals()
 return {geometry,heightAt,field,nx,nz,x0,z0,cell}
}

/**
 * The ridge as a height map for the ground shader, which lights it exactly as it lights the
 * snow a ski throws up (world.mjs): the windrow is then part of the snow, not a thing lying on it.
 * frame maps mountain xz to uv; info is (one texel in u, in v, full-scale height, cell size).
 */
export function bermTexture({field,nx,nz,x0,z0,cell}){
 const top=HEIGHT*1.15,data=new Uint8Array(nx*nz)
 for(let i=0;i<data.length;i++)data[i]=Math.round(255*Math.min(1,field[i]/top))
 const texture=new T.DataTexture(data,nx,nz,T.RedFormat)
 texture.unpackAlignment=1
 texture.magFilter=texture.minFilter=T.LinearFilter
 texture.needsUpdate=true
 return {texture,frame:new T.Vector4(x0-cell/2,z0-cell/2,1/(nx*cell),1/(nz*cell)),info:new T.Vector4(1/nx,1/nz,top,cell)}
}

// Snow lit as the ground is (world.mjs), with the mountain's own cast shadows,
// so the ridge belongs to the slope it lies on.
export function bermMesh(geometry,{horizon,horizonFrame}){
 const material=new T.ShaderMaterial({
  transparent:true,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
  uniforms:{horizon,horizonFrame},
  vertexShader:`attribute float weight;varying float tie;varying vec3 n,p;
  void main(){tie=weight;n=normal;p=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying float tie;varying vec3 n,p;uniform sampler2D horizon;uniform vec2 horizonFrame;
  float hash(vec2 a){return fract(sin(dot(a,vec2(37.51,71.17)))*4567.89);}
  float noise2(vec2 v){vec2 i=floor(v),u=smoothstep(0.,1.,fract(v));return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);}
  void main(){
   vec3 Ld=normalize(vec3(.90,.81,-.44));
   vec3 G=normalize(n);
   if(G.y<0.)G=-G;
   // The ridge is only knee high, so its two faces are lit as if it stood taller: a sunlit side
   // and a blue one, which is what makes it read as a bank of snow from ski distance.
   vec3 N=normalize(vec3(G.x*2.6,G.y,G.z*2.6));
   vec2 hq=(p.xz-horizonFrame.x)/(horizonFrame.y-horizonFrame.x);
   float shadow=texture2D(horizon,hq).r*(1.-smoothstep(.45,.5,max(abs(hq.x-.5),abs(hq.y-.5))));
   // Pushed snow lies in soft clods a hand or two across, not in grains: broad, low-contrast tone only.
   float clod=noise2(p.xz*34.)-.5,roll=noise2(p.xz*11.+7.)-.5;
   float bright=smoothstep(-.36,.83,dot(N,Ld)+.1*clod)*(1.-.86*shadow);
   vec3 shade=mix(vec3(.24,.36,.56),vec3(.61,.73,.88),.31+.69*N.y);
   vec3 base=mix(shade,vec3(1.022,.993,.931),bright)+.012*roll;
   // The crest catches a little more light than the piste beside it.
   base=mix(base,min(base*1.04+.01,vec3(1.04,1.03,1.01)),smoothstep(.6,1.,tie)*bright);
   float fleck=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5;
   // A clean, soft foot on both sides: no speckled edge.
   gl_FragColor=vec4(base+.012*fleck,smoothstep(.0,.55,tie));
  }`
 })
 const mesh=new T.Mesh(geometry,material)
 mesh.name='berms'
 return mesh
}
