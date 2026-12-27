import * as T from 'three'
import { atlas } from './atlas'
export function stellarScene(scene: T.Group) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!,
    gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [i, c] of [
    '#fff',
    '#ffffff66',
    '#ffffff19',
    '#ffffff06',
    '#ffffff00',
  ].entries())
    gradient.addColorStop([0, 0.08, 0.28, 0.62, 1][i], c)
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 128, 128)
  const glow = new T.CanvasTexture(canvas)
  const nodes = atlas.map((row, l) =>
    row.map(({ kind, color }, i) => {
      const group = new T.Group()
      scene.add(group)
      group.visible = false
      let seed = 431 + l * 19 + i
      const random = () =>
        (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
      const disk = ['ring', 'disk', 'hole', 'spiral'].includes(kind),
        cloud = kind === 'cloud',
        hole = kind === 'hole',
        candidate = kind === 'candidate'
      const points = [],
        colors = []
      for (let k = 0; k < (l ? 3400 : 0); k++) {
        const r =
          hole || kind === 'ring'
            ? 0.64 + random() * 0.34
            : Math.pow(random(), cloud ? 0.65 : 1.45)
        const a =
          kind === 'spiral'
            ? (k % 2) * Math.PI + r * 6 + random() * 0.45
            : random() * Math.PI * 2
        const z = (random() + random() + random() - 1.5) * (disk ? 0.055 : r)
        const wave = cloud ? 1 + 0.28 * Math.sin(5 * a + r * 3) : 1
        points.push(
          r * Math.cos(a) * wave,
          r * Math.sin(a) * wave * (kind === 'oval' ? 0.53 : 1),
          z,
        )
        const tint = new T.Color(color)
          .lerp(new T.Color(0xffffff), random() ** 5)
          .multiplyScalar(0.3 + random() * 0.85)
        colors.push(tint.r, tint.g, tint.b)
      }
      const geo = new T.BufferGeometry()
      geo.setAttribute('position', new T.Float32BufferAttribute(points, 3))
      geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
      const material = new T.PointsMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        sizeAttenuation: false,
      })
      const field = new T.Points(geo, material)
      group.add(field)
      if (disk) field.rotation.x = kind === 'spiral' ? 0.32 : 1.2
      if (hole || candidate) {
        const ball = new T.Mesh(
          new T.SphereGeometry(hole ? 0.42 : 0.72, 48, 32),
          new T.MeshStandardMaterial({
            color: hole ? 0x010104 : 0x9671cd,
            roughness: 0.72,
          }),
        )
        group.add(ball)
        if (candidate) field.visible = false
      }
      for (let j = 0; j < (cloud ? 18 : 1); j++) {
        const sprite = new T.Sprite(
          new T.SpriteMaterial({
            map: glow,
            color,
            transparent: true,
            depthWrite: false,
            blending: T.AdditiveBlending,
            opacity: cloud ? 0.55 : 0.95,
          }),
        )
        sprite.scale.setScalar(cloud ? 1.4 : 3.4)
        if (cloud)
          sprite.position.set(random() * 1.35 - 0.68, random() * 1.35 - 0.68, 0)
        else sprite.position.z = -0.8
        group.add(sprite)
      }
      group.rotation.z = (i - 2) * 0.22
      return { group, field }
    }),
  )
  return {
    nodes,
    dispose() {
      glow.dispose()
      scene.traverse((o) => {
        if (o instanceof T.Sprite) o.material.dispose()
      })
      for (const row of nodes)
        for (const { group } of row)
          group.traverse((o) => {
            if (o instanceof T.Points || o instanceof T.Mesh)
              o.geometry.dispose()
          })
    },
  }
}
