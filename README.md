# JIEGEX · VELA

JIEGEX-VELA 是面向 Android 手机/电视盒子、Windows 桌面和浏览器大屏的个人媒体客户端。项目仍在持续迭代；下文区分已实现能力与需要用户自行配置的服务。

## 官方内置 Cloudflare 订阅地址

首次安装默认内置以下正式短地址，无需手动输入；客户端保留源管理、自定义添加和地址覆盖能力。

| 用途 | 正式地址 | 数据类型 |
| --- | --- | --- |
| 直播总源 | https://velatv.jiegex.workers.dev/live.m3u | M3U |
| 体育赛事源 | https://velatv.jiegex.workers.dev/sports.m3u | M3U |
| 影视源目录 | https://vela.jiegex.workers.dev/vod.json | JSON 源目录 |

直播总源与体育源均可独立加载；体育频道也可并入综合直播列表。vod.json 是点播服务商元数据目录，不是影片内容本身；五大分类海报墙使用每日生成的 daily-catalog.json。目录中的服务商接口仍需实际可用性验证，不能仅凭收录就保证可播放。

## 八大内容专区

1. **电视直播**：聚合 M3U 频道、合并重复频道并支持备用线路。
2. **体育赛事**：独立体育入口，覆盖常规体育频道和足球/篮球赛事。
3. **电影**
4. **电视剧**
5. **综艺**
6. **动漫**
7. **短剧**
8. **YouTube**：搜索与浏览入口。

**我的网盘**是独立的个人媒体接入工具，不计入上述八大内容专区。

## 五大四字直播分类

直播侧栏固定为以下五类，顺序一致：

- 📺 **央视频道**
- 📡 **卫视频道**
- 🌏 **港澳频道**
- 🏅 **体育频道**
- ⚽ **赛事直播**

## JIE 品牌标识与更新时间

- 定稿品牌源文件：public/brand/jiegex-logo.svg（JIE 字标 + 金色笑脸）。
- Web 直播侧栏直接使用该 SVG；Android 侧栏使用按同一标识绘制的 VectorDrawable，启动器提供 Android 自适应图标及 Android 5.0+ 回退图标。
- Windows Electron 窗口和安装快捷方式使用由同一品牌 SVG 衍生的多分辨率 ICO。
- 直播更新时间读取播放列表头部的 # JIEGEX-UPDATED: YYYY-MM-DD HH:mm 元数据；客户端在没有该字段时显示“源文件未提供”或保留上次有效值，不伪造源更新时间。

## X220 + OpenList 家庭媒体中心

可将 Lenovo ThinkPad X220 作为家庭常开媒体/NAS 主机，在其 Windows 系统上运行 OpenList，并在 OpenList 中配置你自己的网盘或存储挂载（例如百度网盘、Google Drive、OneDrive）。

1. 在家庭局域网内访问 X220 上的 OpenList 管理地址，完成存储挂载和目录权限设置。
2. 在 VELA 的“我的网盘”中，按实际部署选择 OpenList API 或 WebDAV 接入；Android 原生端支持 WebDAV 源，浏览器/Windows 客户端提供 OpenList API 与 WebDAV 接入入口。
3. 使用实际的局域网主机地址、端口、挂载路径和账号凭据；不要把 Token、密码或公网可访问的管理地址写入公开仓库。
4. OpenList 中的云盘挂载由 OpenList 服务端负责，VELA 负责访问已授权的媒体目录；这不代表客户端会自动登录或挂载第三方云盘账户。

## 播放与兼容性

- Android minSdk 21（Android 5.0+），ABI 包含 arm64-v8a 与 armeabi-v7a。
- Android 使用 Media3 硬件解码，并提供 libmpv 软件解码回退；SurfaceView 为默认渲染方式，TextureView 可选。
- Web/Windows 使用 HLS.js（浏览器支持时）及设备能力感知的缓冲策略。
- 缓存用于网络暂时不可用时展示最近成功读取的数据；缓存不代表上游直播线路仍在线。
- 实际播放仍受源站、地区网络、CORS、设备编解码器和版权限制影响。

## 构建与验证

Web / Windows：

~~~sh
npm install
npm test
npm run build:web
npm run build:windows
~~~

Android TV：

~~~sh
gradle -p android :app:assembleDebug
~~~

GitHub Actions 对共享契约、Web 构建、Android Debug APK（含双 ABI 检查）及 Windows x64 包进行验证。CI 通过不等于所有电视型号均已完成实机验收；遥控器焦点、首帧恢复、长时间播放和老设备兼容性仍需实机测试。

## 仓库关系

- jiegex/JIEGEX-VELA：跨平台客户端、Worker 路由、VOD 目录及 OpenList/WebDAV 接入。
- jiegex/jieiptv：直播与体育 M3U 播放列表维护仓库。
