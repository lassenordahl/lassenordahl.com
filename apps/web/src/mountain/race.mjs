import * as T from 'three'
import {brush} from './pigment.mjs'

// Horizontal world distances, shared with the dye shader. Leave the whole
// runout ungated; the snowcat parks there.
const start=1.24
// Two courses. Giant slalom: panels 11.7 m apart down the hill. Slalom: single
// poles 9.3 m apart, set for what a slalom ski carves when it is rolled from
// edge to edge about every half second (9 to 10 m a turn, 1.3 to 1.7 m either
// side of the line; an all-mountain ski at that rhythm swings half as far).
// The turning pole stands .85 m off the line, so a carved arc takes the feet
// round the outside of it with the body leaning across its foot.
const COURSE={gs:{spacing:.88,pole:.104},slalom:{spacing:.7,pole:.125,turn:.064,gate:.3}}
/** Which course a race piste carries: giant slalom on the first, slalom on the second. */
export const courseKind=run=>run.id===1?'slalom':'gs'
const count=run=>Math.max(0,1+Math.floor((run.length-2.15-start)/COURSE[courseKind(run)].spacing))
// The dye ladder is the racing corridor. Giant slalom fills half the piste: its
// two rails are a quarter of the run's width either side of the line, and the
// line swings so the outer rail reaches the groomed edge at every turn. In
// slalom the rails run through the turning pole and the outside pole.
function layout(run){
  const kind=courseKind(run),{spacing,turn,gate}=COURSE[kind]
  let narrow=Infinity
  for(let s=start;s<=start+Math.max(0,count(run)-1)*spacing+.01;s+=.04)
    narrow=Math.min(narrow,run.at(s).halfWidth)
  if(kind==='slalom'){
    const ladder=Math.min(gate,narrow-.03-turn)/2
    return {kind,spacing,ladder,swing:turn+ladder,inset:0}
  }
  const ladder=narrow/2
  return {kind,spacing,ladder,swing:narrow-ladder-.045,inset:.02}
}
const red=[0x861f39,0xe62e36,0xff6946,0xffb583]
const blue=[0x162b66,0x164ec3,0x2588ef,0x94d6ff]

// A gate is two panels standing just inside the ladder's rails: the turning
// panel on the inner rail, the outside panel on the outer one.
// A slalom gate is two bare poles, the turning pole and the outside pole.
const panel=.05, cloth=[.054,.097]
// Key light, as in world.mjs; shadows fall away from it.
const sun=new T.Vector3(.9,.81,-.44).normalize()

function castOnSnow(heightAt,x,y,z){
  // March back along the sun ray until it meets the snow.
  let t=0
  for(let i=0;i<400;i++){
    const px=x-sun.x*t,py=y-sun.y*t,pz=z-sun.z*t
    if(py<=heightAt(px,pz))return [px,pz]
    t+=.004
  }
  return [x-sun.x*t,z-sun.z*t]
}

