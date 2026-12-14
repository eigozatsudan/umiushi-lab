export const populationLimit=12
export const blueBiteReach=.32

export function validResidentNumber(value:unknown,reserve=0):value is number {
  return typeof value==='number' && Number.isSafeInteger(value) && value>0 && value<Number.MAX_SAFE_INTEGER-reserve
}

export const species = {
  blue: {
    name: 'アオウミウシ', latin: 'Hypselodoris festiva', colors: '青・黄',
    swatch: ['#319de3','#f4c345'], swims: false,
  },
  dancer: {
    name: 'ミカドウミウシ', latin: 'Hexabranchus sanguineus', colors: '赤・白',
    swatch: ['#d94537','#ffedce'], swims: true,
  },
  leaf: {
    name: 'コノハミドリガイ', latin: 'Elysia marginata', colors: '黄緑・橙・黒',
    swatch: ['#bdc575','#ee9c3a'], swims: false,
  },
  dragon: {
    name: 'アオミノウミウシ', latin: 'Glaucus atlanticus', colors: '銀・青',
    swatch: ['#bfd6df','#2451a8'], swims: false,
  },
  anna: {
    name: 'アンナウミウシ', latin: 'Chromodoris annae', colors: '水色・橙',
    swatch: ['#65b4e8','#ffae39'], swims: false,
  },
  exoptata: {
    name: 'コリフェリナ・エクソプタータ', latin: 'Coryphellina exoptata', colors: '紫・白',
    swatch: ['#ad65c5','#fff1d5'], swims: false,
  },
  verconis: {
    name: 'タンバ・ベルコニス', latin: 'Tambja verconis', colors: '黄・青',
    swatch: ['#ead34b','#185ac5'], swims: false,
  },
} as const

export type Species = keyof typeof species
