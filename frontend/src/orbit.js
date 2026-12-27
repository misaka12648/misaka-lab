export function layout(w, h, level) {
  const home = level < 0,
    m = w <= 740
  const phoneRadius = Math.min(w * 0.36, h * 0.39)
  return {
    x: w * (home && !m ? 0.589 : 0.5),
    y: h * (home ? 0.48 : 0.52),
    roll: home ? (m ? -0.16 : -0.284) : [-0.3, 0.21, -0.21, 0.32][level],
    rx:
      home && m
        ? phoneRadius
        : level > 0
          ? Math.min(w * 0.36, h * 0.32)
          : w * (m ? 0.327 : 0.309),
    ry:
      level > 0
        ? Math.min(w * 0.36, h * 0.32) * [1, 0.71, 0.96, 0.57][level]
        : home && m
          ? phoneRadius * 0.57
          : h * (home ? 0.222 : 0.218),
  }
}

// 逆投影到抓取平面，每次只累加相邻采样间的有符号短弧。
export function track(w, h, level, x, y, pitch = 0, onNode = false) {
  const frame = layout(w, h, level),
    c = Math.cos(frame.roll),
    s = Math.sin(frame.roll)
  const aspect =
    level < 0 && w > 740 && !onNode
      ? Math.sin(0.18 + pitch * 0.82)
      : (frame.ry * (1 + 3 * pitch)) / frame.rx
  let previous = null,
    total = 0
  function sample(px, py) {
    const dx = px - frame.x,
      dy = py - frame.y
    if (Math.hypot(dx, dy) < 10) {
      previous = null
      return total
    }
    const a = Math.atan2((dy * c - dx * s) / aspect, dx * c + dy * s)
    if (previous !== null)
      total += Math.atan2(Math.sin(a - previous), Math.cos(a - previous))
    previous = a
    return total
  }
  sample(x, y)
  return sample
}

export function tilt(dy, height) {
  return 0.14 * Math.tanh((dy * 4.5) / height)
}

// 以屏幕中心为原点，纵轴朝下，正深度朝向观察者。
export function orbit(phase, radius, height, roll, pitch) {
  const x = radius * Math.cos(phase)
  const y = height * (1 + pitch * 3) * Math.sin(phase)
  return {
    x: x * Math.cos(roll) - y * Math.sin(roll),
    y: y * Math.cos(roll) + x * Math.sin(roll),
    z: Math.sin(phase) * radius * Math.cos(pitch),
  }
}

export function hidden(point, horizon) {
  return point.z < 0 && Math.hypot(point.x, point.y) < horizon
}
