import {species, type Species} from './species'
import {populationLimit, readPopulation, type Resident, type PopulationEdit} from './populationStore'

export function setupPopulationEditor(residents:Resident[],selectedNumber:()=>number|undefined,
  reconcile:(saved:Resident[])=>void) {
  const notice=document.getElementById('population-notice')!
  const channel=typeof BroadcastChannel==='function' ? new BroadcastChannel('umiushi-population') : undefined
  const list=document.getElementById('population-editor')!
  const total=document.getElementById('population-total')!
  const count=document.getElementById('population-count')!
  const rows=(Object.keys(species) as Species[]).map(kind=>{
    const name=species[kind].name
    const row=document.createElement('div')
    const label=document.createElement('span')
    label.textContent=name
    const value=document.createElement('span')
    value.className='quantity'
    const step=(delta:1|-1)=>{
      const button=document.createElement('button')
      button.type='button'
      button.textContent=delta===1 ? '＋' : '−'
      button.setAttribute('aria-label',name+'を1匹'+(delta===1 ? '増やす' : '減らす'))
      button.onclick=()=>enqueue({kind,delta,selected:selectedNumber()})
      return button
    }
    const minus=step(-1), plus=step(1)
    row.append(label,minus,value,plus)
    list.append(row)
    return {kind,value,minus,plus}
  })
  function refresh() {
    for (const {kind,value,minus,plus} of rows) {
      const quantity=residents.filter(resident=>resident.kind===kind).length
      value.textContent=quantity+'匹'
      minus.disabled=quantity===0
      plus.disabled=residents.length>=populationLimit
    }
    total.textContent='合計 '+residents.length+' / '+populationLimit+'匹'
    count.textContent=String(residents.length)
  }
  // Read the committed state on every notification, even if messages arrive out of order.
  let queue=Promise.resolve()
  let lastEditFailed=false
  function enqueue(edit?:PopulationEdit) {
    queue=queue.then(async ()=>{
      let saved:Resident[]
      try {
        saved=await readPopulation(edit)
      } catch {
        if (edit) lastEditFailed=true
        notice.textContent=edit ? '保存できなかったため、変更を反映できませんでした。もう一度お試しください。'
          : '保存した構成を読み込めませんでした。'
        return
      }
      if (edit || !lastEditFailed) notice.textContent=''
      if (edit) lastEditFailed=false
      reconcile(saved)
      refresh()
      if (edit) channel?.postMessage('changed')
    })
  }
  if (channel) channel.onmessage=()=>enqueue()
  window.addEventListener('pageshow',()=>enqueue())
  document.addEventListener('visibilitychange',()=>{if (!document.hidden) enqueue()})
  refresh()
  enqueue()
}
