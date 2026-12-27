import * as T from 'three'
import type {createAquarium} from './aquarium'
import {createCrawl, createRestSchedule, residentCrawlScale} from './crawl'
import type {createGroundHeight} from './ground'
import type {MantlePixels} from './mantleSkin'
import {populationLimit, sameResident, type Resident} from './populationStore'
import {prepareSkins} from './prepareSkins'
import {createSeaSlug} from './seaSlug'
import {species, type Species} from './species'
import {createSurfaceDrift, freeSurfaceOffset} from './surfaceDrift'
import {addSkinReflections} from './waterLight'

export type Crawl=ReturnType<typeof createCrawl>
type Model=Resident & ReturnType<typeof createSeaSlug>
export type Specimen=Model & {
  crawl?:Crawl
  drift?:ReturnType<typeof createSurfaceDrift>
  phase:number
  footPhase:number
  gait:number
  turn:number
  tailTurn:number
  probe:number
  id:string
  info:typeof species[Species]
}

// Place a new resident in the widest open stretch of its circular path.
function openPosition(progress:number[]) {
  if (!progress.length) return Math.random()
  progress.sort((a,b)=>a-b)
  let widest=0, middle=0
  for (let i=0;i<progress.length;i++) {
    const gap=(progress[i+1] ?? progress[0]+1)-progress[i]
    if (gap>widest) {
      widest=gap
      middle=(progress[i]+gap/2)%1
    }
  }
  return middle
}

export function createSpecimenFactory(aquarium:ReturnType<typeof createAquarium>,
  heightAt:ReturnType<typeof createGroundHeight>,moonReflection:T.Uniform<number>,reduced:MediaQueryList) {
  const start=Math.random()
  let waiting=new Map<number,Model>()

  function createModel({kind,number}:Resident,skin?:MantlePixels):Model {
    const model=createSeaSlug(number-1,kind,skin)
    model.slug.traverse(part => {
      if (!(part instanceof T.Mesh)) return
      part.castShadow = part.receiveShadow = true
      if (part.material instanceof T.MeshStandardMaterial) addSkinReflections(part.material,moonReflection)
    })
    return {...model,kind,number}
  }
  function place(model:Model,position:number,groundScale:number,surfaceTime:number,rest?:number):Specimen {
    const {slug,kind,number}=model
    const info=species[kind]
    const drift=kind==='dragon' ? createSurfaceDrift(slug,position,surfaceTime,aquarium.waterSurface.material.uniforms.phase) : undefined
    const crawl=drift ? undefined : createCrawl(slug,aquarium,position,rest,info.swims,groundScale)
    const phase=drift?.phase ?? position*2*Math.PI
    crawl?.advance(0)
    const gait=drift?.advance(0,reduced.matches) ?? 0
    model.poseBody(phase,reduced.matches ? .08 : .08+.92*gait,drift?.crossflow,0,0,0,{tailTurn:0})
    if (crawl) model.settleOnGround(heightAt)
    drift?.settle(model.footPosition)
    const id='#'+String(number).padStart(3,'0')
    return {...model, crawl, drift, phase, footPhase:phase, gait, turn:0, tailTurn:0, probe:0, id, info}
  }

  function initial(residents:Resident[],skins?:MantlePixels[]) {
    const groundCount=residents.filter(({kind})=>kind!=='dragon').length
    const groundScale=residentCrawlScale(groundCount)
    const surfaceCount=residents.length-groundCount
    const rests=createRestSchedule(groundCount)
    let groundIndex=0, surfaceIndex=0
    const specimens=residents.map((resident,i)=>{
      const model=createModel(resident,skins?.[i])
      if (resident.kind==='dragon') {
        const slot=Math.floor(surfaceIndex++*populationLimit/surfaceCount)
        return place(model,(start+slot/populationLimit)%1,groundScale,0)
      }
      const position=(start+groundIndex/groundCount)%1
      return place(model,position,groundScale,0,rests[groundIndex++])
    })
    return {specimens,groundScale}
  }

  // Finish building the entire batch before disturbing an ongoing spacing
  // transition. Its models may already be in the tank when the worker returns.
  async function prepare(saved:Resident[],live:readonly Specimen[]) {
    const inTank=(resident:Resident)=>live.some(specimen=>sameResident(specimen,resident))
    const missing=saved.filter(r=>!inTank(r) && waiting.get(r.number)?.kind!==r.kind)
    const pixels=await prepareSkins(missing).skins
    const skins=pixels && new Map(missing.map(({number},i)=>[number,pixels[i]]))
    const batch=new Map<number,Model>()
    try {
      for (const resident of saved) {
        if (inTank(resident)) continue
        const cached=waiting.get(resident.number)
        const model=cached && sameResident(cached,resident) ? cached
          : createModel(resident,skins?.get(resident.number))
        batch.set(resident.number,model)
      }
    } catch (error) {
      for (const [id,model] of batch) if (waiting.get(id)!==model) model.dispose()
      throw error
    }
    for (const [id,model] of waiting) if (batch.get(id)!==model) model.dispose()
    waiting=batch
  }

  // A changed roster needs new patrol slots even for models that are ready.
  function add(resident:Resident,next:readonly Specimen[],groundScale:number,surfaceTime:number,prey?:T.Vector3) {
    const position=resident.kind==='dragon'
      ? freeSurfaceOffset(start,next.flatMap(({drift})=>drift ? [drift.offset] : []),populationLimit,surfaceTime,prey)
      : openPosition(next.flatMap(({crawl})=>crawl ? [crawl.progress] : []))
    return place(waiting.get(resident.number)!,position,groundScale,surfaceTime)
  }
  return {initial,prepare,add,admit:()=>waiting.clear()}
}
