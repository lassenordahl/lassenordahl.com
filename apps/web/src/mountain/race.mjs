import * as T from 'three'
import {brush} from './pigment.mjs'

// Horizontal world distances, shared with the dye shader. Turn three passes
// left of the parked cat at station 3. Leave the whole runout ungated.
const start=1.24, spacing=.88, swing=.143
const count=run=>Math.max(0,1+Math.floor((run.length-2.15-start)/spacing))
const red=[0x861f39,0xe62e36,0xff6946,0xffb583]
const blue=[0x162b66,0x164ec3,0x2588ef,0x94d6ff]

export function raceCourse(heightAt,run){
  const pos=[],rgb=[],indices=[],gates=[]
  let seed=178+run.id
  const jitter=a=>a*((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2147483648-1)
  const mark=brush(jitter,pos,rgb,indices)
  for(let i=0;i<count(run);i++){
    const s=start+i*spacing, side=i%2?1:-1
    const {x,z,dx,dz}=run.at(s)
    const palette=side>0?blue:red
    const poles=[0,.033].map(offset=>{
      const u=side*(swing-.034-offset)
      const px=x+dz*u,pz=z-dx*u
      return {x:px,y:heightAt(px,pz),z:pz}
    })
    gates.push({s,side,color:side>0?'blue':'red',poles})
    for(const p of poles){
      const at=(y,d=0)=>[p.x+dx*d,p.y+y,p.z+dz*d]
      const across=[dz,0,-dx]
      mark(at(-.009),at(.064),across,.00165,.00155,palette[0],.05)
      mark(at(-.004,-.0005),at(.063,-.0005),across,.00129,.00134,palette[1],.04)
      mark(at(.047,-.0014),at(.062,-.0014),across,.00075,.00065,palette[3],.4)
      mark(at(-.003),at(.008),across,.002,.002,0x22233f)
    }
    // Double-sided cloth with a bowed hem, narrow stitched edges and
    // irregular vertical folds. Each sleeve follows its own pole's footing.
    const [a,b]=poles
    const folds=[0,2,1,1,2,1,0,1,2,1,0]
    const rows=[0,.09,.84,.93,1]
    const bow=.003+jitter(.001)
    for(let j=0;j<folds.length;j++){
      const t=j/(folds.length-1), arch=4*t*(1-t)
      const billow=arch*(bow+jitter(.0012))
      for(const [k,v] of rows.entries()){
        const d=billow*(1-.45*v)
        const n=pos.length/3
        pos.push(a.x+(b.x-a.x)*t+dx*d,
          a.y+(b.y-a.y)*t+.025+.022*v-arch*.0015+jitter(.00035),
          a.z+(b.z-a.z)*t+dz*d)
        const wash=new T.Color(palette[k===0?0:k===4?2:folds[j]])
        wash.multiplyScalar(1+jitter(.14)).toArray(rgb,pos.length-3)
        if(j&&k){
          const m=n-rows.length
          indices.push(m-1,m,n,m-1,n,n-1)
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
  mesh.userData.gates=gates
  return mesh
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
export function racePaint(runs,heightAt){
  const courses=runs.filter(run=>(run.id===0||run.id===1)&&count(run)>0).map(run=>{
    const end=start+(count(run)-1)*spacing
    const data=[end,...rolls(run,heightAt,end)].map(x=>x.toFixed(5))
    return `if(abs(track.w-${run.id}.)<.01) course=vec3(${data.join(',')});`
  })
  return `
  vec3 raceDye(vec3 snowColor,vec4 track){
    float u=track.x,s=track.y;
    float pixel=max(fwidth(u),fwidth(s));
    vec3 course=vec3(-1.);
    ${courses.join('\n')}
    if(course.x<0. || track.z<.3 || abs(u)>.29) return snowColor;
    float phase=(s-${start})*${Math.PI/spacing};
    float grain=noise2(track.xy*480.);
    float drift=.003*(noise2(track.xy*36.)-.5)+.002*(grain-.5);
    float turn=abs(u+${swing}*cos(phase)+drift);
    vec2 crest=abs(s-course.yz+.12*u*u+drift);
    float band=min(crest.x,crest.y);
    float dist=min(turn,band+.002+.025*smoothstep(.17,.27,abs(u)));
    float aa=min(.04,pixel*.65);
    float spray=1.-smoothstep(.002-aa,.011+aa,dist);
    float fade=smoothstep(.75,1.12,s)*(1.-smoothstep(course.x+.08,course.x+.61,s));
    float dye=spray*fade*smoothstep(.3,.85,track.z)*(.76+.23*grain);
    return mix(snowColor,snowColor*vec3(.008,.52,.95),dye*min(1.,.017/max(.001,pixel)));
  }`
}
