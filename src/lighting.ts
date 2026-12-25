export const lightingPresets = {
  day: {
    sky:0xbdefff, ground:0x75a6b6, ambient:1.12, sun:0xfff8e9, sunIntensity:1.12,
    waterLight:0xeafffc, waterIntensity:180, caustics:.91, fog:0x268da0, density:.021, water:0xbcefea, room:0xbcb5a6,
    shallow:0x35cbd7, deep:0x023666,
    horizon:['#a9d1e2','#f6e5bc'], hills:['#a4b6ae','#718f84'],
    lamp:0xffedcd, lampIntensity:25, shade:.06,
  },
  dusk: {
    sky:0xcab9cd, ground:0xa5847d, ambient:1.04, sun:0xffc390, sunIntensity:.82,
    waterLight:0xffb469, waterIntensity:202, caustics:.48, fog:0x987e82, density:.030, water:0xeab9a1, room:0xb99b92,
    shallow:0xc89a91, deep:0x293e59,
    horizon:['#9984ac','#ffc088'], hills:['#ac8585','#786775'],
    lamp:0xffbc87, lampIntensity:16, shade:.10,
  },
  night: {
    sky:0x9bbdee, ground:0x58637c, ambient:.72, sun:0xbfdaff, sunIntensity:.86,
    waterLight:0x83d6ff, waterIntensity:127, caustics:0, fog:0x193552, density:.036, water:0x67899c, room:0x354454,
    shallow:0x236899, deep:0x03132b,
    horizon:['#293b5c','#67738b'], hills:['#404f64','#2a3848'],
    lamp:0xffb477, lampIntensity:2.8, shade:.42,
  },
}

export type LightingMode = keyof typeof lightingPresets

export function lightingForHour(hour:number): LightingMode {
  if (hour<6 || hour>=19) return 'night'
  if (hour>=17) return 'dusk'
  return 'day'
}
