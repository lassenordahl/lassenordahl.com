import * as T from 'three'
import {unpack} from './core.mjs'
import {build} from './world.mjs'
import {parseSeed} from "./terrain.mjs"
import {plantBatches} from './trees.mjs'
import {stream} from './stream.mjs'
import {aim,coordinates,landmark,presets,railHeight} from './rail.mjs'
import {createMountainSkier} from './skier.mjs'
import {surveyedRuns} from './groom.mjs'
import {buildLibrary} from '../skier/pose/index.mjs'
import {mountFeel} from './feel-panel.js'
import {hourName} from './lights.mjs'

const $=s=>document.querySelector(s)
const canvas=$('canvas'),status=$('output'),hud=$('#hud'),wipeoutEl=$('#wipeout')
const hintLeft=$('#hint-left'),hintRight=$('#hint-right'),modeBtn=$('#mode'),helpEl=$('#help')
const trickEl=$('#trick'),skisEl=$('#skis')
// How far the camera sits while skiing. A phone is held closer and has no distance slider.
const PHONE=typeof matchMedia==='function'&&matchMedia('(pointer:coarse)').matches
const SKI_DISTANCE=PHONE?5.5:11
// The skiing distance the person last chose, kept across page loads (phone and desktop apart).
const DISTANCE_KEY=PHONE?'ski-distance-phone':'ski-distance'
function savedDistance(){
  try{
    const d=parseFloat(localStorage.getItem(DISTANCE_KEY))
    return d>=.8&&d<=14?d:SKI_DISTANCE
  }catch{return SKI_DISTANCE}
}

// How the camera looks at the skier, as the person last set it: kept across page loads.
// tilt: degrees down from level. orbit: degrees round the skier from the usual downhill side.
// lens: field of view in degrees. high: where on the screen the skier rides, -1 low .. 1 high.
const CAMERA_KEY='ski-camera'
const CAMERA_DEFAULT={tilt:55.7,orbit:0,lens:32,high:0}
const CAMERA_RANGE={tilt:[15,88],orbit:[-180,180],lens:[18,70],high:[-1,1]}
function savedCamera(){
  const cam={...CAMERA_DEFAULT}
  try{
    const kept=JSON.parse(localStorage.getItem(CAMERA_KEY)||'{}')
    for(const k in cam){
      const v=Number(kept[k]),[lo,hi]=CAMERA_RANGE[k]
      if(kept[k]!=null&&v>=lo&&v<=hi)cam[k]=v
    }
  }catch{}
  return cam
}

// The hour of the day (0 to 24) the mountain is shown at, as last chosen. Sunrise until changed.
const TIME_KEY='ski-time',SUNRISE=6.75
// Where the mountain ends, in its own units from the summit, at 100%: about two minutes of skiing.
// Measured by sending the rider down eight fall lines with linked turns, braking above 80 km/h: the runs
// that stayed on their feet were 97 to 105 units out after 120 s.
const SIZE_KEY='ski-size',BASE_RADIUS=100

function fail(error){
  console.error(error)
  status.hidden=false
  status.textContent='Mountain unavailable. Reload to retry.'
}

function wrapAngleDelta(target,current){
  let d=(target-current)%(2*Math.PI)
  if(d>Math.PI)d-=2*Math.PI
  if(d<-Math.PI)d+=2*Math.PI
  return d
}

