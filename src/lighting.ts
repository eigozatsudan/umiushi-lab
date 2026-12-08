export const lightingPresets = {
  day: {
    sky:0xe1ffff, ground:0x91a6aa, ambient:1.35, sun:0xfff4d5, sunIntensity:1.15,
    waterLight:0xfff2d7, waterIntensity:148, caustics:.70, fog:0x3d858a, density:.024, water:0xbce3de, room:0xbcb5a6,
    horizon:['#a9d1e2','#f6e5bc'], hills:['#a4b6ae','#718f84'],
    lamp:0xffedcd, lampIntensity:25, shade:.06,
  },
  dusk: {
    sky:0xcab9cd, ground:0xa5847d, ambient:1.04, sun:0xffc390, sunIntensity:.82,
    waterLight:0xffac68, waterIntensity:175, caustics:.48, fog:0x987e82, density:.030, water:0xeab9a1, room:0xb99b92,
    horizon:['#9984ac','#ffc088'], hills:['#ac8585','#786775'],
    lamp:0xffbc87, lampIntensity:16, shade:.10,
  },
  night: {
    sky:0x9bbdee, ground:0x58637c, ambient:.72, sun:0xbfdaff, sunIntensity:.86,
    waterLight:0xaad4ff, waterIntensity:93, caustics:0, fog:0x193552, density:.036, water:0x67899c, room:0x354454,
    horizon:['#293b5c','#67738b'], hills:['#404f64','#2a3848'],
    lamp:0xffb477, lampIntensity:1.1, shade:.055,
  },
}

export type LightingMode = keyof typeof lightingPresets

export function lightingForHour(hour:number): LightingMode {
  if (hour<6 || hour>=19) return 'night'
  if (hour>=17) return 'dusk'
  return 'day'
}
