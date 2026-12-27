import { bodies } from './planets'
export const hosts = [
  '银河系',
  '仙女座星系 M31',
  '涡状星系 M51',
  '草帽星系 M104',
]
const nasa = 'https://science.nasa.gov/',
  hubble =
    nasa +
    'mission/hubble/science/explore-the-night-sky/hubble-messier-catalog/messier-'
const references = [
  nasa + 'solar-system/planets/',
  hubble + '31/',
  hubble + '51/',
  hubble + '104/',
]
const satellite =
  nasa + 'image-article/apod-2026-february-13-ngc-147-and-ngc-185/'
function entry(
  name: string,
  kind: string,
  x: number,
  y: number,
  color: number,
  note: string,
  source = '',
) {
  return { name, kind, x, y, color, note, source }
}
// 星系平面上的导览锚点。中心与外围按结构区分，卫星和局部细节展开显示。
export const atlas = [
  bodies
    .slice(0, 6)
    .map((b) =>
      entry(
        b.name,
        'solar',
        0,
        0,
        0xffffff,
        '太阳系内的行星，方位按当前星历计算，距离已压缩。',
      ),
    ),
  [
    entry(
      'G1 球状星团',
      'cluster',
      -0.93,
      0.57,
      0xffcd87,
      '又称 Mayall II，围绕仙女座星系运行。',
      nasa +
        'asset/hubble/globular-cluster-mayall-ii-in-the-neighboring-andromeda-galaxy-m31/',
    ),
    entry(
      'NGC 206 星协',
      'cloud',
      -0.48,
      -0.55,
      0x74bdff,
      '这片年轻恒星聚集在仙女座星系布满尘埃的旋臂中。',
      nasa +
        'image-article/apod-2024-november-28-ngc-206-and-the-star-clouds-of-andromeda/',
    ),
    entry(
      'M32 伴星系',
      'core',
      0.22,
      0.95,
      0xffda9f,
      '仙女座星系的卫星星系之一。',
      satellite,
    ),
    entry(
      'M110 伴星系',
      'oval',
      0.82,
      -0.64,
      0xffe2bc,
      '也称 NGC 205，位于仙女座星系外围。',
      satellite,
    ),
    entry(
      'M31 中央黑洞',
      'hole',
      0,
      0,
      0xffb965,
      '这颗超大质量黑洞位于仙女座星系的双核结构中心。',
      nasa +
        'missions/hubble/hubble-zooms-in-on-double-nucleus-in-andromeda-galaxy/',
    ),
    entry(
      'M31 恒星盘',
      'disk',
      0.76,
      0.17,
      0xffae68,
      '扁平的星盘中散布着大量恒星和星团。',
    ),
  ],
  [
    entry(
      'M51-ULS-1 候选行星',
      'candidate',
      -0.61,
      0.4,
      0xc2a6ff,
      '钱德拉记录到 X 射线短暂变暗。行星凌星是可能的解释，尚未确认。',
      'https://chandra.harvard.edu/photo/2021/m51/',
    ),
    entry(
      'NGC 5195 伴星系',
      'oval',
      0.78,
      -0.74,
      0xffc780,
      '这座偏黄的小星系位于旋臂末端，从涡状星系背后掠过。',
    ),
    entry(
      'M51 蓝色星团群',
      'cluster',
      -0.65,
      -0.65,
      0x75bbff,
      '年轻星团沿着弯曲的旋臂形成蓝色亮带。',
    ),
    entry(
      'M51 恒星形成区',
      'cloud',
      0.45,
      0.75,
      0xff668f,
      '粉红色的发光气体标记出新恒星诞生的区域。',
    ),
    entry(
      'M51 双旋臂',
      'spiral',
      0,
      0,
      0x7eaaff,
      '两条主旋臂由恒星、气体和尘埃组成。',
    ),
    entry(
      'M51 旋臂尘埃带',
      'ring',
      0.84,
      0.05,
      0xdd8554,
      '尘埃沿着旋臂延伸，遮住了背景中的部分星光。',
    ),
  ],
  [
    entry(
      'M104 中央黑洞',
      'hole',
      0,
      0,
      0xffddac,
      '核心的 X 射线辐射支持物质正落向大质量黑洞的解释。',
    ),
    entry(
      'M104 球状星团群',
      'cluster',
      -0.58,
      -0.87,
      0xffdb99,
      '草帽星系周围估计分布着近两千个球状星团。',
    ),
    entry(
      'M104 主尘埃带',
      'ring',
      -0.96,
      0.15,
      0xd57c4e,
      '侧视星盘前方的厚尘埃带构成草帽的帽檐。',
    ),
    entry(
      'M104 中央隆起',
      'core',
      0.24,
      -0.68,
      0xfff3d8,
      '明亮的白色隆起包围星系核心，这里单独展开显示。',
    ),
    entry(
      'M104 倾斜内盘',
      'disk',
      -0.28,
      0.72,
      0xffbe86,
      '核心内还有一片与主盘倾角不同的小星盘，此处为放大示意。',
    ),
    entry(
      'M104 恒星形成区',
      'cloud',
      0.87,
      0.12,
      0xff807b,
      '在富含尘埃的环带中仍有新恒星形成。',
    ),
  ],
]
export function target(level: number, index: number) {
  const t = atlas[level][index]
  return { ...t, source: t.source || references[level] }
}
