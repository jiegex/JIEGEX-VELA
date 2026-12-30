# VELA 全站设计 Token 与 UI 自动验收规范

适用范围：VELA Web / Windows 桌面壳的共享页面层。此规范从 2026-12-24 起作为长期基线；更新须随 UI PR 一并评审。

## 视觉 Token

- 品牌画布：海风雾白；正文深墨蓝；次级文字用灰蓝；暖香槟金只用于品牌 A、帆面弧线和少量焦点，不铺满大面积。
- 品牌字标使用仓库原始无框图像资产，不加深蓝胶囊、不拉伸；深蓝圆角胶囊只用于可点击控件。
- 左下靠下右缘保持连续外凸 1px 暖香槟金帆面弧线；播放时保持纯净暗场。
- 中文字体栈：Segoe UI、Microsoft YaHei UI、Microsoft YaHei、PingFang SC、Hiragino Sans GB、Noto Sans CJK SC、WenQuanYi Micro Hei、sans-serif。仅调用系统字体，不打包 Apple 专有字体。
- 色彩 Token：墨蓝 #183744 / 强墨蓝 #102F3C；海风雾白 #F0F6F5；灰蓝 #627B83；暖香槟金 #CDA56D；玻璃面板白色半透明。
- 基础间距按 4px 节奏：4 / 8 / 12 / 16 / 24 / 32 / 48px。控件圆角约 14px、卡片 18px、主面板 24px；触控目标尽量至少 44×44px。
- 字号根据屏幕密度和观看距离自适应：390×844 手机正文约 14px、页面标题 23px、卡片标题 14px；1280×720 / 1440×900 桌面正文约 15px、页面标题 27px、卡片标题 16px；1920×1080 客厅大屏正文约 18px、页面标题 34px、卡片标题 19px。大屏字更大但不无限放大，桌面避免臃肿，手机避免挤压。
- 点播海报固定 2:3；海报下只保留一行片名，不重复显示片名、来源和线路统计。

## 页面结构约定

- 主导航固定四项：电视直播、体育赛事、影视点播、家庭云港；设置及未闭环能力放在更多 / 扩展。
- 页面一级标题只由页面容器负责一次。内部模块不得再创建同级重复标题。
- 来源管理入口集中在工具栏；空状态只说明下一步，不重复堆放导入、扫码按钮。
- 空状态、加载、无分类、加载失败、已有缓存是不同状态，不以空白大面板代替反馈。
- 搜索、来源下拉和工具按钮必须有明确响应式优先级；桌面一行容纳，窄屏分行，不允许下拉文字挤压换行。
- CSS 改动先定位并删除冲突旧规则，再更新共享 Token / 组件规则；禁止盲目叠加末尾覆盖、无理由使用 !important。

## 自动截图与 DOM 门禁

PR 与 main push 必须运行 `.github/workflows/ui-visual-gates.yml`：
- 视口：1920×1080、1280×720、1440×900、390×844，DPR 1。
- 页面：首页、电视直播、体育赛事、影视点播、短剧、戏曲、家庭云港、更多 / 扩展。
- 产物：每个视口和页面的全页 PNG，作为 GitHub Actions artifact 保存 30 天。
- DOM 断言：不允许出现 `${renderSourceHealthPanel()}` 模板残留；影视点播只允许一个可见 H2；添加来源入口唯一；空状态不得重复导入/扫码；搜索与来源选择器不得重叠；海报片名必须单行。
- 浏览器 pageerror / console error 为零；截图随 PR 产物供人工复核。截图通过不替代真实电视遥控器、Windows 安装包和 Android 设备验收。
- 任何有意改变视觉基线的 PR 必须附变更说明和新截图，不得为了让测试通过而自动覆盖基线。

## 受保护边界

不修改独立直播列表仓库 `jiegex/jieiptv`；不触碰冻结 PR #24 / #25 / #28 / #32；不修改 Media3 / libmpv 双 ABI 解码内核；不访问或更改 ThinkPad X220 私人云配置；不打包 Apple 专有字体；不复制 GPLv3 外部源码。


## 品牌层级、落款与域名

- **JIEGE**：制作方 / 作者主体。
- **JIEGEX**：博客与个人数字门户品牌；字标 X 固定为 `#E89B2D`。
- **VELA**：独立影音播放器产品品牌。
- 全系落款为 “A product by JIEGE · jiege.net”，使用 `public/brand/jiege-symbol.svg`；该 SVG 必须逐字节保留，不得重绘或格式化。
- 深色父容器文字色 `#EAE6DF`；宽屏同行整组居中；≤380px 竖屏隐藏中圆点并折为两行居中。旧落款 “Crafted by JIEGEX” 不得回潮。
- 用户界面统一显示「K歌」；内部 `KTV` / `ktv` 标识、路由、文件名和数据结构保持不变。

域名正式分工：`jiege.net` 为核心域名与品牌根；`vela.jiege.net` 为 VELA 影音；`tv.jiege.net` 为 IPTV 直播；`hub.jiege.net` 为 OpenList / 云盘聚合；`dav.jiege.net` 为 WebDAV；`opx.jiege.net` 为 X220、NAS 与服务器基础设施管理中心。`one.jiege.net` 明确不建设、不采用。

## VOD 保护文件变更来源门禁

基线：`public/data/daily-catalog.json` = `2fe35aece48e065d27e695dc43ca9150c59b693d`；`public/sources/vod.json` 与 `sources/vod.json` 均为 `8d973e8dd3a6c9ee946d91f5d76104aeeeba1882`。目录文件只允许授权目录生成工作流刷新，并记录 workflow、run_id、事件、Head SHA 与变更前后 Blob SHA；两份静态 `vod.json` 不允许普通功能 PR 或目录刷新任务修改。其他变更必须明确授权并记录完整 SHA；自动 Bot 提交不构成无条件豁免。
