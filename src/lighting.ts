export const lightingPresets = {
  day: {
    sky:0xc4f6ff, ground:0x79b1bd, ambient:1.12, sun:0xfff8e9, sunIntensity:1.26,
    waterLight:0xeafffc, waterIntensity:204, caustics:1.06, fog:0x1394af, density:.018, water:0xabece4, room:0xbcb5a6,
    shallow:0x26dbc3, deep:0x024888,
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
    sky:0x84aefa, ground:0x474f85, ambient:.63, sun:0x91bdff, sunIntensity:.92,
    waterLight:0x65d6ff, waterIntensity:176, caustics:.62, fog:0x154779, density:.031, water:0x79bce4, room:0x172b46,
    shallow:0x13558f, deep:0x020d2b,
    horizon:['#071331','#405c92'], hills:['#233864','#142441'],
    lamp:0xffb477, lampIntensity:2.8, shade:.42,
  },
}

export type LightingMode = keyof typeof lightingPresets

export function lightingForHour(hour:number): LightingMode {
  if (hour<6 || hour>=19) return 'night'
  if (hour>=17) return 'dusk'
  return 'day'
}
