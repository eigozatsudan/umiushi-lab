import {createFishSchool} from '../../src/fish.ts'

// Replay the same choices of destination and pace without affecting the
// random stream used by the aquarium or the animals under observation.
export function schoolWithSeed(seed) {
  return createFishSchool(undefined,()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed/4294967296
  })
}
