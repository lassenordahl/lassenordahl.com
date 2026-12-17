import * as T from 'three'
import {unpack} from './core.mjs'
import {build} from './world.mjs'
import {parseSeed} from "./terrain.mjs"
import {plantBatches} from './trees.mjs'
import {stream} from './stream.mjs'
import {aim,coordinates,landmark,presets,railHeight} from './rail.mjs'

const $=s=>document.querySelector(s)
const canvas=$('canvas'),status=$('output')
function fail(error){
  console.error(error)
  status.hidden=false
  status.textContent='Mountain unavailable. Reload to retry.'
}

async function start(){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,premultipliedAlpha:false})
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,1,.05,150)
  scene.background=new T.Color(0xceddef)
  const seed=parseSeed(new URLSearchParams(location.search).get('seed'))
  const response=await fetch('./winter.bin')
  if(!response.ok)throw Error(response.status)
  const core=await response.arrayBuffer()
  const buffer=seed===178?core:await new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'})
    worker.onmessage=({data})=>{worker.terminate();resolve(data)}
    worker.onerror=error=>{worker.terminate();reject(error)}
    worker.postMessage({core,seed},[core])
  })
  const {geometry,axis}=unpack(buffer)
  const {surface,ground,trees:sites,animate,landmarks}=await build(renderer,scene,geometry,seed)
  const groves=new Map([['core',sites]])
  const trees=plantBatches(scene,groves,sites.length)
  const height=railHeight(axis,surface,seed)
  const views={...presets}
  if(seed!==178)for(const [name,p] of Object.entries(landmarks)){
    if(p)views[name]=[p.x,p.z,presets[name][2]]
    else delete views[name]
  }
  let frame=0,last=0,failed=false,idleTimer,idleFrame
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
    goal.distance=Math.min(14,Math.max(3,d))
    slider.value=goal.distance
    $('#value').textContent=goal.distance.toFixed(1)
    request()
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
  function draw(now){
    frame=0
    if(failed)return
    const dt=Math.min(40,now-last)
    last=now
    const next={...current}
    let moving=false
    for(const k of ['radius','angle','distance']){
      const gap=goal[k]-current[k]
      if(Math.abs(gap)<1e-5)next[k]=goal[k]
      else {
        moving=true
        next[k]+=gap*(-Math.expm1(-dt/75))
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
      if(failed)return
      render(now)
      idleTimer=setTimeout(idle,33)
    })
  }

  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w||!h)return
    renderer.setPixelRatio(Math.min(devicePixelRatio,2,1500/Math.max(w,h)))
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
    button.onclick=()=>select({...landmark(name,views),distance:goal.distance})
    $('nav').append(button)
  }
  $('#reset').onclick=()=>select(landmark('Chute',views))
  slider.oninput=()=>distance(slider.valueAsNumber)
  const params=new URLSearchParams(location.hash.slice(1))
  const radius=parseFloat(params.get('r')),angle=parseFloat(params.get('a')),d=parseFloat(params.get('d'))
  select(radius>=0&&radius<=100000&&Number.isFinite(angle)&&d>=3&&d<=14?
    {radius,angle:angle%(2*Math.PI),distance:d}:landmark('Chute',views))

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
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId,e)
  }
  canvas.onpointermove=e=>{
    const prev=pointers.get(e.pointerId)
    if(!prev)return
    const before=pointers.size===2?span():0
    pointers.set(e.pointerId,e)
    if(before)distance(goal.distance*before/span())
    else if(pointers.size===1)move(e.x-prev.x,prev.y-e.y)
  }
  canvas.onlostpointercapture=canvas.onpointercancel=canvas.onpointerup=e=>pointers.delete(e.pointerId)
  canvas.addEventListener('wheel',e=>{
    e.preventDefault()
    const scale=e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1
    if(e.ctrlKey||e.metaKey)distance(goal.distance*Math.exp(e.deltaY*scale*.005))
    else move(-e.deltaX*scale,e.deltaY*scale)
  },{passive:false})
  canvas.onkeydown=e=>{
    const delta={ArrowUp:[0,-60],ArrowDown:[0,60],ArrowLeft:[60,0],ArrowRight:[-60,0]}[e.key]
    if(delta){e.preventDefault();move(...delta)}
  }
}
start().catch(fail)
