# X220 私人云边界（永久约束）

- ThinkPad X220 私人云由 OpenList、rclone、SMB/WebDAV 组成，仅服务本人在本屋电脑、电视盒子（N1 / F8）以及“另一个家”的跨网远程访问与影视播放。
- 本屋设备优先通过家庭局域网直连 OpenList/SMB/WebDAV；另一个家通过 Cloudflare 组件进行本人身份认证后的私有远程访问。当前已核实的 Cloudflare 组件为 Cloudflare Tunnel、Zero Trust Access 与 Cloudflare DNS（代理 CNAME）；不得将 Tailscale 描述为本方案的实际组网组件。
- Cloudflare Tunnel 的账户侧记录显示隧道健康，入口回源配置指向 X220 本机 OpenList 服务；Access 应用采用本人邮箱允许策略。该账户侧状态不等同于 Windows 端 cloudflared 服务安装、开机自启或 WebDAV 端到端验收完成，未验收项目必须标记为待确认。
- 播放优先原画直连（Direct Play），不启用服务端转码；本屋优先走局域网直连。Cloudflare Tunnel/Access 仅用于本人私有远程入口和认证，不得默认将持续高码率视频流经 Cloudflare 代理中转；远程原画播放的实际吞吐、延迟和服务条款适用性必须单独验证。
- 严禁将该私人云设计为大众共用服务、公共源代理、公共转译服务或外部用户共享服务。
- 私有域名、内网地址、组网/隧道地址、账号密码、API Key、Token、Cookie 及任何个人凭据只允许保存在 X220 或用户设备的本机私有配置中。
- 上述私有域名、地址与凭据严禁进入 Git 仓库、公开源清单、CI 日志、发布包、Windows ZIP、APK 或任何构建产物；文档示例不得写入真实私有域名或凭据。
- 公共 VELA Worker 与公共发行配置不得依赖、代理或转译 X220 私人云；不得把私人云配置作为默认或示例值提交。
- 修改涉及云盘/NAS 的代码时，必须增加秘密扫描/忽略规则，并确认构建产物不包含私有配置。

该边界优先于任何通用云盘集成、缓存、分享、远程访问或公共分发需求。
