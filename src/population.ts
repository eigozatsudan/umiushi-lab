import {species, type Species} from './species'
import {InvalidPopulationError, PopulationNumberLimitError, populationLimit, readPopulation, sameRoster,
  type Resident, type PopulationOperation} from './populationStore'

export function setupPopulationEditor(residents:Resident[],selectedNumber:()=>number|undefined,
  reconcile:(saved:Resident[])=>void|Promise<void>, spacing=()=>false) {
  const notice=document.getElementById('population-notice')!
  const channel=typeof BroadcastChannel==='function' ? new BroadcastChannel('umiushi-population') : undefined
  const list=document.getElementById('population-editor')!
  const total=document.getElementById('population-total')!
  const count=document.getElementById('population-count')!
  const recover=document.querySelector<HTMLButtonElement>('#population-recover')!
  const retry=document.querySelector<HTMLButtonElement>('#population-retry')!
  recover.onclick=()=>enqueue('recover')
  retry.onclick=()=>enqueue()
  // The scene may be showing a fallback roster until the first successful read.
  let state:'loading'|'ready'|'unavailable'|'invalid'='loading'
  let committed=residents
  let busy=false, readAgain=false
  let message='', editError=''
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
    recover.hidden=state!=='invalid'
    recover.disabled=busy
    retry.hidden=state!=='unavailable'
    retry.disabled=busy
    for (const {kind,value,minus,plus} of rows) {
      const quantity=committed.filter(resident=>resident.kind===kind).length
      value.textContent=quantity+'匹'
      minus.disabled=state!=='ready' || busy || quantity===0
      plus.disabled=state!=='ready' || busy || committed.length>=populationLimit
    }
    total.textContent='合計 '+committed.length+' / '+populationLimit+'匹'
    count.textContent=String(residents.length)
    const placed=sameRoster(committed,residents)
    const pending=spacing() ? '構成を保存しました。個体がゆっくり間隔を空けています。'
      : '構成を保存しました。給餌中の個体が巡回路に戻ると、水槽に反映されます。'
    notice.textContent=state==='loading' ? '保存した構成を確認中です。読み込みが終わると個体数を変更できます。'
      : message || editError || (placed ? '' : pending)
  }
  function storageFailure(error:unknown,edit?:PopulationOperation) {
    message=''
    if (error instanceof InvalidPopulationError) {
      state='invalid'
      notice.closest('details')!.open=true
      message='保存された構成に不整合があります。元のデータを退避し、新しい個体番号で初期の9匹に戻せます。'
    } else if (error instanceof PopulationNumberLimitError) {
      editError='個体番号が上限に達したため、これ以上追加できません。保存した構成はそのままです。'
    } else if (edit) {
      editError='保存できなかったため、変更を反映できませんでした。もう一度お試しください。'
    } else {
      state='unavailable'
      message='保存した構成を読み込めませんでした。再読み込みが完了するまで個体数は変更できません。'
    }
  }
  async function synchronize(edit?:PopulationOperation) {
    try {
      committed=await readPopulation(edit,()=>{
        message='観察履歴の個体番号を確認しています。旧版の水槽を開いている場合は、そのタブを閉じてください。'
        refresh()
      })
    } catch (error) {
      storageFailure(error,edit)
      return
    }
    // Once committed, other tabs can load the new roster even if this tab
    // cannot build the models. A retry must only read, never repeat the edit.
    if (edit) channel?.postMessage('changed')
    if (edit || state!=='ready') editError=''
    try {
      await reconcile(committed)
      state='ready'
      message=''
    } catch {
      state='unavailable'
      message='保存した構成を水槽に反映できませんでした。「保存した構成を再読み込み」で再試行できます。'
    }
  }
  async function enqueue(edit?:PopulationOperation) {
    if (busy) {
      // Notifications carry no data. One fresh read covers a burst received
      // while the worker paints a batch, regardless of notification order.
      if (!edit) readAgain=true
      return
    }
    if (edit && state!==(edit==='recover' ? 'invalid' : 'ready')) return
    busy=true
    if (edit) message='個体数の変更を保存しています…'
    refresh()
    try {
      await synchronize(edit)
      while (readAgain) {
        readAgain=false
        await synchronize()
      }
    } finally {
      busy=false
      refresh()
    }
  }
  if (channel) channel.onmessage=()=>enqueue()
  window.addEventListener('pageshow',()=>enqueue())
  document.addEventListener('visibilitychange',()=>{if (!document.hidden) enqueue()})
  enqueue()
  return refresh
}
