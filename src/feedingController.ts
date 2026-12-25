import * as T from 'three'
import type {createAquarium} from './aquarium'
import type {createGroundHeight} from './ground'
import type {Specimen} from './specimenManager'
import {canReachSponge, createSpongeMeal, createSurfaceMeal, spongeSpot} from './feeding'
import {residentRadius} from './feedingRoute'

type SpongeMeal=ReturnType<typeof createSpongeMeal>
type SurfaceMeal=NonNullable<ReturnType<typeof createSurfaceMeal>>

export function createFeedingController(aquarium:ReturnType<typeof createAquarium>,heightAt:ReturnType<typeof createGroundHeight>,
  specimens:Specimen[],groundResidents:T.Group[],surfaceSwimmers:T.Group[],
  surfaceSwimmer:()=>Specimen|undefined,select:(specimen:Specimen)=>void,selected:()=>Specimen|undefined) {
  // Keep the tap target stable as meals are placed, replaced and eaten.
  const food=new T.Group()
  aquarium.tank.add(food)
  let sponge:{eater:Specimen, meal:SpongeMeal, point:T.Vector3, retryIn:number}|undefined
  let jelly:{eater:Specimen, meal:SurfaceMeal}|undefined
  let adjusting=false
  const feedMenu=document.querySelector<HTMLDetailsElement>('#feed-menu')!
  const spongeStatus=document.getElementById('sponge-status')!
  const wakeStatus=document.getElementById('wake-status')!
  const preyStatus=document.getElementById('prey-status')!
  const spongeHint=document.getElementById('sponge-hint')!
  const rockButtons=Array.from(feedMenu.querySelectorAll<HTMLButtonElement>('[data-rock]'))
  const floatPrey=document.querySelector<HTMLButtonElement>('#float-prey')!
  const feedingRocks=[aquarium.leftRock,aquarium.centerRock,aquarium.rightRock]
  const rockPrompt='カイメンを置くには、水槽内の大きな岩か岩のボタンを選んでください。'
  function setStatus(element:HTMLElement,message:string) {
    // The wake button briefly echoes the selected animal's feeding status.
    if (element.textContent && wakeStatus.textContent===element.textContent) wakeStatus.textContent=message
    element.textContent=message
  }
  feedMenu.addEventListener('toggle',()=>{
    if (feedMenu.open && feedMenu.closest('.observation-controls')) feedMenu.scrollIntoView({block:'nearest'})
    if (!feedMenu.open && spongeStatus.textContent===rockPrompt) spongeStatus.textContent=''
  })
  function showEater(eater:Specimen) {
    const fromMenu=feedMenu.contains(document.activeElement)
    feedMenu.open=false
    refreshFood()
    select(eater)
    if (fromMenu) document.getElementById('focus')!.focus({preventScroll:true})
    if (feedMenu.closest('.observation-controls')) document.getElementById('viewport')!.scrollIntoView({block:'nearest'})
  }
  function refreshSpongeStatus(deferred=false) {
    if (!sponge) return
    const {eater,meal}=sponge
    const messages={
      approaching:' アオウミウシがカイメンに向かっています。',
      eating:' がカイメンを食べています。',
      retrying:' はいったん元の道に戻ります。',
      returning:' が食べ終えて、元の道に戻っています。',
      unreachable:' の口が届かなかったため、給餌を終了しました。別の場所にカイメンを置けます。',
      finished:' がいつもの道に戻りました。',
    }
    setStatus(spongeStatus,deferred ? eater.id+' が巡回路に戻ってから、新しい構成を水槽に反映します。'
      : adjusting ? '個体が間隔を空けている間、カイメンの給餌を一時停止しています。'
      : eater.id+(meal.stage==='approaching' && meal.waiting ? ' はカイメンへの通り道が空くのを待っています。' : messages[meal.stage]))
  }

  function refreshFood() {
    const hasBlue=specimens.some(specimen=>specimen.kind==='blue')
    for (const button of rockButtons) button.disabled=adjusting || !hasBlue || (!!sponge && !sponge.meal.waiting)
    spongeHint.textContent=!hasBlue ? 'カイメンを食べるアオウミウシがいません。'
      : adjusting ? '個体が間隔を空けています。移動が終わるとカイメンを置けます。'
      : sponge?.meal.waiting ? '通り道が空くのを待っています。別の岩に置き直せます。'
      : sponge ? 'アオウミウシの給餌中です。' : '水槽の岩か下のボタンを選んでください。'
    floatPrey.disabled=!!jelly || !specimens.some(specimen=>specimen.drift)
  }

  function updateRoster(spacing:boolean) {
    for (const feeding of [sponge,jelly]) {
      if (feeding && !specimens.includes(feeding.eater)) {
        feeding.meal.dispose()
        const status=feeding===sponge ? spongeStatus : preyStatus
        status.textContent=feeding.eater.id+' が水槽から離れたため、給餌を終了しました。'
        if (feeding===sponge) sponge=undefined
        else jelly=undefined
      }
    }
    adjusting=spacing
    refreshSpongeStatus()
    refreshFood()
  }

  function blueByDistance(point:T.Vector3) {
    const distance=(s:Specimen)=>Math.hypot(s.slug.position.x-point.x,s.slug.position.z-point.z)
    return specimens.filter(specimen=>specimen.kind==='blue').sort((a,b)=>distance(a)-distance(b))
  }
  function reconsiderSponge(seconds:number) {
    if (adjusting || !sponge?.meal.waiting || (sponge.retryIn-=seconds)>0) return
    sponge.retryIn=.5
    const {meal,eater,point}=sponge
    const next=blueByDistance(point).find(candidate=>meal.tryEater(candidate.slug))
    if (!next) return
    sponge.eater=next
    refreshSpongeStatus()
    refreshFood()
    if (selected()===eater) select(next)
  }
  function placeSponge(points:T.Vector3[]) {
    if (adjusting || (sponge && !sponge.meal.waiting)) return
    sponge?.meal.dispose()
    sponge=undefined
    const {feedingObstacles}=aquarium
    let point=points[0], eater=blueByDistance(point)[0]
    if (!eater) return
    for (const spot of points) {
      const reachable=blueByDistance(spot).find(candidate=>canReachSponge(candidate.slug,spot,groundResidents,feedingObstacles))
      if (reachable) {
        point=spot
        eater=reachable
        break
      }
    }
    const meal=createSpongeMeal(eater.slug,point,heightAt,groundResidents,feedingObstacles)
    sponge={eater,meal,point,retryIn:.5}
    food.add(meal.food)
    showEater(eater)
    refreshSpongeStatus()
  }
  for (const button of rockButtons) {
    const rock=aquarium[button.dataset.rock as 'leftRock'|'centerRock'|'rightRock']
    button.onclick=()=>{
      // Prefer a clear patch so the sponge doesn't appear under a resting animal.
      const spots=[rock.position]
      const probe=new T.Raycaster(undefined,new T.Vector3(0,-1,0))
      for (let i=0;i<8;i++) {
        const a=i*Math.PI/4
        const point=rock.localToWorld(new T.Vector3(.55*Math.cos(a),0,.55*Math.sin(a)))
        probe.ray.origin.set(point.x,4,point.z)
        const hit=probe.intersectObjects(aquarium.surfaces)[0]
        if (hit?.object===rock) spots.push(hit.point)
      }
      const occupied=(point:T.Vector3)=>groundResidents.some(resident=>
        Math.hypot(point.x-resident.position.x,point.z-resident.position.z)<residentRadius(resident)+.30)
      placeSponge(spots.sort((a,b)=>Number(occupied(a))-Number(occupied(b))))
    }
  }
  floatPrey.onclick=()=>{
    const eater=surfaceSwimmer()
    if (!eater?.drift || jelly) return
    const meal=createSurfaceMeal(eater.slug,eater.drift.progress,surfaceSwimmers)
    if (!meal) {
      preyStatus.textContent='水面が混み合っています。少し待ってから餌を浮かべてください。'
      return
    }
    jelly={eater,meal}
    food.add(meal.food)
    showEater(eater)
    preyStatus.textContent=eater.id+' アオミノウミウシの先にクラゲを浮かべました。'
  }

  function handleTap(hit?:T.Intersection) {
    if (!feedMenu.open) return false
    if (adjusting && hit && feedingRocks.some(rock=>rock===hit.object)) return true
    if (rockButtons[0].disabled) return false
    if (hit && feedingRocks.some(rock=>rock===hit.object)) {
      const eater=blueByDistance(hit.point)[0]
      placeSponge([spongeSpot(hit.point,hit.object.position,heightAt,eater.slug.scale.x)])
    }
    else if (!sponge) spongeStatus.textContent=rockPrompt
    return true
  }

  function statusFor(specimen:Specimen) {
    if (sponge?.eater===specimen) return spongeStatus.textContent
    if (jelly?.eater===specimen) return preyStatus.textContent
  }
  function cancelSponge() {
    sponge?.meal.dispose()
    sponge=undefined
    spongeStatus.textContent='カイメンの周りに個体を配置する場所がないため、給餌を終了しました。'
    refreshFood()
  }

  function advanceJelly(specimen:Specimen,meal:SurfaceMeal,seconds:number,progress:number,reduced:boolean) {
    const prior=meal.stage
    const grasp=meal.advance(seconds,progress,reduced)
    if (prior!==meal.stage && meal.stage==='eating') setStatus(preyStatus,specimen.id+' が突起でクラゲを抱えて食べています。')
    if (meal.stage==='finished') {
      meal.dispose()
      jelly=undefined
      refreshFood()
      setStatus(preyStatus,specimen.id+' がクラゲを食べ終えました。')
    }
    return grasp
  }

  // The mouth position is only available after fitting the body to the ground.
  function graze(specimen:Specimen,grazing:SpongeMeal,seconds:number,priorGround:SpongeMeal['stage'],wasWaiting:boolean) {
    grazing.graze(seconds,specimen.mouthPosition,specimen.poseBite)
    if (wasWaiting!==grazing.waiting || priorGround!==grazing.stage) {
      refreshSpongeStatus()
      if (grazing.stage==='finished' || grazing.stage==='unreachable') {
        grazing.dispose()
        sponge=undefined
      }
      refreshFood()
    }
  }
  return {food,updateRoster,handleTap,statusFor,refreshSpongeStatus,cancelSponge,reconsiderSponge,advanceJelly,graze,
    get sponge(){return sponge},get jelly(){return jelly}}
}
