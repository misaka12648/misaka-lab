import * as T from 'three'
// 用有厚度的恒星盘表现纵深。拖动时整盘锁定，播放时内圈略快。
export function stardust(scene: T.Group) {
  let seed = 913
  const rand = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const clock = { value: 0 }
  const disks = Array.from({ length: 4 }, (_, level) => {
    const disk = new T.Group()
    scene.add(disk)
    for (let band = 0; band < 3; band++) {
      const xyz = [],
        colors = []
      for (let i = 0; i < 4200; i++) {
        const r = (band + rand()) / 3,
          phase =
            (i % 2) * Math.PI +
            4.9 * r +
            (rand() + rand() - 1) * (level === 2 ? 0.8 : 1.7) +
            (i % 5 ? 0 : rand() * 6.28)
        const depth =
          (rand() + rand() + rand() - 1.5) * (0.034 + 0.15 * Math.exp(-r * 6))
        xyz.push(r * Math.cos(phase), r * Math.sin(phase), depth)
        const color = new T.Color(
          r < 0.27
            ? 0xffcf85
            : rand() < 0.04
              ? 0xff7f9f
              : [0xb3d7ff, 0xffd2ab, 0x89beff, 0xffe6c4][level],
        )
        color.multiplyScalar((0.16 + rand() ** 4) * Math.min(1, (1 - r) * 6))
        colors.push(color.r, color.g, color.b)
      }
      const geo = new T.BufferGeometry()
      geo.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
      geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
      // 软化中心的平坦旋转曲线，保留盘厚并按深度改变亮度。
      const material = new T.ShaderMaterial({
        uniforms: { elapsed: clock },
        vertexColors: true,
        vertexShader: `uniform float elapsed;
              varying vec3 light;
              void main(){
                float r=length(position.xy);
                float phase=-elapsed*(0.016/sqrt(0.055+r*r)-0.015);
                float s=sin(phase),c=cos(phase);
                vec3 p=vec3(mat2(c,s,-s,c)*position.xy,position.z);
                vec4 view=modelViewMatrix*vec4(p,1.);
                float front=clamp((view.z-modelViewMatrix[3].z)/length(modelViewMatrix[0].xyz),-1.,1.);
                light=color*(.86+.42*front);
                gl_Position=projectionMatrix*view;
                gl_PointSize=1.85+.6*front;
              }`,
        fragmentShader: `varying vec3 light;
              void main(){float glow=1.-smoothstep(.04,.5,length(gl_PointCoord-.5));
                gl_FragColor=vec4(light,.85*glow);
                #include <colorspace_fragment>
              }`,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      })
      disk.add(new T.Points(geo, material))
    }
    return disk
  })
  return {
    render(
      level: number,
      x: number,
      y: number,
      rx: number,
      ry: number,
      roll: number,
      angle: number,
      time: number,
    ) {
      clock.value = time
      disks.forEach((disk, i) => {
        disk.visible = i === level
        if (!disk.visible) return
        disk.position.set(x, -y, i === 3 ? 0 : -Math.max(rx, ry) - 10)
        disk.rotation.set(-Math.acos(Math.min(1, ry / rx)), 0, -roll, 'ZXY')
        disk.scale.set(rx, Math.max(rx, ry), rx)
        disk.children.forEach((stars) => (stars.rotation.z = -angle))
      })
    },
    dispose() {
      disks.forEach((disk) =>
        disk.children.forEach((o) => (o as T.Points).geometry.dispose()),
      )
    },
  }
}