async function start(){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,premultipliedAlpha:false})
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,1,.05,150)
  scene.background=new T.Color(0xceddef)
  const query=new URLSearchParams(location.search)
  const seed=parseSeed(query.get('seed'))
  const [response,posesResponse]=await Promise.all([
    fetch('./winter.bin'),
    fetch('/tools/ski/poses/poses.json').catch(()=>null),
  ])
  if(!response.ok)throw Error(response.status)
  const [core,posesJson]=await Promise.all([
    response.arrayBuffer(),
    posesResponse&&posesResponse.ok?posesResponse.json().catch(()=>null):null,
  ])
  const library=posesJson?buildLibrary(posesJson):null
  const buffer=seed===178?core:await new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'})
    worker.onmessage=({data})=>{worker.terminate();resolve(data)}
    worker.onerror=error=>{worker.terminate();reject(error)}
    worker.postMessage({core,seed},[core])
  })
  const {geometry,axis}=unpack(buffer)
  const {surface,ground,trees:sites,animate,landmarks,runs,links,ramps,structures,cover,berm,tips,features,setTime,roamLights,lampLevel}=await build(renderer,scene,geometry,seed)
  const groves=new Map([['core',sites],['tips',tips]])
  const trees=plantBatches(scene,groves,sites.length+tips.length)
  const height=railHeight(axis,surface,seed)
  const views={...presets}
  if(seed!==178)for(const [name,p] of Object.entries(landmarks)){
    if(!presets[name])continue
    if(p)views[name]=[p.x,p.z,presets[name][2]]
    else delete views[name]
  }
  // The park and the first tarn are found on every mountain, the authored one included.
  for(const [name,d] of [['Slalom',6],['Park',5],['Pond',4.5]])if(landmarks[name])views[name]=[landmarks[name].x,landmarks[name].z,d]
  const skier=createMountainSkier({scene,renderer,ground,axis,surface,groves,runs,links,ramps,structures,cover,berm,library,seed,features})
  const feelUI=mountFeel({panel:$('#feel'),picker:skisEl,toggle:$('#feel-toggle'),skier})
  if(window.ToolState)window.ToolState.mountBadge()
  // For tuning from the console or by an agent: the skier, its rider state and its feel.
  window.__ski=skier
  // Where a frame's time goes (ms, smoothed), for tuning: step, stream, trees, render.
  const perf={step:0,stream:0,trees:0,render:0,frame:0}
  const lastMs={}
  const tick=(k,t)=>{const d=performance.now()-t;lastMs[k]=d;perf[k]+=(d-perf[k])*.05}
  window.__skiPerf={perf,lastMs,renderer,scene,camera,draw:now=>draw(now),get scale(){return resScale},get period(){return period},outerRuns:()=>surveyedRuns(seed),features}

  let frame=0,last=0,failed=false,idleTimer,idleFrame
  // The hour of the day is chosen, not read off the clock: the Time slider (desktop) sets it and it is kept
  // across page loads. It starts at sunrise. ?night=1 or ?night=0 overrides it; N flips between night and the chosen hour.
  const timeInput=$('#time'),timeValue=$('#time-value')
  let hourOfDay=SUNRISE
  try{
    const kept=parseFloat(localStorage.getItem(TIME_KEY))
    if(kept>=0&&kept<=24)hourOfDay=kept
  }catch{}
  if(query.has('night'))hourOfDay=query.get('night')!=='0'?22:12
  let dayHour=lampLevelAt(hourOfDay)?SUNRISE:hourOfDay
  function lampLevelAt(h){return h<5.5||h>19}
  function showTime(h,keep){
    hourOfDay=h
    setTime(h)
    if(timeInput){
      timeInput.value=h
      const m=Math.round(h*60)%1440
      timeValue.textContent=`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')} · ${hourName(h)}`
    }
    if(keep)try{localStorage.setItem(TIME_KEY,String(h))}catch{}
    request()
  }
  showTime(hourOfDay,false)
  if(timeInput)timeInput.oninput=()=>{
    if(!lampLevelAt(timeInput.valueAsNumber))dayHour=timeInput.valueAsNumber
    showTime(timeInput.valueAsNumber,true)
  }
  function toggleNight(){
    showTime(lampLevelAt(hourOfDay)?dayHour:22,true)
  }
  // How big the mountain is: the run ends this far from the summit. 100% is about two minutes of skiing
  // top to bottom; the Mountain slider (desktop) scales it, and it is kept across page loads.
  const sizeInput=$('#size'),sizeValue=$('#size-value')
  let sizePct=100
  try{
    const kept=parseFloat(localStorage.getItem(SIZE_KEY))
    if(kept>=25&&kept<=300)sizePct=kept
  }catch{}
  const baseRadius=()=>BASE_RADIUS*sizePct/100
  function showSize(){
    if(!sizeInput)return
    sizeInput.value=sizePct
    sizeValue.textContent=`${Math.round(sizePct)}% · ${(baseRadius()/.075/1000).toFixed(1)} km`
  }
  showSize()
  if(sizeInput)sizeInput.oninput=()=>{
    sizePct=sizeInput.valueAsNumber
    try{localStorage.setItem(SIZE_KEY,String(sizePct))}catch{}
    showSize()
  }
  let mode='explore'
  let activeLandmark='Course'
  let skiCamAngle=0,skiCamY=0,skiCamInit=false
  const cam=savedCamera()
  let wipeoutShownAt=0,hudLastUpdate=0,spawning=false,slowSince=0,baseLeftM=0,roamAt=0
  const hikeEl=$('#hike')
  const riderU=ground.material.uniforms.rider,riderTimeU=ground.material.uniforms.riderTime

  function request(){
    clearTimeout(idleTimer)
    cancelAnimationFrame(idleFrame)
    if(!frame&&!failed)frame=requestAnimationFrame(draw)
  }
  const ready=stream(axis,ground.geometry.attributes,scene,ground.material,groves,request,error=>{
    failed=true
    fail(error)
  },seed)

  let current,goal
  const slider=$('#distance')
  function distance(d){
    const minD=mode==='ski'?.8:3
    goal.distance=Math.min(14,Math.max(minD,d))
    slider.min=String(minD)
    slider.value=goal.distance
    $('#value').textContent=goal.distance.toFixed(1)
    request()
  }
  // A change the person made by hand: while skiing it is remembered.
  function chooseDistance(d){
    distance(d)
    if(mode==='ski')try{localStorage.setItem(DISTANCE_KEY,goal.distance.toFixed(2))}catch{}
  }
  function select(view){
    current={...view}
    goal={...view}
    distance(view.distance)
  }
  function move(dx,dy){
    const scale=goal.distance*.75/Math.max(1,canvas.clientHeight)
    goal.radius=Math.max(0,goal.radius+dy*scale)
    goal.angle-=dx*scale/Math.max(1,goal.radius)
    request()
  }

  // --- The beacon: a flag the skier plants (B) to restart from (R). One per mountain, kept across page loads. ---
  const BEACON_KEY=`ski-beacon-${seed}`
  let beacon=null
  try{
    const b=JSON.parse(localStorage.getItem(BEACON_KEY)||'null')
    if(b&&[b.x,b.y,b.z].every(Number.isFinite))beacon=b
  }catch{}
  const beaconMark=new T.Group()
  {
    const pole=new T.Mesh(new T.CylinderGeometry(.004,.004,.2,6),new T.MeshBasicMaterial({color:0x1b2233}))
    pole.position.y=.1
    const flag=new T.Mesh(new T.PlaneGeometry(.09,.055),new T.MeshBasicMaterial({color:0xff5a1f,side:T.DoubleSide}))
    flag.position.set(.049,.17,0)
    const foot=new T.Mesh(new T.CircleGeometry(.03,16),new T.MeshBasicMaterial({color:0x5878b4,transparent:true,opacity:.45,depthWrite:false}))
    foot.rotation.x=-Math.PI/2
    foot.position.y=.004
    beaconMark.add(pole,flag,foot)
  }
  scene.add(beaconMark)
  const noteEl=document.createElement('div')
  noteEl.id='note'
  noteEl.hidden=true
  canvas.parentElement.append(noteEl)
  let noteTimer
  function note(text){
    noteEl.textContent=text
    noteEl.hidden=false
    clearTimeout(noteTimer)
    noteTimer=setTimeout(()=>{noteEl.hidden=true},2600)
  }
  function showBeacon(){
    beaconMark.visible=!!beacon
    if(beacon)beaconMark.position.set(beacon.x,beacon.y,beacon.z)
    request()
  }
  function setBeacon(){
    const st=skier.rider.state
    if(mode!=='ski'||skier.isWipedOut()||!st.grounded)return note('Plant a beacon while standing on snow')
    const wp=skier.worldPosition()
    beacon={x:wp.x,y:wp.y,z:wp.z}
    try{localStorage.setItem(BEACON_KEY,JSON.stringify(beacon))}catch{}
    showBeacon()
    note('Beacon planted · R restarts here · Shift+B removes it')
  }
  function clearBeacon(){
    if(!beacon)return
    beacon=null
    try{localStorage.removeItem(BEACON_KEY)}catch{}
    showBeacon()
    note('Beacon removed · R restarts at the last landmark')
  }

  showBeacon()

  // --- The bottom: past the edge of the mountain the run is over. The skier pulls up, the card says how
  // it went, and a lift takes them back to the summit. ---
  const finishEl=document.createElement('div')
  finishEl.className='finish'
  finishEl.hidden=true
  canvas.parentElement.append(finishEl)
  let runStart=0,finishedAt=0
  const clockText=ms=>`${Math.floor(ms/60000)}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}`
  function finishRun(now){
    finishedAt=now
    finishEl.hidden=false
    finishEl.innerHTML=`<strong>Bottom of the mountain</strong>${clockText(Math.max(0,now-runStart))} · ${Math.round(skier.distanceM()/10)*10} m<br><button class="ld-chip">Lift to the summit · T</button>`
  }
  function endFinish(){
    finishedAt=0
    finishEl.hidden=true
  }
  finishEl.onclick=e=>{if(e.target.closest('button'))dropSkier('Summit')}

  // --- Signposts: a marker at each side of the screen, pointing at the nearest kind of terrain that can be
  // reached from here by skiing down to it. ---
  const guideEls=['left','right'].map(side=>{
    const el=document.createElement('div')
    el.className='guide '+side
    el.hidden=true
    el.innerHTML='<i></i><b></b><span></span>'
    canvas.parentElement.append(el)
    return el
  })
  const places=[]
  const place=(kind,p)=>{if(p&&Number.isFinite(p.x)&&Number.isFinite(p.z))places.push({kind,x:p.x,z:p.z,y:surface(p.x,p.z)})}
  place('Moguls',landmarks.Moguls)
  for(const p of features?.parks?.length?features.parks:[landmarks.ParkEntry||landmarks.Park])place('Terrain park',p)
  for(const link of links)place('Catwalk',link.at(link.length/2))
  for(const p of features?.cliffs||[])place('Cliff drop',p)
  place('Powder field',landmarks.Powder)
  place('Ice chute',landmarks.Chute)
  place('Giant slalom',runs[0]?.at(1.5))
  place('Slalom',runs[1]?.at(1.5))
  for(const p of features?.ponds||[])place('Frozen lake',p)
  // A kicker is aimed at from its in-run, above the lip.
  for(const r of ramps)place('Kicker',{x:r.x-1.2*r.dx,z:r.z-1.2*r.dz})
  for(const run of runs.slice(2))for(let s=1;s<run.length-1;s+=1)place('Groomed run',run.at(s))
  const guidePick=[null,null],guideV=new T.Vector3()
  let guideAt=0
  function hideGuides(){for(const el of guideEls)el.hidden=true}
  function updateGuides(now,wp,tel){
    if(now-guideAt<250)return
    guideAt=now
    if(!tel||tel.wipedOut)return hideGuides()
    const w=canvas.clientWidth,h=canvas.clientHeight
    guideV.set(wp.x,wp.y,wp.z).project(camera)
    const mx=(guideV.x*.5+.5)*w,my=(.5-guideV.y*.5)*h
    // Reachable: below here, on a slope that keeps the skis running, and not a whole mountain away.
    const best=[new Map(),new Map()],cap=baseRadius()
    const weigh=t=>{
      const dx=t.x-wp.x,dz=t.z-wp.z,d=Math.hypot(dx,dz)
      if(d<2.2||d>42||wp.y-t.y<.13*d||Math.hypot(t.x,t.z)>cap)return
      if(t.kind==='Groomed run'&&tel.snowType==='groomed')return
      guideV.set(t.x,t.y,t.z).project(camera)
      const sx=(guideV.x*.5+.5)*w-mx,sy=(.5-guideV.y*.5)*h-my
      const side=best[sx<0?0:1],had=side.get(t.kind)
      if(!had||d<had.d)side.set(t.kind,{kind:t.kind,d,sx,sy})
    }
    for(const t of places)weigh(t)
    for(const p of surveyedRuns(seed))weigh({kind:p.kind||'Groomed run',x:p.x,y:p.y,z:p.z})
    // What stands in the open snow of the outer mountain (wild.mjs).
    for(const f of skier.wild.near(wp.x,wp.z,42))weigh({kind:f.kind,x:f.x,z:f.z,y:f.y??=skier.surfaceY(f.x,f.z)})
    const nearest=(side,not)=>{
      let pick=null
      for(const c of side.values()){
        // Stay with the place already shown unless another is clearly nearer.
        const d=c.kind===not?.keep?c.d*.75:c.d
        if(c.kind!==not?.skip&&(!pick||d<pick.w))pick={...c,w:d}
      }
      return pick
    }
    const left=nearest(best[0],{keep:guidePick[0]})
    // The two sides name different things where they can.
    const right=nearest(best[1],{keep:guidePick[1],skip:left?.kind})||nearest(best[1],{keep:guidePick[1]})
    ;[left,right].forEach((pick,k)=>{
      const el=guideEls[k]
      guidePick[k]=pick?.kind??null
      el.hidden=!pick
      if(!pick)return
      const edge=k?w-mx:-mx
      const y=Math.max(k?.4*h:.2*h,Math.min(.82*h,my+(Math.abs(pick.sx)>1?edge*pick.sy/pick.sx:pick.sy)))
      el.style.top=y+'px'
      el.children[0].style.transform=`rotate(${Math.atan2(pick.sy,pick.sx)}rad)`
      el.children[1].textContent=pick.kind
      el.children[2].textContent=Math.round(pick.d/.075/10)*10+' m'
    })
  }

  // Smart ski drop-in coordinates per landmark (e.g. top of Course, uphill run-in to Ramp).
  function skiDropFor(name){
    if(name==='@beacon'&&beacon)return {x:beacon.x,z:beacon.z,speed:1.5}
    // The giant slalom is on the first race piste, the slalom on the second.
    const piste=name==='Course'?runs?.[0]:name==='Slalom'?runs?.[1]:null
    if(piste){
      const p=piste.at(Math.min(.6,piste.length*.1))
      return {x:p.x,z:p.z,heading:Math.atan2(p.dx,p.dz),speed:5.2}
    }
    if(name==='Ramp'&&landmarks.Ramp){
      const r=landmarks.Ramp
      const runIn=2.1 // near the top of its packed in-run
      return {x:r.x-r.dx*runIn,z:r.z-r.dz*runIn,heading:Math.atan2(r.dx,r.dz),speed:6.0}
    }
    if(name==='Park'&&landmarks.ParkEntry)return {...landmarks.ParkEntry,speed:4.5}
    if(name==='Summit'){
      const a=247*Math.PI/180
      return {x:.55*Math.sin(a),z:.55*Math.cos(a),heading:a,speed:3.8}
    }
    const v=views[name]||views.Course||Object.values(views)[0]
    let x=v[0],z=v[1]
    if(name==='Chute'){
      const r=Math.hypot(x,z)||1
      x-=(x/r)*.45
      z-=(z/r)*.45
    }
    return {x,z,speed:4.8}
  }

  // --- Controls ---
  // Keyboard: ←/→ (A/D) carve; hold Shift or ↓ (S) with them to slide and check speed;
  // ↑ (W) tuck; hold Space to crouch and let go to pop. In the air ←/→ spin and ↑/↓ flip.
  // Steering is set for skiing down toward the camera: press left and the skier comes round toward
  // the left of the screen, which is their own right. That holds whichever way they face: a key is
  // always the same turn for the skier, so heading back up the hill does not swap the keys over.
  //
  // Touch: hold a side to carve; drag that thumb down to slide (further is harder); push it up
  // to tuck. Flick a thumb up to jump: both thumbs is a two-legged pop straight up, one thumb is
  // a push off one leg that starts a spin toward that side. A flick jump is tucked until it lands.
  // Both thumbs swiped down when slow is a double-pole push.
  const keys=new Set()
  const skiTouches=new Map() // pointerId -> {side, y0, y, trail:[[t,y]], flicked}
  let steerLatch=null // {screen:-1|1, steer:-1|1}
  let flicks=[] // [{side, at, power}] waiting to see if the other thumb joins
  let jumpTuck=false, wasAir=false
  let poleArmed=true, poleKeyWas=false
  let hikeLatch=false, upWas=false // holding up (or a thumb pushed up) from a near standstill hikes; from speed it tucks

  // Which way the skier turns (+1 their right) for a screen side (+1 right): the same turn
  // whether they are coming down toward the camera or heading away up the hill.
  // Seen from behind (the camera swung round past the side) the screen's left is the skier's left.
  const steerFor=screen=>Math.abs(cam.orbit)>90?screen:-screen
  function noteFlick(side,power){
    flicks.push({side,at:performance.now(),power})
  }

  function readSkiInput(){
    const st=skier.rider.state
    let screenLeft=keys.has('ArrowLeft')||keys.has('KeyA')
    let screenRight=keys.has('ArrowRight')||keys.has('KeyD')
    const up=keys.has('ArrowUp')||keys.has('KeyW'),down=keys.has('ArrowDown')||keys.has('KeyS')
    const slideKey=down||keys.has('ShiftLeft')||keys.has('ShiftRight')
    let slide=slideKey?1:0
    let flip=down?1:up?-1:0
    let touchLeft=false,touchRight=false,touchTuck=false,downs=0
    for(const t of skiTouches.values()){
      if(t.side==='left')touchLeft=true
      else touchRight=true
      const dy=t.y-t.y0
      slide=Math.max(slide,Math.min(1,Math.max(0,(dy-14)/70)))
      if(Math.abs(dy)>34)flip=dy>0?1:-1
      if(dy<-34)touchTuck=true
      if(dy>30)downs++
    }
    // Hiking: up pressed when nearly stopped. Kept until it is let go, however the hill then runs.
    const upHeld=up||touchTuck
    if(upHeld&&!upWas&&st.grounded&&st.speed<2.2&&!skier.isWipedOut())hikeLatch=true
    if(!upHeld||!st.grounded||st.speed>7)hikeLatch=false
    upWas=upHeld
    if(hikeLatch)flip=0
    const both=touchLeft&&touchRight
    screenLeft=screenLeft||(touchLeft&&!both)
    screenRight=screenRight||(touchRight&&!both)
    hintLeft.classList.toggle('on',mode==='ski'&&screenLeft)
    hintRight.classList.toggle('on',mode==='ski'&&screenRight)

    const screen=(screenRight?1:0)-(screenLeft?1:0)
    // A held side is where the skier is to go: the skis come round, through the fall line, until they point
    // across the screen to that side (a little up the hill, so a held turn still scrubs speed), and hold there.
    // It is the side of the screen that counts, whichever way the skier happens to be facing.
    let steer=0
    if(screen&&st.grounded&&!skier.isWipedOut()){
      const around=skiCamAngle+cam.orbit*Math.PI/180
      // Heading as the screen shows it: 0 is straight down the screen, +90 degrees is to its right.
      let facing=st.yaw-around
      facing=Math.atan2(Math.sin(facing),Math.cos(facing))
      const gap=screen*1.6-facing
      steer=-Math.max(-1,Math.min(1,gap/.3))
    }else if(screen){
      // In the air a side is a spin, as it always was.
      if(!steerLatch||steerLatch.screen!==screen)steerLatch={screen,steer:steerFor(screen)}
      steer=steerLatch.steer
    }
    if(!screen||st.grounded)steerLatch=null

    // Poling: both thumbs swept down, or the slide key tapped with no turn held, while slow.
    const slow=st.grounded&&st.speed<7
    let pole=false
    const sweep=downs>=2
    if(sweep&&slow&&poleArmed){pole=true;poleArmed=false}
    if(!sweep)poleArmed=true
    if(slideKey&&!poleKeyWas&&slow&&!screen&&st.speed<4)pole=true
    poleKeyWas=slideKey
    if(slow&&(sweep||(slideKey&&!screen&&st.speed<4)))slide=0

    // Flicks: wait a moment for the other thumb, then jump.
    let jump=null
    if(flicks.length){
      const now=performance.now()
      const sides=new Set(flicks.map(f=>f.side))
      if(sides.size>1||now-flicks[0].at>70){
        const power=Math.max(...flicks.map(f=>f.power))
        if(st.grounded){
          jump={power,side:sides.size>1?0:steerFor(flicks[0].side==='left'?-1:1)}
          jumpTuck=true
        }
        flicks=[]
      }
    }
    if(!st.grounded)wasAir=true
    else if(wasAir){wasAir=false;jumpTuck=false}
    else if(jumpTuck&&!jump&&st.landT>.3)jumpTuck=false

    return {steer,slide,hike:hikeLatch,tuck:(!hikeLatch&&(up||touchTuck))||jumpTuck,crouch:keys.has('Space')||(both&&!sweep),flip:jumpTuck&&Math.abs(flip)<1?0:flip,jump,pole}
  }

  function updateModeUI(){
    const skiing=mode==='ski'
    modeBtn.textContent=skiing?'Ski':'Explore'
    modeBtn.setAttribute('aria-pressed',skiing?'true':'false')
    canvas.classList.toggle('skiing',skiing)
    hud.hidden=!skiing
    if(!skiing)hideGuides()
    skisEl.hidden=!skiing
    if(!skiing){
      trickEl.hidden=true
      wipeoutEl.hidden=true
      hikeEl.hidden=true
      riderU.value.set(0,0,0,0)
      hintLeft.classList.remove('on')
      hintRight.classList.remove('on')
    }
    helpEl.textContent=skiing
      ?'←/→ turn toward that side of the screen · Shift or ↓ with them to slide and check speed · ↓ alone when slow: pole push · ↑ tuck; from a standstill hold ↑ to hike up the hill (←/→ aim) · hold Space, let go to pop · in the air ←/→ spin, ↑/↓ flip · 1 2 3 skis · B plant a beacon, R restart there (Shift+B removes it) · T summit · F feel · N night and back.'
      :'Swipe up or scroll down to descend. Drag sideways to circle the summit. Pinch to set distance.'
  }

  async function dropSkier(name=activeLandmark){
    if(spawning)return
    spawning=true
    if(name[0]!=='@')activeLandmark=name
    status.hidden=false
    status.textContent='Dropping in…'
    wipeoutEl.hidden=true
    wipeoutShownAt=0
    endFinish()
    try{
      const drop=skiDropFor(name)
      await skier.spawn(drop.x,drop.z,{heading:drop.heading,speed:drop.speed})
      const wp=skier.worldPosition()
      skiCamAngle=Math.atan2(wp.x,wp.z)
      skiCamY=wp.y
      skiCamInit=true
      current={radius:Math.hypot(wp.x,wp.z),angle:skiCamAngle,distance:Math.min(14,Math.max(1,goal.distance))}
      goal={...current}
      status.hidden=true
      last=performance.now()
      runStart=last
      request()
    }catch(err){
      fail(err)
    }finally{
      spawning=false
    }
  }

  async function setMode(nextMode,dropName){
    mode=nextMode
    updateModeUI()
    if(mode==='ski'){
      skier.setVisible(true)
      distance(Number.isFinite(goal?.distance)?goal.distance:SKI_DISTANCE)
      if(!skier.isActive()||dropName){
        await dropSkier(dropName||activeLandmark)
      }else{
        const wp=skier.worldPosition()
        skiCamAngle=Math.atan2(wp.x,wp.z)
        skiCamY=wp.y
        skiCamInit=true
        last=performance.now()
        request()
      }
    }else{
      skier.setVisible(false)
      skiTouches.clear()
      keys.clear()
      if(camera.fov!==CAMERA_DEFAULT.lens){camera.fov=CAMERA_DEFAULT.lens;camera.updateProjectionMatrix()}
      distance(Math.max(3,goal.distance))
      request()
    }
  }

  const REASONS={rock:'Skied onto rock',tree:'Clipped a tree',wall:'Hit something solid',speed:'Too fast to hold',spun:'Spun out',sideways:'Landed sideways',backslap:'Landed on your back',faceplant:'Over the tips',slam:'Landed flat',stumble:'Could not save it',water:'Went for a swim'}
  function updateHud(now){
    if(now-hudLastUpdate<90)return
    hudLastUpdate=now
    const tel=skier.telemetry()
    if(!tel)return
    const tags=[tel.snowType]
    if(tel.tuck>.5)tags.push('tuck')
    if(tel.airborne)tags.push('air')
    if(tel.hiking)tags.push('hiking')
    if(tel.backseat)tags.push('back seat')
    else if(tel.stumble)tags.push('sketchy')
    else if(tel.wobble>.35)tags.push('chatter')
    hud.textContent=`${Math.round(tel.kmh)} km/h · ${tags.join(' · ')} · ${Math.round(skier.distanceM())} m${baseLeftM>0?` · ↓ ${Math.round(baseLeftM/10)*10} m to the bottom`:''}`
    // Stopped or nearly: say how to get back up the hill.
    const stuck=tel.slow&&!tel.hiking&&!tel.wipedOut&&!tel.airborne
    if(stuck&&!slowSince)slowSince=now
    if(!stuck)slowSince=0
    hikeEl.hidden=!(tel.hiking||(stuck&&now-slowSince>700))
    hikeEl.textContent=tel.hiking?(PHONE?'Hiking · hold a side to aim · let go to stop':'Hiking · ←/→ aim · let go of ↑ to stop'):(PHONE?'Push a thumb up and hold to hike uphill':'Hold ↑ to hike uphill')
    trickEl.hidden=!tel.trick||tel.wipedOut
    if(tel.trick)trickEl.textContent=tel.trick

    if(tel.wipedOut){
      if(!wipeoutShownAt){
        wipeoutShownAt=now
        wipeoutEl.hidden=false
        wipeoutEl.innerHTML=`<strong>${tel.yardsale?'Yardsale':'Wipeout'}</strong>${REASONS[tel.wipeoutReason]||'Down'}<br><button class="ld-chip" data-do="up">Stand up here · Space</button><button class="ld-chip" data-do="summit">Summit · T</button>`
      }
    }else{
      wipeoutShownAt=0
      wipeoutEl.hidden=true
    }
  }
  wipeoutEl.onclick=e=>{
    const what=e.target.closest('button')?.dataset.do
    if(what==='up')skier.standUp()
    if(what==='summit')dropSkier('Summit')
  }

  // --- Holding the display's frame rate: if frames keep arriving late, the picture is drawn with fewer
  // pixels (and stretched) until they stop; when there is room again it is sharpened back up, a step at a time. ---
  let resScale=1,period=16.7,late=0,counted=0,calm=0,holdOff=0,rawLast=0
  function pace(now){
    const dt=now-rawLast
    rawLast=now
    if(!(dt>2&&dt<120))return // the first frame, or back from a hidden tab
    // The display's own interval: the shortest gap seen lately.
    period=Math.min(dt,period+.004)
    if(dt>1.45*period)late++
    if(++counted<90)return
    const share=late/counted
    late=counted=0
    if(holdOff>0)holdOff--
    let next=resScale
    if(share>.14){
      next=Math.max(.5,resScale*.85)
      // Just sharpened and it did not hold: leave it for a good while.
      if(calm<0)holdOff=40
      calm=0
    }else if(share<.02&&resScale<1&&!holdOff){
      if(++calm>=5){next=Math.min(1,resScale*1.12);calm=-1}
    }else if(calm<0)calm=0
    if(next!==resScale){resScale=next;resize()}
  }

  function draw(now){
    frame=0
    if(failed)return
    if(mode==='ski')pace(now)
    const dtMs=last?Math.min(40,Math.max(1,now-last)):16.7
    last=now

    if(mode==='ski'){
      if(spawning)return
      let input=readSkiInput()
      // At the bottom the skier throws the skis sideways and stops, whatever is held.
      if(finishedAt)input={...input,steer:0,slide:1,tuck:false,crouch:false,jump:null,pole:false,hike:false}
      let t0=performance.now()
      perf.frame+=(dtMs-perf.frame)*.05
      skier.step(dtMs/1000,input)
      tick('step',t0)
      const wp=skier.worldPosition()
      const r=Math.hypot(wp.x,wp.z)
      if(!finishedAt&&r>baseRadius()&&!skier.isWipedOut())finishRun(now)
      if(finishedAt&&now-finishedAt>5000&&!spawning)dropSkier('Summit')
      baseLeftM=(baseRadius()-r)/.075
      // Lamps for the outer mountain, which has no fixed masts: on its runs and at what is built in the open snow.
      if(lampLevel()>.02&&now-roamAt>300){
        roamAt=now
        const wanted=[]
        surveyedRuns(seed).forEach((p,k)=>{
          if(p.kind||k%2||!p.dx&&!p.dz)return
          const d=Math.hypot(p.x-wp.x,p.z-wp.z)
          if(d>24)return
          const side=k%4?1:-1,u=side*(p.halfWidth+.15)
          wanted.push({key:'r'+Math.round(p.x*20)+':'+Math.round(p.z*20),d,x:p.x+p.dz*u,z:p.z-p.dx*u,tx:p.x-p.dz*side*.12,tz:p.z+p.dx*side*.12})
        })
        for(const f of skier.wild.near(wp.x,wp.z,24)){
          const u=1.25*f.size
          wanted.push({key:'w'+f.i+':'+f.j,d:Math.hypot(f.x-wp.x,f.z-wp.z),x:f.x-.3*f.dx+f.dz*u,z:f.z-.3*f.dz-f.dx*u,tx:f.x+.6*f.dx,tz:f.z+.6*f.dz})
        }
        wanted.sort((a,b)=>a.d-b.d)
        roamLights(wanted,skier.surfaceY,3)
      }
      {
        // For the uphill chevrons on the snow: where the skier is and which way they are going.
        const st=skier.rider.state,vh=Math.hypot(st.v[0],st.v[2])
        const dx=vh>1.2?st.v[0]/vh:Math.sin(st.yaw),dz=vh>1.2?st.v[2]/vh:Math.cos(st.yaw)
        if(skier.isWipedOut())riderU.value.set(0,0,0,0)
        else riderU.value.set(wp.x,wp.z,dx,dz)
        riderTimeU.value=(now/1000)%1000
      }
      if(!skiCamInit){
        skiCamAngle=Math.atan2(wp.x,wp.z)
        skiCamY=wp.y
        skiCamInit=true
      }else{
        if(r>.25){
          const targetA=Math.atan2(wp.x,wp.z)
          skiCamAngle+=wrapAngleDelta(targetA,skiCamAngle)*(-Math.expm1(-dtMs/120))
        }
        skiCamY+=(wp.y-skiCamY)*(-Math.expm1(-dtMs/60))
      }
      current.radius=r
      current.angle=skiCamAngle
      const dGap=goal.distance-current.distance
      current.distance=Math.abs(dGap)<1e-4?goal.distance:current.distance+dGap*(-Math.expm1(-dtMs/75))

      // A flatter look or a wider lens sees further up the hill, so more of it has to be there.
      const tilt=cam.tilt*Math.PI/180,around=skiCamAngle+cam.orbit*Math.PI/180
      const reach=Math.min(3,1/Math.sin(tilt))*Math.max(1,Math.tan(cam.lens*Math.PI/360)/Math.tan(16*Math.PI/180))
      const streamRadius=current.distance*Math.max(.87,Math.min(2,.5*camera.aspect))*reach
      if(camera.fov!==cam.lens){camera.fov=cam.lens;camera.updateProjectionMatrix()}
      t0=performance.now()
      ready(wp.x,wp.z,streamRadius)
      tick('stream',t0)
      status.hidden=true

      const offset=current.distance*Math.cos(tilt)
      camera.position.set(
        wp.x+offset*Math.sin(around),
        skiCamY+current.distance*Math.sin(tilt),
        wp.z+offset*Math.cos(around),
      )
      camera.lookAt(wp.x,skiCamY,wp.z)
      // On a phone the skier rides in the top third, leaving the screen below for what is coming.
      const high=Math.max(-.8,Math.min(.8,(PHONE?.3:0)+.6*cam.high))
      if(high)camera.rotateX(-Math.atan(high*Math.tan(camera.fov*Math.PI/360)))
      t0=performance.now()
      trees(camera)
      tick('trees',t0)
      t0=performance.now()
      render(now)
      tick('render',t0)
      updateHud(now)
      updateGuides(now,wp,skier.telemetry())
      request()
      return
    }

    const next={...current}
    let moving=false
    for(const k of ['radius','angle','distance']){
      const gap=goal[k]-current[k]
      if(Math.abs(gap)<1e-5)next[k]=goal[k]
      else {
        moving=true
        next[k]+=gap*(-Math.expm1(-dtMs/75))
      }
    }
    const {x,z}=coordinates(next)
    const radius=next.distance*Math.max(.87,Math.min(2,.5*camera.aspect))
    if(!ready(x,z,radius)){
      status.hidden=false
      status.textContent='Loading slope…'
      return
    }
    status.hidden=true
    current=next
    aim(camera,current,height)
    trees(camera)
    render(now)
    if(moving)request()
    else idleTimer=setTimeout(idle,33)
  }

  function render(now){
    animate(now/1000)
    renderer.render(scene,camera)
  }
  // Reuse the settled camera, tiles and tree batches between gestures.
  function idle(){
    idleFrame=requestAnimationFrame(now=>{
      if(failed||mode==='ski')return
      render(now)
      idleTimer=setTimeout(idle,33)
    })
  }

  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w||!h)return
    renderer.setPixelRatio(resScale*Math.min(devicePixelRatio,2,1500/Math.max(w,h)))
    renderer.setSize(w,h,false)
    camera.aspect=w/h
    camera.updateProjectionMatrix()
    request()
  }
  new ResizeObserver(resize).observe(canvas)
  resize()

  for(const name of Object.keys(views)){
    const button=document.createElement('button')
    button.className='ld-chip'
    button.textContent=name
    button.onclick=()=>{
      if(mode==='ski')dropSkier(name)
      else select({...landmark(name,views),distance:goal.distance})
    }
    $('nav').append(button)
  }
  modeBtn.onclick=()=>setMode(mode==='ski'?'explore':'ski')

  // Phone: the page chrome is hidden; Menu brings up the landmarks, and picking one puts it away.
  const menuBtn=document.querySelector('#menu')
  const setMenu=open=>{
    document.body.classList.toggle('menu',open)
    menuBtn.setAttribute('aria-expanded',open?'true':'false')
    menuBtn.textContent=open?'Close':'Menu'
  }
  menuBtn.onclick=()=>setMenu(!document.body.classList.contains('menu'))
  document.querySelector('footer nav').addEventListener('click',()=>setMenu(false))
  if(matchMedia('(pointer:coarse)').matches){
    const how=document.createElement('div')
    how.id='howto'
    how.innerHTML='<b>Hold a side</b> to turn that way<br><b>Drag down</b> to slide and check speed<br><b>Flick up</b> to jump: both thumbs straight, one to spin<br><b>Both thumbs down</b> when slow: pole push<br><b>Push a thumb up</b> when stopped: hike uphill<br>In the air: press a side to spin, drag to flip'
    document.querySelector('main').append(how)
    const gone=()=>how.remove()
    setTimeout(gone,6000)
    canvas.addEventListener('pointerdown',gone,{once:true})
  }
  $('#reset').onclick=()=>{
    if(mode==='ski')dropSkier(activeLandmark)
    else select(landmark('Chute',views))
  }
  slider.oninput=()=>chooseDistance(slider.valueAsNumber)
  // Camera sliders: each sets one number of `cam`, shows it, and saves the lot.
  const camInputs={tilt:$('#cam-tilt'),orbit:$('#cam-orbit'),lens:$('#cam-lens'),high:$('#cam-high')}
  function showCamera(){
    for(const k in camInputs){
      camInputs[k].value=cam[k]
      camInputs[k].nextElementSibling.textContent=k==='high'?cam[k].toFixed(2):`${Math.round(cam[k])}°`
    }
    request()
  }
  for(const k in camInputs){
    const [lo,hi]=CAMERA_RANGE[k]
    camInputs[k].min=lo
    camInputs[k].max=hi
    camInputs[k].oninput=()=>{
      cam[k]=camInputs[k].valueAsNumber
      try{localStorage.setItem(CAMERA_KEY,JSON.stringify(cam))}catch{}
      showCamera()
    }
  }
  $('#cam-reset').onclick=()=>{
    Object.assign(cam,CAMERA_DEFAULT)
    try{localStorage.removeItem(CAMERA_KEY)}catch{}
    showCamera()
  }
  showCamera()

  const params=new URLSearchParams(location.hash.slice(1))
  const radius=parseFloat(params.get('r')),angle=parseFloat(params.get('a')),d=parseFloat(params.get('d'))
  const hasHashView=radius>=0&&radius<=100000&&Number.isFinite(angle)&&d>=1&&d<=14
  const startInExplore=query.get('mode')==='explore'||(hasHashView&&query.get('mode')!=='ski')

  if(startInExplore){
    mode='explore'
    select(hasHashView
      ?{radius,angle:angle%(2*Math.PI),distance:d}
      :landmark('Chute',views))
    updateModeUI()
  }else{
    mode='ski'
    select({...landmark('Course',views),distance:savedDistance()})
    await setMode('ski','Course')
  }

  $('#copy').onclick=async()=>{
    const url=new URL(location.href)
    url.hash=new URLSearchParams({r:current.radius,a:current.angle,d:current.distance})
    try{
      await navigator.clipboard.writeText(url.href)
      $('#copy').textContent='Copied'
      setTimeout(()=>$('#copy').textContent='Copy link',1500)
    }catch{prompt('Copy view link',url.href)}
  }

  const pointers=new Map()
  const span=()=>{
    const [a,b]=pointers.values()
    return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))
  }
  function screenSide(e){
    const rect=canvas.getBoundingClientRect()
    return (e.clientX-rect.left)<rect.width*.5?'left':'right'
  }
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId)
    if(mode==='ski'){
      if(skier.isWipedOut()&&wipeoutShownAt&&performance.now()-wipeoutShownAt>600){
        skier.standUp()
        return
      }
      skiTouches.set(e.pointerId,{side:screenSide(e),y0:e.clientY,y:e.clientY,trail:[[e.timeStamp,e.clientY]],flicked:false})
      return
    }
    pointers.set(e.pointerId,e)
  }
  canvas.onpointermove=e=>{
    if(mode==='ski'){
      const t=skiTouches.get(e.pointerId)
      if(!t)return
      t.y=e.clientY
      // A flick: the thumb travels up fast. 42 px inside 140 ms; harder flicks jump higher.
      t.trail.push([e.timeStamp,e.clientY])
      while(t.trail.length>1&&e.timeStamp-t.trail[0][0]>140)t.trail.shift()
      const rise=t.trail[0][1]-e.clientY
      if(!t.flicked&&rise>42){
        t.flicked=true
        noteFlick(t.side,Math.min(1,.55+rise/160))
        t.y0=t.y // the flick is spent: it is not also a tuck or a flip
        t.trail=[[e.timeStamp,e.clientY]]
      }else if(t.flicked&&rise<8)t.y0=Math.min(t.y0,t.y)
      return
    }
    const prev=pointers.get(e.pointerId)
    if(!prev)return
    const before=pointers.size===2?span():0
    pointers.set(e.pointerId,e)
    if(before)chooseDistance(goal.distance*before/span())
    else if(pointers.size===1)move(e.x-prev.x,prev.y-e.y)
  }
  const endPointer=e=>{
    pointers.delete(e.pointerId)
    skiTouches.delete(e.pointerId)
  }
  canvas.onlostpointercapture=canvas.onpointercancel=canvas.onpointerup=endPointer

  canvas.addEventListener('wheel',e=>{
    e.preventDefault()
    const scale=e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1
    if(mode==='ski'||e.ctrlKey||e.metaKey)chooseDistance(goal.distance*Math.exp(e.deltaY*scale*.005))
    else move(-e.deltaX*scale,e.deltaY*scale)
  },{passive:false})

  window.addEventListener('keydown',e=>{
    if(mode==='ski'){
      // Sliders and buttons keep their own keys.
      if(document.activeElement?.tagName==='INPUT')return
      if(e.metaKey||e.ctrlKey||e.altKey)return
      if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Space'].includes(e.code)){
        e.preventDefault()
      }
      if(!e.repeat){
        if(e.code==='KeyR')return void dropSkier(beacon?'@beacon':activeLandmark)
        if(e.code==='KeyB')return void (e.shiftKey?clearBeacon():setBeacon())
        if(e.code==='KeyT')return void dropSkier('Summit')
        if(e.code==='KeyF')return void feelUI.toggle()
        if(e.code==='KeyN')return void toggleNight()
        const n=['Digit1','Digit2','Digit3'].indexOf(e.code)
        if(n>=0)return void feelUI.pick(feelUI.skiIds[n])
        if(e.code==='Space'&&skier.isWipedOut())return void skier.standUp()
      }
      keys.add(e.code)
      return
    }
    if(document.activeElement!==canvas)return
    const delta={ArrowUp:[0,-60],ArrowDown:[0,60],ArrowLeft:[60,0],ArrowRight:[-60,0]}[e.key]
    if(delta){e.preventDefault();move(...delta)}
  })
  window.addEventListener('keyup',e=>{keys.delete(e.code)})
  window.addEventListener('blur',()=>{keys.clear();skiTouches.clear()})
}
start().catch(fail)