export function raceCourse(heightAt,run){
  const pos=[],rgb=[],indices=[],gates=[]
  // What folds: every pole's foot, and for each vertex the pole (or the two
  // poles, for cloth) it hangs from. gates.mjs turns the poles about their feet.
  const feet=[],bindA=[],bindB=[],bindT=[]
  const bound=(a,b=a,t=0)=>{while(bindA.length<pos.length/3){bindA.push(a);bindB.push(b);bindT.push(t)}}
  let seed=178+run.id
  const jitter=a=>a*((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2147483648-1)
  const mark=brush(jitter,pos,rgb,indices)
  const {kind,spacing,swing,ladder,inset}=layout(run)
  const pole=COURSE[kind].pole
  for(let i=0;i<count(run);i++){
    const s=start+i*spacing, side=i%2?1:-1
    const {x,z,dx,dz}=run.at(s)
    const palette=side>0?blue:red
    const foot=u=>{
      const px=x+dz*u,pz=z-dx*u
      return {x:px,y:heightAt(px,pz),z:pz}
    }
    // Turning panel first, each panel listed from the line outward.
    const inner=swing-ladder+inset,outer=swing+ladder-inset
    const panels=(kind==='slalom'?[[inner],[outer]]:[[inner,inner-panel],[outer-panel,outer]])
      .map(pair=>pair.map(u=>foot(side*u)))
    const poles=panels.flat()
    const shadows=panels.map(pair=>({
      poles:pair.map(p=>[[p.x,p.z],castOnSnow(heightAt,p.x,p.y+pole,p.z)]),
      cloth:pair.length>1?pair.flatMap(p=>cloth.map(h=>castOnSnow(heightAt,p.x,p.y+h,p.z))):[]
    }))
    gates.push({s,side,kind,color:side>0?'blue':'red',poles,panels,shadows})
    const across=[dz,0,-dx]
    for(const [k,pair] of panels.entries())for(const p of pair){
      p.index=feet.length
      feet.push({x:p.x,y:p.y,z:p.z,h:pole,kind,gate:i,panel:k,turning:k===0,side,mates:pair})
    }
    for(const p of poles){
      // Sunk a little into the snow, with a dark collar where it is drilled in.
      const at=(y,d=0)=>[p.x+dx*d,p.y+y,p.z+dz*d]
      mark(at(-.014),at(pole),across,.0024,.0023,palette[0],.05)
      mark(at(-.008,-.0007),at(pole-.001,-.0007),across,.0019,.0019,palette[1],.04)
      mark(at(pole-.024,-.002),at(pole-.002,-.002),across,.0011,.001,palette[3],.4)
      bound(p.index)
      // The collar stays in the snow when the pole goes over.
      mark(at(-.006),at(.006),across,.0034,.0034,0x22233f)
      bound(-1)
    }
    // Double-sided cloth with a bowed hem, narrow stitched edges and
    // irregular vertical folds. Each sleeve follows its own pole's footing.
    for(const [a,b] of kind==='slalom'?[]:panels){
      const folds=[0,2,1,1,2,1,0,1,2,1,0]
      const rows=[0,.07,.86,.94,1]
      const bow=.005+jitter(.0015)
      for(let j=0;j<folds.length;j++){
        const t=j/(folds.length-1), arch=4*t*(1-t)
        const billow=arch*(bow+jitter(.002))
        for(const [k,v] of rows.entries()){
          const d=billow*(1-.45*v)
          const n=pos.length/3
          pos.push(a.x+(b.x-a.x)*t+dx*d,
            a.y+(b.y-a.y)*t+cloth[0]+(cloth[1]-cloth[0])*v-arch*.0025+jitter(.0005),
            a.z+(b.z-a.z)*t+dz*d)
          const wash=new T.Color(palette[k===0?0:k===4?2:folds[j]])
          wash.multiplyScalar(1+jitter(.14)).toArray(rgb,pos.length-3)
          bound(a.index,b.index,t)
          if(j&&k){
            const m=n-rows.length
            indices.push(m-1,m,n,m-1,n,n-1)
          }
        }
      }
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  geometry.setIndex(indices)
  const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,toneMapped:false}))
  mesh.name='Race gates '+run.id
  for(const f of feet)f.mates=f.mates.map(p=>p.index)
  mesh.userData.gates=gates
  mesh.userData.kind=kind
  mesh.userData.spacing=spacing
  mesh.userData.swing=swing
  mesh.userData.ladder=ladder
  mesh.userData.fold={feet,a:Int16Array.from(bindA),b:Int16Array.from(bindB),t:Float32Array.from(bindT),rest:Float32Array.from(pos)}
  return mesh
}

