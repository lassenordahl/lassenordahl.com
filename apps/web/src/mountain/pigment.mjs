import * as T from 'three'

// One unit in the sketch is a tenth of a world unit.
export function cabin(heightAt, x, z, yaw, seed=178) {
  const group = new T.Group()
  const rand = () => (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
  const jitter = a => (2*rand()-1)*a
  const choose = a => a[Math.floor(rand()*a.length)]
  const roofSeed=seed
  const w=.61+jitter(.04), d=.93+jitter(.06), h=.78+jitter(.04)
  const pitch=.55+jitter(.04), ridge=h+w*pitch
  // Width, length, wall height, gable rise, timber wash.
  const type=((roofSeed-178)%9+9)%9
  const [sx,sz,sy,rise,wash]=[
    [1,1,1,1,0xffffff],
    [.86,.68,1.06,1.83,0xf4b189],
    [.79,1.03,.9,.74,0xf1cfaa],
    [.9,.83,1.25,1.26,0xe9a28a],
    [1.17,.72,.93,1.1,0xffe49d],
    [.77,.82,1.02,1.38,0xbda6ad],
    [.76,.8,1.24,1.76,0xe6c6a0],
    [.77,.77,1.12,1.13,0xe9bc96],
    [.92,.84,1.34,1.14,0xedb597]
  ][type]
  const material = new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,toneMapped:false})
  let pos=[], rgb=[], indices=[]
  function layer(name) {
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
    g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
    g.setIndex(indices)
    const mesh=new T.Mesh(g,material)
    mesh.name=name
    mesh.castShadow=true
    group.add(mesh)
    pos=[];rgb=[];indices=[];mark=makeBrush()
  }

  // Centre the paired gables before sampling ground or emitting strokes.
  const shift=type===7?w:0
  function makeBrush(){
    return brush(jitter,pos,rgb,indices,point=>{
      const top=Math.max(0,point.y-h)
      pos.push((point.x+shift)*sx,(point.y-top)*sy+top*rise,point.z*sz)
    })
  }
  let mark=makeBrush()
  const Z=[0,0,1], X=[1,0,0], Y=[0,1,0]
  const c=Math.cos(yaw),s=Math.sin(yaw)
  const y=heightAt(x,z)
  const foot=([u,,v])=>10*(heightAt(x+.1*(c*(u+shift)*sx+s*v*sz),z+.1*(c*v*sz-s*(u+shift)*sx))-y)/sy
  for(const k of [-1,1]) for(const front of [false,true]){
    const at=(u,t,p=0)=>front?[u,t,k*(d+p)]:[k*(w+p),t,u]
    const span=front?w:d, across=front?X:Z
    const top=u=>front?ridge-Math.abs(u)*pitch:h
    // Broad horizontal loads overlap, leaving only a few upright ink marks.
    for(let i=0;i<6;i++){
      const t=-.18+i*(type===0?.18:.14)
      const a=-span-.05, b=span+.05
      mark(at(a,t),at(b,t+jitter(.04)),Y,.22,.076,choose([0xb85933,0xc06537,0xb25532]),.03)
    }
    if(front){
      for(let i=0;i<4;i++){
        const a=span*(1-i*.22)*(type===0?1:.82)
        mark(at(-a,h+i*.081),at(a,h+i*.081),Y,.115,.055,0x893e30)
      }
    }
    const center=jitter(span*.25)
    for(const j of [-1,1]){
      const a=center+jitter(.12), b=j*(span-.025)
      mark(at(a,.23,.068),at(b,.28+jitter(.09),.067),Y,.29,.064,choose(ember),.48)
      mark(at(a,.36,.108),at(b,.35+jitter(.08),.098),Y,.145,.028,choose(ember),.76)
      mark(at(b,.105,.106),at(a,.2,.12),Y,.084,.017,choose(ember),.73)
    }
    mark(at(-span,h-.11,.064),at(span,h-.13,.07),Y,.15,.085,0x79352a,.16)
    const posts=front?[center]:[-span,center,span]
    for(const u of posts){
      mark(at(u,foot(at(u,0))-.18,.095),at(u+jitter(.034),top(u),.088),across,.079,.084,choose(ink),.14)
    }
  }
  const veranda=type===2||type===4||type===6
  const overhang=type===4?.55:.36
  if(veranda){
    for(const k of [-1,1]){
      const u=k*(w-.06), v=d+overhang
      mark([u,foot([u,0,v])-.15,v],[u,h+.04,v],X,.063,.077,0x52212a)
      mark([u,.05,d],[u,.05,v+.07],X,.1,.08,0x914226)
    }
    for(let i=0;i<4;i++){
      const v=d+.09+overhang*i/3
      mark([-w,.05,v],[w,.05,v],Z,.114,.045,choose(ember))
    }
    mark([0,-.08,d+.1],[0,h-.1,d+.1],X,.164,.08,0x552530)
  }
  if(type!==0){
    const stain=new T.Color(wash)
    for(let i=0;i<rgb.length;i+=3){
      rgb[i]*=stain.r;rgb[i+1]*=stain.g;rgb[i+2]*=stain.b
    }
  }
  layer('Cedar')
  seed=roofSeed
  const r=w+.18, l=d+.16
  const roofFirst=group.children.length
  paintRoof((...args)=>mark(...args),rand,r,l,ridge,h,pitch,.9*c+.44*s,()=>layer('Eave ink'))
  layer('Snow')
  if(veranda){
    for(const mesh of group.children.slice(roofFirst)){
      const p=mesh.geometry.attributes.position
      for(let i=0;i<p.count;i++){
        const v=p.getZ(i)
        p.setZ(i,v+overhang*.5*(sz+v/l))
      }
    }
  }
  if(type===3||type===5){
    // Cross-gable: carry a second set of strokes through the main wall.
    const end=type===3?-1.47:-1.83
    const center=type===3?.24:-.31
    const half=type===3?.39:.56
    const peak=type===3?.92:1.04
    for(const k of [-1,1]){
      const v=center+k*(half-.1)
      for(let i=0;i<5;i++){
        const t=-.11+.166*i
        mark([end+.13,t,v],[-w+.1,t,v],Y,.17,.079,choose(ember))
      }
      mark([end+.12,-.19,v],[end+.12,.66,v],Z,.068,.08,choose(ink))
      for(let i=0;i<6;i++){
        const u=i/5, a=center+k*half*u, b=peak-u*.32
        mark([end,b,a],[-.24,b,a],Y,.081,.096,choose(ink))
        mark([end-.02,b+.096,a],[-.14,b+.096,a],[0,-.32,k*half],.103,.075,
          choose(k>0?[0x87a7d4,0xabc3e3,0x96b3dc]:[0xfffce8,0xfff6da,0xf5eed8]))
      }
      mark([end,peak,center],[end,peak-.34,center+k*half],Y,.054,.063,0x492131)
    }
    for(let i=0;i<7;i++){
      const t=-.13+i*.144, a=(half-.064)*Math.min(1,(peak-t)/.31)
      mark([end+.13,t,center-a],[end+.13,t,center+a],Y,.14,.08,choose([0xb95c38,0xcf7746]))
    }
    mark([end+.066,-.09,center],[end+.066,.53,center],Z,.126,.083,0x622633)
    layer('Cross gable')
  }
  if(type===1||type===2||type===6){
    const u=type===6?.32:-.24, v=type===1?.31:-.54
    const top=ridge+(type===6?.21:.31)
    for(const offset of [-.052,.052]){
      mark([u+offset,h,v],[u+offset,top,v],Z,.118,.078,choose(ink))
    }
    mark([u-.17,top-.05,v],[u+.17,top-.05,v],Z,.156,.059,0x4d2c38)
    mark([u-.15,top+.012,v],[u+.14,top+.012,v],Z,.136,.05,0xf5f4e9)
    layer('Flue')
  }
  if(type===7){
    // A shorter log bay shares the long wall but has its own ridge and valley.
    const offset=-2*w, depth=d*.68, wall=h-.12
    for(const k of [-1,1]){
      for(let i=0;i<6;i++){
        const t=-.19+i*.14
        mark([offset-w,t,k*depth],[offset+w,t,k*depth],Y,.17,.09,choose(ember))
        if(k<0)mark([offset-w,t,-depth],[offset-w,t,depth],Y,.17,.09,0xad5430)
      }
      for(let i=0;i<4;i++){
        const a=w*(1-i*.23)
        mark([offset-a,wall+i*.08,k*depth],[offset+a,wall+i*.08,k*depth],Y,.12,.08,0x843628)
      }
      for(const u of [offset-w,offset+w]){
        const base=[u,0,k*depth]
        mark([u,foot(base)-.16,k*depth],[u,wall,k*depth],X,.076,.09,choose(ink))
      }
    }
    mark([offset,-.12,depth+.075],[offset,wall-.06,depth+.075],X,.17,.064,0x6b2c21)
    layer('Log bay')
    const translate=([u,t,v])=>[offset+u,t,v]
    paintRoof((a,b,...args)=>mark(translate(a),translate(b),...args),
      rand,r,depth+.14,ridge-.12,wall,pitch,.9*c+.44*s)
    layer('Second ridge')
  }
  if(type===8){
    // Open timber arcade with a lower shed roof wrapping the entrance.
    const outer=w+.51, end=d+.43
    for(const [u,v] of [[-outer,-d],[-outer,0],[-outer,end],[0,end],[w,end]]){
      const t=.51
      mark([u,foot([u,0,v])-.16,v],[u,t,v],X,.067,.074,choose(ink))
      mark([u,t-.24,v],[u+(u<0?.22:-.22),t,v],Y,.045,.05,0x8e4227)
    }
    const sideSnow=.9*c+.44*s<0?[0xfff8de,0xfffcea]:[0x94b2dc,0xa9c3e9]
    const frontSnow=.9*s-.44*c>0?[0xfff8de,0xfffcea]:[0x94b2dc,0xa9c3e9]
    const cap=([x,t,z])=>[x,t+.067,z]
    for(let i=0;i<6;i++){
      const t=i/5, u=w-.07+t*.64, v=d-.07+t*.58, y=.61-.17*t
      const a=[-u,y,-d-.13], b=[-u,y,v], e=[w+.12,y,v]
      mark(a,b,X,.112,.058,choose(ink))
      mark(b,e,Z,.108,.058,choose(ink))
      mark(cap(a),cap(b),X,.113,.059,choose(sideSnow))
      mark(cap(b),cap(e),Z,.116,.056,choose(frontSnow))
    }
    mark([-w+.06,.69,d-.07],[-outer-.11,.51,end+.12],[1,0,1],.125,.077,0xe3ebf7)
    for(let i=0;i<18;i++){
      const t=rand(), v=jitter(d), u=jitter(w)
      mark([-w,.7,v],[-w-.48*t,.72-.15*t,v+.11],Z,.109,.05,choose(sideSnow),.7)
      mark([u,.7,d],[u+.06,.72-.15*t,d+.48*t],X,.101,.05,choose(frontSnow),.72)
    }
    layer('Covered arcade')
  }
  group.position.set(x,y,z)
  group.rotation.y=yaw
  group.scale.setScalar(.1)
  return group
}

