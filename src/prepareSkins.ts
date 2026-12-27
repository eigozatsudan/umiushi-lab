import type {Resident} from './populationStore'
import type {MantlePixels} from './mantleSkin'

export function prepareSkins(residents:Resident[]) {
  if (!residents.length || typeof Worker==='undefined') return {}
  let worker:Worker
  try {
    worker=new Worker(new URL('./mantleWorker.ts',import.meta.url),{type:'module'})
  } catch {
    return {}
  }
  // Yield briefly so the browser can start fetching the worker module
  // before the main thread is busy building the reef.
  const started=new Promise<void>(resolve=>{
    worker.addEventListener('message',()=>resolve(),{once:true})
    worker.addEventListener('error',()=>resolve(),{once:true})
    window.setTimeout(resolve,150)
  })
  const skins=new Promise<MantlePixels[]|undefined>(resolve=>{
    const timer=window.setTimeout(()=>finish(),5000)
    function finish(data?:MantlePixels[]) {
      window.clearTimeout(timer)
      worker.terminate()
      resolve(data)
    }
    worker.onmessage=event=>{if (event.data) finish(event.data)}
    worker.onerror=event=>{event.preventDefault();finish()}
    worker.onmessageerror=()=>finish()
    try { worker.postMessage(residents) } catch { finish() }
  })
  return {started,skins}
}
