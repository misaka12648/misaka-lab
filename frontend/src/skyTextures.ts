export const portraits = ['memory', 'andromeda', 'whirlpool', 'sombrero']
export const skyTextures = Object.fromEntries(
  ['lens', 'dust', 'gas', ...portraits].map((name) => [
    name,
    `/sky/${name}.webp`,
  ]),
)
