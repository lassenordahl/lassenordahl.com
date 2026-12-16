// Site 11 from the frozen winter mesh. Pass the matching heightFn site for other meshes.
export const winterLip = {
  seed: 2318848842, x: -6.992370718264008, z: -3.5852717943127512,
  s: -0.8733301652324341, c: -0.48712875350885343,
  tilt: -0.10376470588235293, size: 0.47,
}

function ease(x) {
  const u = Math.min(1, Math.max(0, x))
  return u * u * (3 - 2 * u)
}

// Rise relative to the descending approach, not the horizon.
export function liftDegrees(site) {
  return 6.5 + 3*((site.seed >>> 0)/4294967296)
}
const metre = .03
const gravity = 9.81
export function shapeWindLip(g,height,site=winterLip) {
  const {x,z,s,c,tilt}=site
  const p=g.attributes.position.array, snow=g.attributes.snow.array
  const start = height(x-s,z-c)
  const grade = -.73
  const exit = Math.tan(Math.atan(grade)+liftDegrees(site)*Math.PI/180)
  const length = 17, straight = 5
  const crown = grade/metre + (exit-grade)*(length/2+straight)
  const v2 = 10**2 - 2*gravity*crown
  const fall = gravity*(1+exit**2)/(2*v2)
  function profile(d){
    if(d < -straight) {
      const u = Math.max(0,1+(d+straight)/length)
      return grade*(d+1/metre)+(exit-grade)*length*u**3*(1-u/2)
    }
    if(d<0) return crown+exit*d
    const arc=crown + exit*d - fall*d*d
    const gap=.15*(d-29)*ease(d/4.5)
    const match=27
    const slope=exit-2*fall*match+.20
    const target=crown+exit*match-fall*match*match+slope*(d-match)
    return arc+gap + ease((d-8)/8)*(target-arc-gap)
  }
  for(let i=0;i<snow.length;i++){
    const dx=(p[3*i]-x)/metre, dz=(p[3*i+2]-z)/metre
    if(Math.abs(dx)>60||Math.abs(dz)>60||snow[i]<.035)continue
    const q=dx*c-dz*s, t=dx*s+dz*c
    const edge=ease((Math.abs(q)-10)/14)
    const d=t+(.02*q*q-tilt*q)*edge
    const w=(1-edge)*ease((d+36)/10)*ease((45-d)/15)
    if(!w)continue
    const shoulder=q*q*ease((Math.abs(q)-2)/10)
    const y=start+metre*(profile(d)-shoulder*(.009+(.004+.0015*ease((Math.abs(q)-6)/4))*Math.exp(-(d*d)/180)+.013*Math.exp(-((d-12)**2)/42)))
    const change=w*Math.max(.035-snow[i],y-p[3*i+1])
    p[3*i+1]+=change
    snow[i]+=change
  }
}
