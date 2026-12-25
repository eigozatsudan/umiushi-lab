export const populationLimit=12
export const blueBiteReach=.32

export function validResidentNumber(value:unknown,reserve=0):value is number {
  return typeof value==='number' && Number.isSafeInteger(value) && value>0 && value<Number.MAX_SAFE_INTEGER-reserve
}

export const species = {
  blue: {
    tip: '頭の触角と、背中で花のように開く鰓を見比べてみましょう。',
    name: 'アオウミウシ', latin: 'Hypselodoris festiva', colors: '青・黄',
    swatch: ['#319de3','#f4c345'], swims: false,
  },
  dancer: {
    tip: '泳ぎ出したら、頭から尾へ左右そろって伝わる外套膜の波に注目。',
    name: 'ミカドウミウシ', latin: 'Hexabranchus sanguineus', colors: '赤・白',
    swatch: ['#d94537','#ffedce'], swims: true,
  },
  leaf: {
    tip: '背中のひだを横から見ると、葉脈のような模様が見えます。',
    name: 'コノハミドリガイ', latin: 'Elysia marginata', colors: '黄緑・橙・黒',
    swatch: ['#bdc575','#ee9c3a'], swims: false,
  },
  dragon: {
    tip: '普段は水面に漂います。前の突起で水をかくときは、頭から尾へ伝わるしなりに注目。',
    name: 'アオミノウミウシ', latin: 'Glaucus atlanticus', colors: '銀・青',
    swatch: ['#bfd6df','#2451a8'], swims: false,
  },
  anna: {
    tip: '上から見ると、水色の背中を囲む黒い帯がよく見えます。',
    name: 'アンナウミウシ', latin: 'Chromodoris annae', colors: '水色・橙',
    swatch: ['#65b4e8','#ffae39'], swims: false,
  },
  exoptata: {
    tip: '起こしてみましょう。背中の突起が先の方から内側に曲がります。',
    name: 'コリフェリナ・エクソプタータ', latin: 'Coryphellina exoptata', colors: '紫・白',
    swatch: ['#ad65c5','#fff1d5'], swims: false,
  },
  verconis: {
    tip: '黄色い背中の青い斑点は、個体ごとに並び方が違います。',
    name: 'タンバ・ベルコニス', latin: 'Tambja verconis', colors: '黄・青',
    swatch: ['#ead34b','#185ac5'], swims: false,
  },
} as const

export type Species = keyof typeof species
