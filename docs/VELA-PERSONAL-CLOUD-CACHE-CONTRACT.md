# 第 6 单：个人云盘与自用 NAS 可选增强（安全契约）

## 用户边界
- 个人 NAS、OpenList、SMB/WebDAV 与私人基础设施仅供设备所有者自用，不是普通 VELA 用户的前置条件。
- 未挂载时保持干净空态；不得自动探测 LAN、自动扫描文件或暴露任何私人主机地址。
- 每个用户、设备和挂载分别授权。百度、夸克、115、阿里云盘、Google Drive、OneDrive 与用户自己的 WebDAV 只按用户主动选择接入，不绑定单一厂商。
- 直放与缓存管理分离；播放复用现有播放器，不创建第二套播放内核。

## 缓存所有权与 manifest
- 自动清理默认关闭。目录扫描仅用于展示，不得据此推断 VELA 文件所有权。
- manifest 是唯一删除授权来源；每个挂载必须有独立 manifest，独立设备密钥标识和 HMAC-SHA-256。
- 每条记录包括 schemaVersion、deviceKeyId、entryId、relativePath、ownership、size、sha256、createdAt、sourceType、sourceId、lastPlayedAt、writeComplete 与 state。
- 只有 VELA 自己完整写入、校验后登记的条目才可成为候选。未登记文件一律视为用户文件/孤儿文件并保留。
- 写入顺序为临时对象写入、回读验证、MAC 验证、原子提交正式 manifest。存储适配器不能提供原子写入时必须拒绝提交。
- 清理只允许“只读预览 → 用户明确确认 → manifest 标记 pending-delete → 再读 manifest → 重新核验文件大小与 SHA-256 → 精确删除 → 更新 manifest”。
- manifest 缺失、损坏、版本未知、MAC 错误、设备密钥丢失/不匹配、文件哈希不符、路径不规范或挂载身份不符，一律 cleanup-blocked、零删除。
- 任何删除适配器必须拒绝符号链接、目录替换、路径穿越、编码斜线/点、反斜杠、绝对路径与 /VELA_Cache 子树之外路径。
- 当前默认未配置持久化存储适配器时，清理接口始终返回 cleanup-blocked；不得回退到旧目录扫描清理逻辑。

## 资源与隐私
- 凭据、Token、Cookie、私密地址只可保存在本机安全存储或当前会话内存。不得写入公共 JSON、Worker 公共接口、日志、播放历史、诊断、CI 输出或构建产物。
- 播放 URL 不得拼接账号、密码或 Token。认证由本机受控请求层处理。
- Web/Windows 复用 HTML5 video + hls.js；Android 复用 Media3 ExoPlayer 与唯一 MpvFallbackView 回退。
- 分享链接仅识别来源并进入对应厂商授权流程，不得把分享页伪装成直链或伪报转存成功。

## 入口与返回
- 设置 → 我的资源 → 云盘是统一资源入口。
- 戏曲与 K歌空态统一携带 returnTo=opera / returnTo=ktv 深链进入。
- 选片后播放仍使用既有播放器；关闭播放器应返回来源页，不能要求用户重新导航。
- 未挂载时提供“添加自己的云盘”操作，不显示私人服务地址、不发起网络扫描。

## 测试门禁
- npm test 必须覆盖 manifest 缺失/损坏/未知版本/MAC 篡改/设备密钥变化 fail-closed、孤儿文件保留、路径穿越、符号链接拒绝、挂载隔离、预览与两阶段删除、隐私凭据零公共落盘、未挂载空态、戏曲/K歌 returnTo 深链。
- 所有拒绝删除的测试必须断言删除回调调用次数为零。