export function brush(jitter, pos, rgb, indices, append=p=>pos.push(p.x,p.y,p.z)){
  const V=(...v)=>new T.Vector3(...v)
  // A loaded brush flattens under pressure, then splits and lifts at its tip.
  return function mark(a,b,across,width,depth,ink,taper=.18) {
    const start=V(...a), end=V(...b), axis=end.clone().sub(start).normalize()
    const up=axis.clone().cross(V(...across)).normalize()
    const side=up.clone().cross(axis)
    const bend=jitter(width*.22), skew=jitter(.06)
    const pigment=new T.Color(ink)
    const N=7
    let prev
    for(const t of [0,.09,.34,.66,.9,1]) {
      const first=pos.length/3
      const pressure=t===0||t===1 ? 0 : t===.09 ? .94 : t===.9 ? 1-taper : 1
      const count=pressure ? N : 1
      for(let i=0;i<count;i++) {
        const angle=i*Math.PI*2/N+.27*t
        const u=Math.cos(angle)*pressure
        const v=Math.sin(angle)*pressure
        const point=start.clone().lerp(end,t+u*skew)
          .addScaledVector(side,width*u*(1+jitter(.12))+bend*4*t*(1-t))
          .addScaledVector(up,depth*v*(1+jitter(.2)))

        append(point)
        const value=.94+jitter(.09)+.085*u
        rgb.push(pigment.r*value,pigment.g*value,pigment.b*value)
        if(prev!==undefined && count===N){
          const j=(i+1)%N
          if(first-prev===1) indices.push(prev,first+i,first+j)
          else indices.push(prev+i,first+i,first+j,prev+i,first+j,prev+j)
        }
      }
      if(!pressure && prev!==undefined) for(let i=0;i<N;i++) indices.push(prev+i,first,prev+(i+1)%N)
      prev=first
    }
  }

}
export const ember=[0xd37943,0xde8148,0xd98b50,0xca6940,0xda7943]
export const ink=[0x441f32,0x5a2424,0x632220,0x381b2e]

