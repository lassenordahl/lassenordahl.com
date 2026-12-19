import * as T from 'three'
import {brush} from './pigment.mjs'

const metre=.03

// Local +Z points downhill. Fit the rigid chassis across both track centres;
// only the belts and implements follow the smaller changes in snow height.
export function snowcat(heightAt,runs){
  // Parked on the ungated runout, clear of the race corridor.
  const {x,z,dx,dz,halfWidth}=runs[0].at((runs[0].length??4.1)-1.1)
  const offset=halfWidth-.14
  const origin=new T.Vector3(x+dz*offset,0,z-dx*offset)
  origin.y=heightAt(origin.x,origin.z)
  function tangent(u,v){
    const a=metre*u,b=metre*v
    const rise=heightAt(origin.x+a,origin.z+b)-heightAt(origin.x-a,origin.z-b)
    return new T.Vector3(2*a,rise,2*b).normalize()
  }
  const forward=tangent(2*dx,2*dz)
  const up=forward.clone().cross(tangent(1.4*dz,-1.4*dx)).normalize()
  const right=up.clone().cross(forward)
  const basis=new T.Matrix4().makeBasis(right,up,forward)
  function foot(u,v){
    const p=new T.Vector3(u,0,v).applyMatrix4(basis).multiplyScalar(metre).add(origin)
    // Project vertical relief onto the chassis normal, not world Y.
    return (heightAt(p.x,p.z)-p.y)*up.y/metre
  }

  const pos=[],rgb=[],idx=[]
  let seed=178
  const jitter=a=>a*((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2147483648-1)
  const mark=brush(jitter,pos,rgb,idx)
  const X=[1,0,0],Y=[0,1,0],Z=[0,0,1]
  const ink=0x202138,steel=0x495675,ice=0xabcbe0,white=0xfff9e7
  const red=0xda3025,sun=0xff693a,shade=0x872337
  function panel(a,b,c,d,color){
    const i=pos.length/3, pigment=new T.Color(color)
    for(const p of [a,b,c,d]){
      pos.push(...p)
      const wash=1+jitter(.15)
      rgb.push(pigment.r*wash,pigment.g*wash,pigment.b*wash)
    }
    idx.push(i,i+1,i+2,i,i+2,i+3)
  }

  for(const k of [-1,1]){
    // Wrap two continuous dark belts around the raised idlers.
    const section=(v,lift)=>{
      const edge=u=>[k*u,foot(k*u,v)+lift,v]
      return [edge(.79),edge(2.09)]
    }
    let prev=section(-2.34,.56)
    for(let i=-8;i<=9;i++){
      const v=i*.26, next=section(v,i===9?.56:Math.abs(i)===8?.12:-.065)
      panel(...prev,next[1],next[0],ink)
      for(const j of [0,1]){
        const cap=p=>[p[0],.77,p[2]]
        panel(prev[j],next[j],cap(next[j]),cap(prev[j]),ink)
      }
      prev=next
      if(i===9)break
      mark([k*.7,.82,v],[k*2.2,.82,v],Z,.145,.085,i%3?steel:0x647699,.06)
      mark([k*2.1,next[1][1],v],[k*2.1,.8,v],Z,.048,.035,steel)
    }
    for(const v of [-2.34,2.34]){
      panel(...section(v,.56),[k*2.09,.77,v],[k*.79,.77,v],ink)
    }
    panel([k*.79,.76,-2.34],[k*2.09,.76,-2.34],[k*2.09,.76,2.34],[k*.79,.76,2.34],ink)
    mark([k*2.02,.89,-2.2],[k*2.04,.9,1.95],X,.074,.06,ice,.56)
    mark([k*.7,.8,-2.65],[k*.7,.79,2.64],Y,.36,.31,ink)

    // Hitch, hydraulic arms and rear comb.
    for(const j of [-1,1]){
      mark([k*.6,.64,j*1.9],[k*1.23,.48,j*3.56],Y,.12,.103,steel)
      mark([k*.52,.99,j*2],[k*.92,.72,j*3.13],Y,.067,.075,ice)
    }
    const comb=u=>[k*u,foot(k*u,-3.82)+.19,-3.82]
    mark(comb(-.32),comb(3.2),Z,.57,.25,ink,.07)
    mark([-k*.36,.46,-3.66],[k*3.21,.46,-3.66],Z,.4,.19,red,.09)
    mark([0,.6,-3.61],[k*2.99,.62,-3.69],Z,.13,.06,sun,.5)
    for(let i=0;i<11;i++){
      const u=k*(i+.5)*.26
      mark([u,.29,-3.99],[u,foot(u,-4.41),-4.41],X,.097,.065,steel)
    }

    // Curved blade with swept wings, a steel cutting edge and picked-up snow.
    for(const [a,b] of [[0,1.94],[1.94,2.88]]){
      const lip=(u,h,d)=>[k*u,foot(k*u,3.5)+h,3.5+Math.max(0,u-1.94)*.51+d]
      panel(lip(a,-.04,.22),lip(b,-.04,.22),lip(b,.63,0),lip(a,.63,0),0x394d6d)
      panel(lip(a,.63,0),lip(b,.63,0),lip(b,1.26,.19),lip(a,1.26,.19),0x526e90)
      mark(lip(a-.12,.07,.23),lip(b+.12,.07,.23),Y,.122,.096,ink)
      mark(lip(a-.12,1.24,.19),lip(b+.12,1.24,.19),Y,.107,.12,red)
      mark(lip(a,.16,.26),lip(b,.22,.2),Y,.093,.088,white,.71)
      mark(lip(b,0,.18),lip(b,1.29,.17),X,.063,.087,ink)
      mark(lip(a,.85,.08),lip(b,1.05,.15),Y,.058,.038,0x799abb,.86)
    }
  }

  // Sloped windscreen and wraparound glazing between vermilion coachwork.
  const ring=(w,y,back,front)=>[[-w,y,back],[w,y,back],[w,y,front],[-w,y,front]]
  const sill=ring(1.13,.84,-.48,2.31),belt=ring(1.27,1.52,-.44,2.38)
  const roof=ring(1.13,2.73,-.23,1.98)
  for(let i=0;i<4;i++){
    const j=(i+1)%4
    panel(sill[i],sill[j],belt[j],belt[i],i===3?shade:red)
    panel(belt[i],belt[j],roof[j],roof[i],i===1?0x315375:0x23354e)
    mark(belt[i],roof[i],X,.097,.085,ink)
    mark(belt[i],belt[j],Y,.08,.08,shade)
    mark(roof[i],roof[j],Y,.15,.145,ink)
  }
  panel(...roof,red)
  for(const k of [-1,1]){
    mark([-k*.21,2.76,.81],[k*1.38,2.79,.81],Z,1.29,.11,red,.04)
    mark([k*.11,2.88,.19],[k*1.2,2.89,.33],Z,.23,.057,sun,.55)
    mark([k*1.27,1.57,.71],[k*1.14,2.72,.7],Z,.054,.07,ink)
    mark([k*1.26,1.92,.92],[k*1.16,2.59,1.88],Y,.123,.05,ice,.69)
    mark([k*.19,1.82,2.3],[k*1.08,2.49,2.09],Y,.163,.038,0x6294ab,.72)
    mark([k*.65,1.23,2.39],[k*1.13,1.29,2.39],Y,.105,.086,0xffefae)
    mark([k*.79,2.75,1.54],[k*.79,3.08,1.54],X,.104,.1,0xffb029)
    mark([k*1.24,1.24,-.39],[k*1.29,1.32,2.29],Y,.066,.066,sun,.64)
    mark([k*.67,1.03,.04],[k*.67,1.03,-2.53],X,.63,.25,shade)
    mark([k*.59,1.21,.1],[k*.59,1.17,-2.45],X,.63,.17,red)
  }
  mark([0,1.46,2.42],[0,2.71,2],X,.055,.047,ink)
  for(let i=0;i<6;i++)mark([-.71,1.4,-.71-i*.22],[.71,1.4,-.71-i*.22],Z,.081,.073,ink)

  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  geometry.setIndex(idx)
  const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,toneMapped:false}))
  mesh.name='Snowcat'
  mesh.position.copy(origin)
  mesh.setRotationFromMatrix(basis)
  mesh.scale.setScalar(metre)
  return mesh
}