// Gate shadows and drilled collars, rasterised once onto the snow. The tree
// contact map is suppressed on the packed piste, so gates keep their own.
export function gateShadows(courses){
  const gates=courses.flatMap(c=>c.userData.gates)
  const res=200
  const corners=gates.flatMap(g=>g.shadows.flatMap(s=>[...s.poles.flat(),...s.cloth]))
  if(!corners.length){
    const tex=new T.DataTexture(new Uint8Array(1),1,1,T.RedFormat)
    tex.needsUpdate=true
    return {texture:tex,frame:new T.Vector4(0,0,0,0)}
  }
  const x0=Math.min(...corners.map(c=>c[0]))-.05,z0=Math.min(...corners.map(c=>c[1]))-.05
  const w=Math.ceil((Math.max(...corners.map(c=>c[0]))+.05-x0)*res)
  const h=Math.ceil((Math.max(...corners.map(c=>c[1]))+.05-z0)*res)
  const pixels=new Uint8Array(w*h)
  const put=(i,j,v)=>{
    if(i<0||j<0||i>=w||j>=h||v<=0)return
    const k=j*w+i
    pixels[k]=Math.max(pixels[k],Math.round(255*Math.min(1,v)))
  }
  const smooth=(e0,e1,v)=>{const t=Math.max(0,Math.min(1,(v-e0)/(e1-e0)));return t*t*(3-2*t)}
  function box(xs,zs,pad,fn){
    const i0=Math.floor((Math.min(...xs)-pad-x0)*res),i1=Math.ceil((Math.max(...xs)+pad-x0)*res)
    const j0=Math.floor((Math.min(...zs)-pad-z0)*res),j1=Math.ceil((Math.max(...zs)+pad-z0)*res)
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++)put(i,j,fn(x0+(i+.5)/res,z0+(j+.5)/res))
  }
  function segment([ax,az],[bx,bz],width,strength){
    const ex=bx-ax,ez=bz-az,len=ex*ex+ez*ez||1
    box([ax,bx],[az,bz],width+.008,(px,pz)=>{
      const t=Math.max(0,Math.min(1,((px-ax)*ex+(pz-az)*ez)/len))
      const d=Math.hypot(px-ax-t*ex,pz-az-t*ez)
      // The penumbra widens toward the tip of the shadow.
      const soft=.0015+.004*t
      return strength*(1-smooth(width-soft,width+soft,d))*(1-.3*t)
    })
  }
  function quad(q,strength){
    const area=q.reduce((a,c,k)=>{const n=q[(k+1)%4];return a+c[0]*n[1]-n[0]*c[1]},0)
    const wind=Math.sign(area)||1
    box(q.map(c=>c[0]),q.map(c=>c[1]),.01,(px,pz)=>{
      let d=-Infinity
      for(let k=0;k<4;k++){
        const [ax,az]=q[k],[bx,bz]=q[(k+1)%4]
        const ex=bx-ax,ez=bz-az,l=Math.hypot(ex,ez)||1
        d=Math.max(d,wind*((px-ax)*ez-(pz-az)*ex)/l)
      }
      return strength*(1-smooth(-.003,.004,d))
    })
  }
  for(const g of gates)for(const s of g.shadows){
    for(const [base,tip] of s.poles){
      segment(base,tip,.0022,.6)
      segment(base,base,.0062,.7)
    }
    // Near pole low, near pole high, far pole high, far pole low.
    if(s.cloth.length<4)continue
    const [a0,a1,b0,b1]=s.cloth
    quad([a0,a1,b1,b0],.48)
  }
  const tex=new T.DataTexture(pixels,w,h,T.RedFormat)
  tex.unpackAlignment=1
  tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter
  tex.generateMipmaps=true;tex.needsUpdate=true
  return {texture:tex,frame:new T.Vector4(x0,z0,w/res,h/res)}
}

// Find the two strongest separated convex rolls for transverse spray marks.
function rolls(run,heightAt,end){
  const elevation=s=>{
    const {x,z}=run.at(s)
    return heightAt(x,z)
  }
  const candidates=[]
  for(let s=start;s<end;s+=.08){
    const drop=2*elevation(s)-elevation(s-.18)-elevation(s+.18)
    if(drop>.006)candidates.push({s,drop})
  }
  candidates.sort((a,b)=>b.drop-a.drop)
  const first=candidates[0]?.s??-1
  return [first,candidates.find(p=>Math.abs(p.s-first)>1.3)?.s??-1]
}