export function paintRoof(mark,rand,r,l,ridge,h,pitch,sun,finishInk=()=>{}){
  const jitter=a=>(2*rand()-1)*a
  const choose=a=>a[Math.floor(rand()*a.length)]
  const Z=[0,0,1], X=[1,0,0], Y=[0,1,0]
  for(const k of [-1,1]){
    for(let i=0;i<5;i++){
      const u=k*r*(i+.5)/5, t=ridge-Math.abs(u)*pitch
      mark([u,t,-l],[u,t,l],[k,-pitch,0],.173,.074,choose(ink))
    }
    mark([k*r,h-.1,-l],[k*r,h-.1,l],Y,.095,.069,0x411d2b)
    for(const j of [-1,1]){
      mark([0,ridge,j*l],[k*(r+.045),h-.12,j*l],Y,.092,.071,choose(ink))
      mark([0,ridge-.06,j*(l+.035)],[k*r,h-.15,j*(l+.035)],Y,.038,.04,0x892f1c,.78)
    }
  }
  finishInk()
  for(const k of [-1,1]){
    const lit=k*sun>0
    const palette=lit?[0xfff7d9,0xfffbea,0xf5f0d9,0xfff9df]:[0x91aedc,0xadc4e4,0x8ba8d9,0xb7cce7]
    const bank=(u,v,p)=>[k*u,ridge-u*pitch+p,v]
    for(let i=0;i<7;i++){
      const u=r*(i+.42)/7
      mark(bank(u,-l-.02,.096),bank(u,l+.02,.096),[k,-pitch,0],.138,.089,choose(palette),.09)
    }
    for(const j of [-1,1]) {
      mark(bank(-.035,j*(l-.037),.091),bank(r+.045,j*(l-.06),.098),Z,.117,.077,choose(palette),.39)
      mark(bank(.12,j*(l+.025),.065),bank(r+.01,j*(l+.012),.055),Z,.049,.051,lit?0xe0e3e9:0x8ca9d5,.5)
    }
    for(let i=0;i<27;i++){
      const v=jitter(l*.93), u=.08+rand()*.56
      mark(bank(u-.115,v,.16),bank(u+.17,v+jitter(.09),.158),Z,.048+rand()*.078,.036,choose(palette),.74)
    }
    for(let i=0;i<10;i++){
      const v=l*(i/5-.92)
      mark(bank(r-.09,v-.17,.09),bank(r+.012,v+.21,.077),[k,-pitch,0],.076,.061,lit?0xd5deea:0x7696ca,.67)
    }
  }
  mark([0,ridge+.12,-l],[0,ridge+.12,l],X,.093,.081,0xfff8e5,.48)

}
