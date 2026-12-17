import * as T from 'three'

// Pinus cembra: low forks, rising secondary leaders and blunt terminal fans.
export function stonePineGeometry(seed = 178, snow = .8) {
  const rand = () => (seed = (Math.imul(seed,1664525)+1013904223) >>> 0) / 4294967296
  const positions = [], paint = [], indices = []
  const {sin, cos, PI} = Math
  snow = T.MathUtils.clamp(snow, 0, 1)
  const v = (x,y,z) => new T.Vector3(x,y,z)
  const out = (a,r,h) => v(cos(a)*r,h,sin(a)*r)
  const lean = out(6.28*rand(),.026+.018*rand(),0)
  const stem = y => v(.009*sin(10*y),y,0).addScaledVector(lean,y*y)

  function brush(base, tip, radius, value, kind, curve=0) {
    const axis = tip.clone().sub(base).normalize()
    const side = v(-axis.z,0,axis.x)
    if(side.lengthSq()<1e-8) side.set(0,0,1)
    side.normalize()
    const up = side.clone().cross(axis)
    const cap = kind==='snow', wood = kind==='wood'
    const widths = wood ? [0,1,.82,.48,0] : cap ? [0,.78,1,.93,.61,0] : [0,.77,1,.68,0]
    const sides = cap ? 9 : 6
    const phase = 6*rand()
    let last
    for(let k=0;k<widths.length;k++) {
      const t = k/(widths.length-1), start = positions.length/3
      const p = base.clone().lerp(tip,t)
      p.y += curve*4*t*(1-t)
      for(let i=0;i<(widths[k]?sides:1);i++) {
        const a = 2*PI*i/sides+.32*t
        const grain = sin(phase+i*23+t*11)
        const r = radius*widths[k]*(1+.13*grain)
        const q = p.clone().addScaledVector(side,cos(a)*r)
          .addScaledVector(up,sin(a)*r*(cap ? .78 : 1))
        positions.push(q.x,q.y,q.z)
        paint.push(cap?1:0,value*(cap ? .95+.06*t : .55+.43*t)+.036*grain,Math.max(q.y,0)**2)
      }
      if(k) for(let i=0;i<sides;i++) {
        const j=(i+1)%sides
        if(k===1) indices.push(last,start+i,start+j)
        else if(!widths[k]) indices.push(last+i,start,last+j)
        else indices.push(last+i,start+i,start+j,last+i,start+j,last+j)
      }
      last=start
    }
  }
  function fan(p,a,size,load) {
    for(const side of [-1,1,0]) {
      const dir = a+side*(.61+.24*rand())
      const r = size*(side ? .036 : .05)
      const tip = p.clone().add(out(dir,size*(.074+.025*rand()),size*(.025+.052*rand())))
      brush(p,tip,r,.84+.23*rand(),'needles',-.009*size)
      for(const turn of [-1,1]) {
        const fork=p.clone().lerp(tip,.43)
        brush(fork,fork.clone().add(out(dir+turn*.6,.061*size,(-.034+.055*rand())*size)),
          r*.45,.88,'needles')
      }
      if(load>.08) {
        const lift=v(0,.57*r,0)
        brush(p.clone().add(lift),tip.clone().add(lift),r*(.34+load),1,'snow',.006*size)
      }
    }
  }
  for(let i=0;i<4;i++)
    brush(stem(i*.22-.07),stem(i*.22+.25),.028-i*.004,.43,'wood')
  let a=rand()*6.28
  for(let i=0;i<22;i++) {
    a+=2.4+.55*(rand()-.5)
    const t=i/22, y=.15+t*.64+.028*rand()
    const spread=(.094+.058*rand())*(1-.45*t*t)
    const base=stem(y), elbow=base.clone().add(out(a,spread*.76,.014+.043*rand()))
    const end=elbow.clone().add(out(a+.34,spread*.24,.038+.072*rand()))
    brush(base,elbow,.017,.48,'wood',-.008)
    brush(elbow,end,.014,.53,'wood')
    const load=snow*(.64+.53*rand())
    fan(end,a,.81+.27*rand(),load)
    if(i%3!==1) fan(elbow,a-1,.74+.22*rand(),load*.88)
  }
  for(let i=0;i<4;i++) fan(stem(.826+.022*i),a+i*2.4,.91,snow)
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setAttribute('paint',new T.Float32BufferAttribute(paint,3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}