// Inject after noise2; paint the existing snow fragments, not a decal mesh.
// Dye goes down from a backpack wand swept side to side while the sprayer
// side-slips: short rungs across the line, heavier where the wand turns.
export function racePaint(runs,heightAt){
  const courses=runs.filter(run=>(run.id===0||run.id===1)&&count(run)>0).map(run=>{
    const {swing,ladder,spacing}=layout(run)
    const end=start+(count(run)-1)*spacing
    const data=[end,...rolls(run,heightAt,end)].map(x=>x.toFixed(5))
    return `if(abs(track.w-${run.id}.)<.01){course=vec3(${data.join(',')});swing=${swing.toFixed(5)};ladder=${ladder.toFixed(5)};rhythm=${(Math.PI/spacing).toFixed(6)};}`
  })
  return `
  // One person with a hand sprayer: a stroke is a few tens of centimetres
  // wide next to a .05 gate panel, misted at its edges and speckled inside.
  float spray(float d,float width,float pixel,vec2 grain){
    float core=1.-smoothstep(width*.35,width+pixel,d);
    float halo=.35*(1.-smoothstep(width,width*3.+pixel,d));
    float speck=.55+.45*noise2(grain*900.)*noise2(grain*260.+3.);
    return max(core,halo)*speck;
  }
  float sprayLadder(float across,float along,float pixel,float seed,float W){
    // Rungs are occasional: a few lazy sweeps between long rails.
    float P=1.6*W;
    float lod=smoothstep(.004,.012,pixel);
    float k0=floor(along/P);
    float rungs=0.;
    for(int n=-1;n<=1;n++){
      float k=k0+float(n);
      float a=hash(vec2(k,seed)),b=hash(vec2(seed,k+3.1)),c=hash(vec2(k+7.7,seed*1.3));
      if(c<.35)continue;
      float tilt=.35*(a-.5);
      float bow=.06*W*(b-.5)*(across*across)/(W*W);
      float centre=(k+.5+.5*(b-.5))*P+tilt*across+bow;
      // Each sweep starts and stops on the rails, often a touch past them.
      float wobble=.006*(noise2(vec2(along*5.,(across<0.?-1.:1.)+seed))-.5);
      float reach=W-wobble+.004+.008*a;
      float ends=1.-smoothstep(reach-.002,reach+.003,abs(across));
      rungs=max(rungs,spray(abs(along-centre),.0045,pixel,vec2(along,across+k))*ends*(.5+.4*b));
    }
    float side=across<0.?-1.:1.;
    float wobble=.006*(noise2(vec2(along*5.,side+seed))-.5)+.002*(noise2(vec2(along*31.,side*3.))-.5);
    float rail=spray(abs(abs(across)-W+wobble),.0055,pixel,vec2(along,across))
      *(.55+.45*noise2(vec2(along*9.,side*5.+seed)));
    float near=max(rungs,rail);
    float far=(1.-smoothstep(.0,.02+pixel,abs(abs(across)-W)))*.35;
    return mix(near,far,lod);
  }
  vec3 raceDye(vec3 snowColor,vec4 track){
    float u=track.x,s=track.y;
    float pixel=max(fwidth(u),fwidth(s));
    vec3 course=vec3(-1.);
    float swing=0.,ladder=0.,rhythm=0.;
    ${courses.join('\n')}
    if(course.x<0. || track.z<.3 || abs(u)>swing+ladder+.08) return snowColor;
    float phase=(s-${start})*rhythm;
    float grain=noise2(track.xy*480.);
    float drift=.003*(noise2(track.xy*36.)-.5)+.002*(grain-.5);
    float du=u+swing*cos(phase)+drift;
    float slope=swing*rhythm*sin(phase);
    float norm=sqrt(1.+slope*slope);
    float line=sprayLadder(du/norm,s+slope*du/norm,pixel,track.w*13.+1.,ladder);
    float edge=1.-smoothstep(swing+ladder-.05,swing+ladder+.03,abs(u));
    float crest=0.;
    for(int i=0;i<2;i++){
      float c=i==0?course.y:course.z;
      if(c<0.)continue;
      crest=max(crest,sprayLadder(s-c+.12*u*u+drift,u,pixel,float(i)*5.+track.w*3.+2.,.3*ladder)*edge);
    }
    float fade=smoothstep(.75,1.12,s)*(1.-smoothstep(course.x+.08,course.x+.61,s));
    float dye=max(line,crest)*fade*smoothstep(.3,.85,track.z)*(.72+.28*grain);
    return mix(snowColor,snowColor*vec3(.3,.64,.98),dye*.55);
  }`
}
