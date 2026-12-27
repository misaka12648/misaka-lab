---
version: alpha
name: 御坂实验室
colors:
  primary: "#FFDFAD"
  surface: "#02050C"
typography:
  body-md:
    fontFamily: Microsoft YaHei
    fontSize: 15px
components:
  label:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.primary}"
    typography: "{typography.body-md}"
---

## 视觉方向

黑洞是宇宙的中心。首页只写主题名称，进入星系后再显示行星。星环转动代替分页，底部保留可搜索的全部探索。所有文案用简体中文。

## 排版与交互

在 `frontend/src/App.module.scss` 中用宋体排主标题，深空黑衬托暖金色星环。窄屏在 740 像素切换布局。点击区域至少 44 像素。上下拖动有界，释放后恢复倾角。减少动态效果时默认暂停，方向键可转动星图，退出键逐层返回。
