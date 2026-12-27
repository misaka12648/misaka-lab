import * as T from 'three'
import { orbit, hidden, layout } from './orbit.js'
import { planetFor } from './planets'
import { solarPositions } from './solar.js'
import { atlas } from './atlas'
import { stellarScene } from './stellar'
import { stardust } from './stardust'
import { placeLabels, type Marker } from './labels'

const { PI, sin, cos, min, max } = Math
const geometry = new T.PlaneGeometry(1, 1)
const sphere = new T.SphereGeometry(1, 64, 40)
const planetColors = [
  0x5999ce, 0xd38964, 0xe7bf93, 0x547ecc, 0xe7ce91, 0xbab3aa,
]
import { portraits, skyTextures } from './skyTextures'

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useTexture } from '@react-three/drei'
import { useMemo, useEffect, useState } from 'react'
import type { Galaxy } from './api'
import { cameraState, reduced, useView } from './store'
function makeWorld(groups: Galaxy[], maps: Record<string, T.Texture>) {
  const scene = new T.Group()
  const stellar = stellarScene(scene)
  const dust = stardust(scene)
  for (const tex of Object.values(maps)) tex.colorSpace = T.SRGBColorSpace
  function mesh(shape: T.BufferGeometry, props: T.MeshBasicMaterialParameters) {
    const o = new T.Mesh(shape, new T.MeshBasicMaterial(props))
    scene.add(o)
    return o
  }
  function light(name: string, opacity = 1) {
    return mesh(geometry, {
      map: maps[name],
      blending: T.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      opacity,
      side: T.DoubleSide,
      forceSinglePass: true,
    })
  }
  const sky = mesh(geometry, {
    map: maps.lens,
    depthWrite: false,
    transparent: true,
  })
  sky.renderOrder = -2
  sky.material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      vec2 edge=smoothstep(vec2(0.),vec2(.11),min(vMapUv,1.-vMapUv));
      diffuseColor.a*=edge.x*edge.y;`,
    )
  }
  sky.position.z = -8000
  const horizon = mesh(sphere, { color: 0x010207 })
  const disk = ['dust', 'gas'].map((name) => light(name))
  const center = light(groups[0].id)
  // 原图已投影成扁盘。先恢复盘面坐标，再由父物体施加固定倾角。
  const surface = document.createElement('canvas')
  surface.width = surface.height = 1024
  const ctx = surface.getContext('2d')!,
    image = maps.andromeda.image as HTMLImageElement
  ctx.drawImage(
    image,
    0,
    image.height * 0.285,
    image.width,
    image.height * 0.43,
    0,
    0,
    1024,
    1024,
  )
  const fade = ctx.createRadialGradient(512, 512, 370, 512, 512, 510)
  fade.addColorStop(0, '#0000')
  fade.addColorStop(1, '#000')
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, 1024, 1024)
  const spiral = new T.CanvasTexture(surface)
  spiral.colorSpace = T.SRGBColorSpace
  const plane = new T.Group()
  scene.add(plane)
  plane.add(center)
  const galaxies = portraits.map((name) => light(name))
  const shade = galaxies.map(() => {
    const mask = mesh(geometry, {
      transparent: true,
      color: 0x010409,
      depthWrite: false,
    })
    mask.renderOrder = 1
    mask.material.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'varying vec2 diskUV;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n diskUV=uv;',
        )
      shader.fragmentShader =
        'varying vec2 diskUV;\n' +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          'diffuseColor.a*=.68*(1.-smoothstep(.04,.49,length(diskUV-.5)));\n#include <opaque_fragment>',
        )
    }
    return mask
  })
  // 星核为主光源，保留少量环境光以辨认背光面的轮廓。
  const sun = new T.PointLight(0xfff2df, 3.6, 0, 0)
  scene.add(sun, new T.AmbientLight(0xc9dbff, 0.46))
  const ring = new T.RingGeometry(1.2, 2.15, 128)
  const pos = ring.attributes.position
  for (let i = 0; i < pos.count; i++)
    ring.attributes.uv.setXY(
      i,
      (Math.hypot(pos.getX(i), pos.getY(i)) - 1.2) / 0.95,
      0.5,
    )
  const rings = mesh(ring, {
    color: 0xe7ce91,
    opacity: 0.55,
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
  })
  const clouds = mesh(sphere, {
    transparent: true,
    opacity: 0.53,
    blending: T.AdditiveBlending,
    depthWrite: false,
  })
  const planets = Array.from(
    { length: max(...groups.map((x) => x.planets.length)) },
    (_, i) => {
      const o = new T.Mesh(
        sphere,
        new T.MeshLambertMaterial({ color: planetColors[i] }),
      )
      scene.add(o)
      return o
    },
  )
  // 只有银河系使用这些贴图。单张加载失败时保留受光的底色和点击入口。
  const solarTextures = new Map<string, T.Texture>()
  let solarActive = false
  let disposed = false
  function loadSolarTextures() {
    if (disposed) return
    const loader = new T.TextureLoader()
    function load(
      key: string,
      material: T.MeshBasicMaterial | T.MeshLambertMaterial,
    ) {
      if (solarTextures.has(key)) return
      const texture = loader.load(
        `/sky/${key}.webp`,
        (map) => {
          if (disposed) return
          map.colorSpace = T.SRGBColorSpace
          material.color.set(0xffffff)
          material.map = map
          if (material === rings.material) material.opacity = 1
          material.needsUpdate = true
          cameraState.redraw?.()
        },
        undefined,
        () => {
          if (disposed) return
          solarTextures.delete(key)
          texture.dispose()
        },
      )
      solarTextures.set(key, texture)
    }
    groups[0].planets.forEach((_, i) =>
      load(planetFor(0, i).key, planets[i].material),
    )
    load('saturn_rings', rings.material)
    load('earth_clouds', clouds.material)
  }
  function reconnect() {
    if (solarActive) loadSolarTextures()
  }
  const bg = new T.BufferGeometry(),
    coords = []
  for (let i = 0; i < 5000; i++)
    coords.push(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random())
  bg.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
  const stars = new T.Points(
    bg,
    new T.PointsMaterial({
      size: 1.23,
      color: 0xd9e6ff,
      opacity: 0.58,
      transparent: true,
      depthWrite: false,
      sizeAttenuation: false,
    }),
  )
  scene.add(stars)
  stars.position.z = -6000
  let epoch = Date.now(),
    positions = solarPositions(new Date(epoch))
  let w = 0,
    h = 0
  function place(
    el: HTMLButtonElement,
    x: number,
    y: number,
    r: number,
    z: number,
    hide: boolean,
  ) {
    el.hidden = hide
    if (hide) return
    el.style.left = x + 'px'
    el.style.top = y + 'px'
    el.style.setProperty('--size', max(44, 2 * r) + 'px')
    el.style.zIndex = String(Math.round(z + 5000))
    el.classList.toggle('far', z < 0 && y > h * 0.32)
    el.querySelector('span')!.style.left =
      `calc(50% + ${max(0, 54 - x) - max(0, x - w + 54)}px)`
  }
  function render(
    {
      level,
      detail,
      angle,
      pitch,
      time,
      flight,
    }: typeof cameraState & { level: number; detail: number },
    nodes: NodeListOf<HTMLButtonElement>,
    core: HTMLButtonElement,
    width: number,
    height: number,
  ) {
    w = width
    h = height
    stars.position.set(w / 2, -h / 2, -6000)
    const home = level < 0,
      m = w <= 740,
      u = min(w, h),
      { x, y, roll, rx, ry } = layout(w, h, level),
      L =
        home && m
          ? ((rx / 2.45) * 2600) / 240
          : min(max(w * 1.28, h * (m ? 1.15 : 1.31)), h * 2.65),
      R = (L * 240) / 2600
    const zoom = 1 + flight * 0.4
    stars.scale.set(w * zoom, h * zoom, 1)
    sky.visible = horizon.visible = home
    sky.position.set(x, -y, -8000)
    sky.scale.set(L * zoom, (L * zoom * 1500) / 2600, 1)
    sky.rotation.z = -roll - 0.284
    horizon.position.set(x, -y, 0)
    horizon.scale.setScalar(0.91 * R * zoom)
    disk.forEach((o, i) => {
      o.visible = home
      const inc =
        home && m ? (ry / rx) * (1 + pitch * 3) : Math.sin(0.18 + pitch * 0.82)
      o.position.set(x, -y, 0)
      // 两层纹理叠加后，第二条亮脊距中心约为贴图边长的 16%。
      o.scale.setScalar(home && m ? rx / 0.16 : 11.2 * R * zoom)
      o.rotation.set(-Math.acos(inc), 0, -roll, 'ZXY')
      o.rotateZ(-angle - time * (i ? 0.063 : 0.155))
      o.material.opacity = m ? (i ? 0.62 : 0.74) : i ? 0.95 : 1
    })
    core.style.left = x + 'px'
    core.style.top = y + 'px'
    core.style.width = core.style.height = min(74, R * 0.85) + 'px'
    galaxies.forEach((o, i) => {
      shade[i].visible = home && m
      o.visible = home
      if (!home) return
      const phase = angle + 0.91 * PI + (2 * PI * i) / groups.length,
        p = orbit(phase, rx, ry, roll, pitch),
        radius =
          min(w * (m ? 0.101 : 0.128), h * 0.113) * (1 + 0.24 * sin(phase))
      if (m)
        p.z =
          rx * sin(phase) * Math.sqrt(1 - ((ry / rx) * (1 + pitch * 3)) ** 2)
      o.position.set(x + p.x, -y - p.y, p.z)
      shade[i].position.copy(o.position)
      shade[i].scale.setScalar(radius * 2.55)
      o.renderOrder = m ? 2 : 0
      o.scale.setScalar(radius * 2.85)
      o.rotation.set(
        i === 0 ? 0.83 : 0.16,
        0,
        [0.41, -0.39, 0.29, -0.5][i],
        'ZXY',
      )
      // 公转不改变星系自转轴，侧视尘埃带保持朝向。
      if (i !== 3) o.rotateZ(-time * (0.025 + i * 0.006))
      o.material.opacity = 1.28
      place(
        nodes[i],
        x + p.x,
        y + p.y,
        radius * 0.72,
        p.z,
        hidden(p, R * 0.91 * zoom),
      )
    })
    center.visible = !home && detail < 0
    dust.render(
      center.visible ? level : -1,
      x,
      y,
      rx * 1.06,
      ry * 1.06 * (1 + pitch * 3),
      roll,
      angle,
      time,
    )
    if (center.visible) {
      center.material.map = level === 1 ? spiral : maps[portraits[level]]
      plane.position.set(x, -y, 0)
      plane.scale.set(rx * 2.22, ry * (1 + pitch * 3) * 2.22, 1)
      if (level > 0) {
        const diameter =
          level === 2 ? min(w * 0.86, h * 0.72) : min(w * 0.92, h * 1.06)
        plane.scale.set(
          diameter,
          diameter * (1 + pitch * 3) * (level === 3 ? 1 : ry / rx),
          1,
        )
      }
      plane.rotation.z = -roll
      // 侧视星系的核球与尘埃带保持倾斜，星流沿盘面经过近端与远端。
      center.rotation.z = level === 3 ? 0 : -angle
    }
    sun.position.set(
      detail >= 0 ? 0 : x,
      detail >= 0 ? 0 : -y,
      detail >= 0 ? u : u * 0.23,
    )
    rings.visible = clouds.visible = false
    // 仅在进入银河系或网络恢复时补载，避免断网期间每帧重试。
    if (level === 0 && !solarActive) loadSolarTextures()
    solarActive = level === 0
    if (!home && !cameraState.dragging && Date.now() - epoch > 60000) {
      epoch = Date.now()
      positions = solarPositions(new Date(epoch))
    }
    const markers: Marker[] = []
    for (const row of stellar.nodes)
      for (const node of row) node.group.visible = false
    planets.forEach((o, i) => {
      o.visible =
        !home &&
        i < groups[level].planets.length &&
        (detail < 0 || detail === i)
      if (!o.visible) return
      if (level > 0) {
        o.visible = false
        const item = atlas[level][i],
          { group, field } = stellar.nodes[level][i]
        const phase = angle + Math.atan2(item.y, item.x),
          distance = Math.hypot(item.x, item.y)
        const p = orbit(phase, rx * distance, ry * distance, roll, pitch)
        const close = detail >= 0,
          size = close
            ? min(u * 0.23, w * 0.19, h * 0.135)
            : u * (m ? 0.054 : 0.047)
        group.visible = true
        group.position.set(
          close ? w * (m ? 0.59 : 0.755) : x + p.x,
          close ? -h * (m ? 0.235 : 0.51) : -y - p.y,
          u + p.z,
        )
        group.scale.setScalar(size)
        field.material.size = close ? 2.1 : 1.15
        field.material.opacity = close ? 0.86 : 0.58
        group.rotation.z = (i - 2) * 0.22 - angle
        field.rotation.z = time * (0.026 + i * 0.009)
        if (!close) {
          place(nodes[i], x + p.x, y + p.y, size, p.z, false)
          markers.push({
            x: x + p.x,
            y: y + p.y,
            r: max(22, size),
            el: nodes[i],
          })
        }
        return
      }
      const location = positions[planetFor(level, i).key],
        a = angle + location.angle,
        distance = location.scale * Math.cos(location.latitude),
        p = orbit(a, rx * distance, ry * distance, roll, pitch),
        size = u * (m ? 0.045 : 0.038) * (1 + 0.13 * sin(a))
      const altitude =
        location.scale * Math.sin(location.latitude) * min(rx, ry)
      const lift = altitude / (ry * (1 + pitch * 3))
      const offset = orbit(angle - PI / 2, rx * lift, ry * lift, roll, pitch)
      p.x += offset.x
      p.y += offset.y
      const close = detail >= 0
      // 手机阅读栏从 34dvh 开始，在站名下方和阅读栏上方各留出间距。
      const portraitHeight = h * 0.34 - 64
      o.position.set(
        close ? w * (m ? 0.59 : 0.755) : x + p.x,
        close ? -(m ? 56 + portraitHeight / 2 : h * 0.51) : -y - p.y,
        p.z,
      )
      const body = planetFor(level, i),
        saturn = body.key === 'saturn'
      const radius = close
        ? min(
            u * (saturn ? 0.18 : 0.3),
            (w * (m ? 0.37 : 0.218)) / (saturn ? 2.15 : 1),
            m ? max(1, portraitHeight) / (saturn ? 2.2 : 2.02) : h * 0.32,
          )
        : size * (saturn ? 0.78 : 1)
      o.scale.setScalar(radius)
      o.rotation.set(0.22, time * 0.046 + 1.14, (-body.axis * PI) / 180, 'ZXY')
      if (saturn) {
        rings.visible = true
        rings.position.copy(o.position)
        rings.scale.copy(o.scale)
        rings.rotation.set(0.22 - PI / 2, 0, o.rotation.z, 'ZXY')
      }
      if (body.key === 'earth' && clouds.material.map) {
        clouds.visible = true
        clouds.position.copy(o.position)
        clouds.scale.setScalar(radius * 1.009)
        clouds.rotation.copy(o.rotation)
        clouds.rotation.y += time * 0.008
      }
      if (!close) {
        place(nodes[i], x + p.x, y + p.y, size, p.z, false)
        markers.push({ x: x + p.x, y: y + p.y, r: max(22, size), el: nodes[i] })
      }
    })
    placeLabels(markers, w, h)
  }
  return {
    scene,
    render,
    reconnect,
    dispose() {
      disposed = true
      solarTextures.forEach((texture) => texture.dispose())
      bg.dispose()
      stellar.dispose()
      dust.dispose()
      spiral.dispose()
      ring.dispose()
      scene.traverse((obj) => {
        if (obj instanceof T.Mesh || obj instanceof T.Points)
          obj.material.dispose()
      })
    },
  }
}
type SpaceProps = { groups: Galaxy[]; onReady: (ready: boolean) => void }
export function clearSkyTextures() {
  useTexture.clear(Object.values(skyTextures))
}
function Universe({ groups, onReady }: SpaceProps) {
  const invalidate = useThree((state) => state.invalidate)
  const viewState = useView()
  const maps = useTexture(skyTextures)
  const world = useMemo(() => makeWorld(groups, maps), [groups, maps])
  useEffect(() => {
    cameraState.redraw = invalidate
    return () => {
      if (cameraState.redraw === invalidate) cameraState.redraw = undefined
    }
  }, [invalidate])
  useEffect(() => {
    invalidate()
  }, [invalidate, viewState])
  useEffect(() => {
    onReady(true)
    return () => onReady(false)
  }, [onReady])
  useEffect(() => {
    window.addEventListener('online', world.reconnect)
    return () => {
      window.removeEventListener('online', world.reconnect)
      world.dispose()
    }
  }, [world])
  useFrame(({ size, camera }, delta) => {
    const view = useView.getState(),
      dt = Math.min(0.05, delta)
    if (!cameraState.dragging && cameraState.pitch) {
      cameraState.pitch *= Math.exp(-dt * 9)
      if (reduced || Math.abs(cameraState.pitch) < 0.0001) cameraState.pitch = 0
      if (cameraState.pitch && view.paused && !view.search && !document.hidden)
        invalidate()
    }
    if (!view.paused && !view.search && !cameraState.dragging) {
      cameraState.time += dt
      if (view.detail < 0)
        cameraState.angle +=
          dt *
          (view.level < 0 ? 0.013 : [0.018, 0.015, 0.021, 0.012][view.level])
      cameraState.flight = Math.max(0, cameraState.flight - dt * 0.85)
    }
    camera.position.set(size.width / 2, -size.height / 2, 12000)
    const buttons = document.querySelectorAll<HTMLButtonElement>('#map button')
    const core = document.querySelector<HTMLButtonElement>('#core')
    if (
      core &&
      buttons.length === (groups[view.level]?.planets ?? groups).length
    )
      world.render(
        { ...cameraState, ...view },
        buttons,
        core,
        size.width,
        size.height,
      )
  })
  return <primitive object={world.scene} />
}
export default function Space(props: SpaceProps) {
  const idle = useView((view) => view.search || view.paused)
  const [hiddenPage, setHiddenPage] = useState(() => document.hidden)
  useEffect(() => {
    const sync = () => setHiddenPage(document.hidden)
    document.addEventListener('visibilitychange', sync)
    sync()
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])
  return (
    <Canvas
      frameloop={idle || hiddenPage ? 'demand' : 'always'}
      orthographic
      dpr={[1, 1.6]}
      camera={{ near: 1, far: 30000, position: [0, 0, 12000] }}
      gl={{ alpha: false, antialias: true }}
    >
      <color attach="background" args={['#02050c']} />
      <Universe {...props} />
    </Canvas>
  )
}
