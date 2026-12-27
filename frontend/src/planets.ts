export const bodies = [
  { key: 'earth', name: '地球', axis: 23.4 },
  { key: 'mars', name: '火星', axis: 25.2 },
  { key: 'jupiter', name: '木星', axis: 3.1 },
  { key: 'neptune', name: '海王星', axis: 28.3 },
  { key: 'saturn', name: '土星', axis: 26.7 },
  { key: 'mercury', name: '水星', axis: 0 },
  { key: 'venus', name: '金星', axis: 177.4 },
  { key: 'uranus', name: '天王星', axis: 97.8 },
]
export function planetFor(level: number, index: number) {
  return bodies[(level * 2 + index) % bodies.length]
}
