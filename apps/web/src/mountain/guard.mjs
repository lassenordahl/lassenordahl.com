import * as T from 'three'
import {brush, ember, ink} from './pigment.mjs'

// Clear release faces in the packed winter core. One fall line per group;
// the wider middle row overlaps both outside rows by half a bay per end.
export const originalGuards=[[-1.64,-2.85,'timber',178],[-4.24,-.12,'steel',181]]
export function guardGroups(heightAt,onRun=()=>false,sites=originalGuards){
  const groups=[]
  for(const [x,z,material,seed] of sites){
    if(onRun(x,z,.65))continue
    const dx=heightAt(x-.25,z)-heightAt(x+.25,z)
    const dz=heightAt(x,z-.25)-heightAt(x,z+.25)
    const yaw=Math.atan2(dx,dz)
    const group=new T.Group()
    group.name=material+' avalanche defenses'
    for(let row=-1;row<=1;row++){
      const offset=row*.255
      group.add(snowGuard(heightAt,x+offset*Math.sin(yaw),z+offset*Math.cos(yaw),
        yaw*180/Math.PI,5-Math.abs(row),seed+row,material))
    }
    groups.push(group)
  }
  return groups
}

// Local metres: X follows the contour, positive Z points downhill.
export function snowGuard(heightAt,x,z,bearing,bays=3,seed=178,material='timber'){
  const steel=material==='steel'
  const scale=.03, yaw=bearing*Math.PI/180, c=Math.cos(yaw), s=Math.sin(yaw)
  const y=heightAt(x,z)
  const foot=(u,v)=>(heightAt(x+scale*(u*c+v*s),z+scale*(v*c-u*s))-y)/scale
  const random=()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
  const jitter=a=>a*(2*random()-1)
  const pick=palette=>palette[Math.floor(random()*palette.length)]
  const pos=[],rgb=[],indices=[]
  const paint=brush(jitter,pos,rgb,indices)
  const X=[1,0,0], Y=[0,1,0]
  const slate=0x24253c, snow=[0xfff8e5,0xfffdf1,0xecf1f5]
  const height=3.6, span=5.1
  function steelPanel(rail){
    for(let j=0;j<9;j++){
      const l=.29+j*.405
      paint(rail(-.06,l),rail(1.06,l),Y,.133,.115,slate,.03)
      paint(rail(-.04,l+.033,.074),rail(1.05,l+.03,.074),Y,.082,.075,pick([0x65799a,0x7c8da8,0x586b90]),.08)
      const t=random()*.4
      paint(rail(t,l+.088,.125),rail(t+.62,l+.074,.124),Y,.035,.04,0xcbddea,.64)
    }
    for(const t of [0,1]){
      const edge=t===0?-.039:1.039
      paint(rail(edge,.01),rail(edge,3.88),X,.113,.147,slate,.05)
      paint(rail(edge,.22,.109),rail(edge,3.69,.109),X,.052,.068,0x8297b3,.24)
      paint(rail(t,.29,.18),rail(1-t,3.45,.18),Y,.096,.065,0x283653,.06)
      paint(rail(t,.28,.23),rail(1-t,3.46,.23),Y,.035,.032,0x8699b3,.32)
    }
    paint(rail(-.07,3.68),rail(1.07,3.68),Y,.164,.225,0x91afd6,.05)
    paint(rail(-.06,3.76),rail(1.06,3.76),Y,.133,.234,pick(snow),.1)
    const t=random()*.45
    paint(rail(t,3.84,.09),rail(t+.56,3.78,.15),Y,.124,.16,pick(snow),.61)
  }
  function steelSupport(post,strut,ground){
    paint(post(ground-.51),post(3.98),X,.178,.175,slate,.04)
    paint(post(ground-.26,.13),post(3.89,.13),X,.113,.084,0x556784,.11)
    paint(post(.3,.202),post(3.55,.202),X,.04,.034,0xa6c0d9,.51)
    paint(strut(-.09),strut(1.1),X,.168,.18,slate,.03)
    paint(strut(-.05,.126),strut(1.06,.126),X,.118,.097,0x607695,.11)
    paint(strut(.13,.21),strut(.98,.21),X,.046,.042,0xb6cadc,.53)
    paint(strut(.11,.12),strut(.26,.12),X,.163,.145,0xd96728,.05)
    paint(strut(.14,.25),strut(.24,.25),X,.093,.055,0xffb041,.22)
    paint(post(.56),strut(.41),X,.083,.088,slate)
  }
  // Find the row elevation along the common downhill axis. Smooth the
  // offsets once so an isolated snow bump doesn't kink adjacent bays.
  const contour=Array.from({length:bays+1},(_,i)=>{
    const u=span*(i-bays/2)
    let lo=-2.4,hi=2.4
    for(let j=0;j<10;j++){
      const v=(lo+hi)/2
      if(foot(u,v)>0)lo=v
      else hi=v
    }
    return (lo+hi)/2
  })
  const posts=contour.map((offset,i)=>{
    const u=span*(i-bays/2)
    const v=((contour[i-1]??offset)+2*offset+(contour[i+1]??offset))/4
    return {u,v}
  })
  for(let i=1;i<posts.length;i++){
    const a=posts[i-1], b=posts[i]
    // The face leans out over the slope. Overlap rail ends behind each post.
    const rail=(t,l,d=0)=>[a.u+span*t,l,a.v+(b.v-a.v)*t+l*.24+d]
    if(steel){
      steelPanel(rail)
      continue
    }
    for(let j=0;j<6;j++){
      const l=.38+j*.6
      const at=(t,dy=0,d=0)=>rail(t,l+dy,d)
      paint(at(-.065),at(1.065),Y,.238,.15,pick(ink),.04)
      for(const t of [0,1]){
        if((t===0 && i===1)||(t===1 && i===bays)){
          const end=t===0?-.036:1.036
          paint(at(end,-.235),at(end,.235),X,.117,.16,0x532638,.12)
        }
      }
      paint(at(-.075,.025,.105),at(1.075,.018,.105),Y,.183,.084,pick([0x99432c,0xa34c30,0xb85a33]),.07)
      const reverse=random()<.5
      paint(at(reverse ? .98 : .02,.1,.18),at(reverse ? .16 : .9,.06+jitter(.05),.18),Y,.077,.034,pick(ember),.76)
      paint(at(.04,.09,-.13),at(.97,.05,-.14),Y,.115,.056,0xb45c38,.54)
      if(j===5){
        paint(at(-.1,.29),at(1.1,.29),Y,.185,.32,0x9ebae0,.08)
        paint(at(-.08,.39),at(1.08,.39),Y,.172,.32,pick(snow),.12)
        for(let k=0;k<6;k++){
          const t=k/6
          paint(at(t-.04,.41,.14),at(t+.23,.37+jitter(.1),.2),Y,.14,.19,pick(snow),.62)
        }
      }else if(random()<.55){
        const t=random()*.52
        paint(at(t,.218,.08),at(t+.44,.235,.09),Y,.052,.11,0xd5e3f5,.72)
      }
    }
  }
  for(const {u,v} of posts){
    const ground=foot(u,v+.28)
    const toe=v+3.25+jitter(.14), base=foot(u,toe)
    const post=(l,d=0)=>[u,l,v+.24*l+.28+d]
    const strut=(t,d=0)=>[u,base+(3.02-base)*t,toe+(v+.99-toe)*t+d]
    if(steel) steelSupport(post,strut,ground)
    else {
      paint(post(ground-.48),post(height+.31),X,.226,.214,slate,.05)
      paint(post(ground-.23,.12),post(height+.25,.12),X,.184,.155,0x70332a,.09)
      paint(post(.04,.256),post(3.55,.255),X,.104,.059,0xc06033,.38)
      paint(strut(-.09),strut(1.09),X,.226,.22,slate,.06)
      paint(strut(-.04,.14),strut(1.06,.14),X,.183,.185,0x79332a,.12)
      paint(strut(.05,.31),strut(1.01,.29),X,.123,.071,0xc26537,.3)
      paint(strut(.13,.37),strut(.79,.365),X,.048,.036,pick(ember),.68)
    }
    paint(strut(-.1,.06),strut(.17,.06),X,.285,.33,slate)
    for(const side of [-1,1]){
      const drift=(dx,dz)=>[u+dx,foot(u+dx,toe+dz)+.03,toe+dz]
      paint(drift(side*.47,-.12),drift(side*.19,.34),Y,.14,.19,0xb0c9e5,.45)
      paint(drift(side*.4,-.17),drift(side*.15,.37),Y,.165,.139,pick(snow),.62)
    }
    paint(strut(.88,.11),strut(1.04,.11),X,.264,.32,slate)
    paint(strut(.937,.47),strut(.971,.47),X,.077,.056,0xa5bad4)
    paint([u-.31,3.76,v+1.11],[u+.33,3.83,v+1.11],Y,.156,.35,0xa4bee0)
    paint([u-.33,3.88,v+1.13],[u+.32,3.92,v+1.13],Y,.136,.32,pick(snow))
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  geometry.setIndex(indices)
  const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,toneMapped:false}))
  mesh.name=steel?'Steel snow guard':'Timber snow guard'
  mesh.position.set(x,y,z)
  mesh.rotation.y=yaw
  mesh.scale.setScalar(scale)
  return mesh
}
