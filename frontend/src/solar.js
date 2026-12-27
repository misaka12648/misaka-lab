import { Ecliptic, HelioVector } from 'astronomy-engine'
export function solarPositions(date) {
  return Object.fromEntries(
    [
      'Mercury',
      'Venus',
      'Earth',
      'Mars',
      'Jupiter',
      'Saturn',
      'Uranus',
      'Neptune',
    ].map((name) => {
      const vector = HelioVector(name, date),
        { elon, elat } = Ecliptic(vector),
        au = vector.Length()
      return [
        name.toLowerCase(),
        {
          angle: (-elon * Math.PI) / 180,
          latitude: (elat * Math.PI) / 180,
          au,
          scale: 0.33 + (0.77 * Math.log(au / 0.3)) / Math.log(31 / 0.3),
        },
      ]
    }),
  )
}
