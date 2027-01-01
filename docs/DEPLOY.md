# 部署指南

<!-- doc: role=reference status=current -->

**目标**：把服务器长期开在一台（通常是家用的 Windows）小主机上，让朋友通过局域网或公网来玩。
**约定**：所有命令都在项目根目录执行；出问题先跑 `node tools/doctor.mjs`（只读诊断，会打印 Node 版本、依赖、素材完整性、端口、局域网地址、防火墙与网络类型）。

**按情况选路**

| 你的情况 | 看这里 |
|---|---|
| 一台 Windows 小主机、朋友在同一 Wi-Fi | §1（Windows 小主机）+ §1.2（防火墙） |
| 朋友不在同一网络 | §2（Tailscale / ZeroTier / cloudflared / 端口转发 / 反向代理） |
| 用 Docker 跑 | §3 |
| macOS / Linux 常驻 | §4 |
| 开不起来 / 打不开 / 缺素材 | §5（排错） |
| 想要官方 3D 棋盘等本地素材 | §6 |

**要点**：服务器**无状态**——房间和对局只在内存里，没有存档，**不需要备份**；重启会结束进行中的对局。本 fork 另外把账号 / 更新日志 / bug 提交 / 对局统计存进 `node:sqlite`（`var/*.db`，git 忽略）与 `var/bug-uploads/`，这些会跨重启保留（见 §0 末）。

## 0. 资源需求

| 项目 | 说明 |
|---|---|
| 服务器 CPU | 战斗在各玩家浏览器里模拟（DESIGN §14），服务器只负责回合、经济和校验：**每个房间每个作战回合约 1 ms CPU**。AI 队友 / 掉线玩家的战场由服务器模拟：作战开始时 3 个 AI 战场在开发机上约 0.2–0.5 s CPU，小主机上可能要几秒（分成 8 ms 小片执行，不会卡住其他房间）。`SP_VERIFY=all` 会复算每个真人战场，CPU 明显增加，小主机建议保持 `off` 或 `sample`。 |
| 服务器内存 | 空闲约 100 MB，每个进行中的对局再增加几 MB；**插件内容集**另算：每份打过补丁的数据集 ≈16 MB 常驻，`MAX_KEPT` 6 份 + 房间持有的几份（2026-10-27 起；构建器不再留第二份），`npm start` 以 `--max-old-space-size=512` 限制主进程堆。细节见 [`PLUGINS.md`](PLUGINS.md) §11 内存段。 |
| 网络 | 4 人对局中服务器每回合下行约 0.25 MB（DESIGN §14 实测）。首次进入游戏时浏览器要从主机下载所需的图片 / Spine 模型 / 音频（按需加载，之后走浏览器缓存），公网隧道带宽小时第一次会慢一些。 |
| 磁盘 | 素材约 1.6 GB（`public/assets`，其中 `local/` 约 290 MB）+ 依赖约 125 MB（`node_modules`；整合包只带运行依赖）；可选的本地提取约 40 MB（`.venv-extract`）+ 贴图（见第 6 节）。完整包解压后以 Releases 标注为准（约 1 GB 级）。 |
| 玩家设备 | 支持 WebGL 的现代浏览器（Chrome / Edge / Firefox / Safari 最新版），电脑或手机平板（横屏）。老旧设备可在设置里调低画质或访问 `/?board=2d`。 |

服务器**无状态**：房间和对局只存在内存里，没有对局存档，**不需要备份**。重启服务器会结束正在进行的对局（包括断线后本可在 24 小时内回来继续的独立模拟）。
> **本 fork 的差异**：除内存里的房间 / 对局外，本分支还额外把**账号、更新日志、bug 提交与对局统计**存在服务器本机的 `node:sqlite`（`var/*.db`，git 忽略）与 `var/bug-uploads/`；这些会跨重启保留，需要时可单独备份 / 删除。见 [`PROJECT-STATE.md`](PROJECT-STATE.md) §3 与 [`AI-WORKFLOW.md`](AI-WORKFLOW.md) (d)。

## 1. Windows 小主机：一步步

### 1.1 安装与首次启动

1. 安装 Node.js 22 LTS 和 Git（在 PowerShell 或「终端」里；用下面的整合包时不需要 Git）：
   ```powershell
   winget install OpenJS.NodeJS.LTS
   winget install Git.Git
   ```
   装完**关闭并重新打开**终端，`node -v` 应显示 v22 或更高（winget 的 LTS 目前是 v24.x，同样可用）。没有 winget 时从 <https://nodejs.org/zh-cn/download> 和 <https://git-scm.com/download/win> 下载安装。
2. 下载，三选一。建议放在一个固定、短、**不在 OneDrive 同步范围内**的目录，例如 `C:\Stronghold-Protocol`：
   - **完整包（推荐）**：在仓库的 [Releases](https://github.com/dxingkongzhixia/stronghold-protocol-secondary-development-download/releases) 页面下载最新版本的 `Stronghold-Protocol-v<版本>.zip`（大小见 Releases 标注；已含运行依赖、前端库和全部素材，包括官方 3D 棋盘等本地客户端素材），解压后把里面的 `Stronghold-Protocol` 文件夹放到上述位置。不需要 Git，首次启动也不用再下载素材。素材版权归上海鹰角网络 / Yostar，仅限非商业使用，见 [NOTICE.md](../NOTICE.md)。
   - **精简包**：同一页面的 `Stronghold-Protocol-v<版本>-lite.zip`（约 22 MB）。代码、运行依赖和前端库与完整包相同，但不带素材：美术、Spine 模型、音频、字体、表情和「玩法说明」教程图在首次启动时由 setup 从公开镜像下载（大小见 setup 进度，可中断续传；镜像设置见下面的「国内镜像下载」）。官方 3D 棋盘等本地客户端素材需要用本机客户端提取，或从同一版本的完整包复制（第 6 节）。适合下载大文件不方便、或想先下一个小包的情况；放置方式同完整包。
   - **源码**：
     ```powershell
     git clone https://github.com/dxingkongzhixia/stronghold-protocol-secondary-development-download.git C:\Stronghold-Protocol
     # 国内访问慢时可用 Gitee 镜像（**只有代码**：Gitee 免费项目上限 1 GB，放不下约 1.59 GB 的 public/assets；
     # 克隆后按需从 GitHub 或 setup 的素材镜像补齐，或直接用上面的 GitHub 源）：
     # git clone https://gitee.com/marseille1/stronghold-protocol-secondary-development-download.git C:\Stronghold-Protocol
     ```
3. 双击 `C:\Stronghold-Protocol\scripts\start-windows.bat`。首次会：安装依赖（`npm ci`；整合包已含，跳过）→ 复制前端库（整合包已含，跳过）→ 下载素材（大小见进度）（完整包已含，跳过；精简包和源码在这一步下载，显示进度，中断后再次启动会续传）→ 若检测到本机的明日方舟客户端，询问是否提取官方贴图（可跳过）→ 启动服务器并打开浏览器。
4. 窗口里会打印朋友可用的地址，例如 `http://192.168.1.23:3000`。用另一台设备打开它确认能进入。关闭窗口即停止服务器。

等价的手动命令：`npm ci`、`node tools/setup.mjs`、`npm start`。

#### 国内镜像下载

> **源码克隆**：本仓库的**主仓库在 GitHub**（`https://github.com/dxingkongzhixia/stronghold-protocol-secondary-development-download.git`，代码 + 素材），**Gitee 提供国内代码镜像**（`https://gitee.com/marseille1/stronghold-protocol-secondary-development-download.git`，**不含素材**：Gitee 免费项目上限 1 GB，而 `public/assets` 约 1.59 GB）。下面说的是**素材**的国内镜像（`gh-proxy.com`），与代码仓库是两回事。

Setup 默认使用「GitHub 原始源 → jsDelivr」，不查询公网 IP，也不请求 gh-proxy.com。GitHub 下载失败时会提示如何手动开启镜像；仅添加提示，不自动切换到第三方代理。

镜像方法是在完整 GitHub 链接前加 `https://gh-proxy.com/`，例如：

```text
https://gh-proxy.com/https://raw.githubusercontent.com/OWNER/REPO/BRANCH/file.png
```

手动开启后顺序为「前缀镜像 → 原始源 → jsDelivr」。索引、图片、Spine、音频和字体都使用此规则（音频 voice 分支跳过 jsDelivr）。镜像是第三方代理；当前只校验格式和大小，没有内容哈希校验，请自行决定是否信任并启用。npm / pip 依赖不使用 GitHub 前缀。

```powershell
node tools/setup.mjs --asset-source=mirror  # 手动优先国内镜像
node tools/setup.mjs --asset-source=direct  # 默认：仅原始源和 jsDelivr，不使用前缀代理
$env:SP_ASSET_SOURCE = 'mirror'             # 也可用环境变量显式启用
```

`node tools/fetch-assets.mjs` 同样支持 `--asset-source=direct|mirror`。命令行优先于 `SP_ASSET_SOURCE`。默认镜像前缀为 `https://gh-proxy.com/`，可通过 `SP_GITHUB_PROXY` 指定其他 HTTPS 前缀；仅配置前缀不会启用镜像。将 `SP_GITHUB_PROXY` 设为空字符串（或全空格）可彻底禁用前缀代理，即使选择了 `mirror` 模式；未设置此变量与显式设空不同，前者使用默认前缀。Windows PowerShell 的某些版本会将空值视为删除变量，可设置 `$env:SP_GITHUB_PROXY = ' '` 或使用 `--asset-source=direct` 来明确禁用。前缀只处理 GitHub 下载链接，不重复添加。

镜像请求每个 URL 只尝试一次，响应头超时 8 秒，响应体有独立的空闲超时，失败即尝试原始源。连续 3 次网络错误、HTTP 错误或无效内容会在本次运行中关闭镜像，后续索引、素材和字体共享该状态；正在进行的镜像请求也会中止并回退。成功会清零连续失败次数；404 / 410 是资源不存在，不触发熔断。再次运行脚本会重新尝试手动启用的镜像。原始源的重试、已有文件跳过和 0.1.1 的清单缩减保护保持不变。

从历史下载记录派生的 Spine 补充贴图也按本次设置重新选择来源，禁用后不会沿用旧代理地址。

### 1.2 防火墙

- 第一次启动时 Windows 会弹出「Windows 安全中心警报」：勾选**专用网络**并点「允许访问」。
- 没弹窗或点错了，用**管理员** PowerShell 添加规则（下面的开机自启脚本也会自动添加）：
  ```powershell
  netsh advfirewall firewall add rule name="Stronghold Protocol" dir=in action=allow protocol=TCP localport=3000 profile=private,domain
  ```
- 家里的网络要是「公用网络」，Windows 会拦截入站连接。改成专用（管理员 PowerShell；网卡名用 `Get-NetConnectionProfile` 查看）：
  ```powershell
  Set-NetConnectionProfile -InterfaceAlias "以太网" -NetworkCategory Private
  ```
- `node tools/doctor.mjs` 会显示规则是否存在、每个网络的类型，以及朋友可用的地址。

### 1.3 固定局域网 IP（推荐）

主机 IP 变了，朋友收藏的地址就失效。推荐在**路由器**后台的「DHCP 静态分配 / 地址保留」里把小主机的 MAC 地址绑定到固定 IP（如 `192.168.1.50`）。也可以在 Windows「设置 → 网络和 Internet → 属性 → IP 分配 → 编辑」里手动设置（IP、子网掩码、网关、DNS 与路由器一致，且不要与别的设备冲突）。

### 1.4 开机自动在后台运行

先关闭 `start-windows.bat` 的窗口（否则端口冲突），然后在项目目录运行（会自动请求管理员权限）：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-service-windows.ps1
```

它会：运行一次 `tools/setup.mjs` → 把设置写入 `scripts\service.env.cmd`（node.exe 路径、端口等）→ 注册计划任务 **StrongholdProtocol**（开机 20 秒后以 SYSTEM 身份运行 `scripts\run-server.cmd`，无需登录；服务器退出后 5 秒自动重启）→ 添加防火墙规则 → 立即启动并显示状态。日志在 `logs\server.log`（超过 10 MB 自动轮换）。

| 需求 | 命令（都加在 `powershell -ExecutionPolicy Bypass -File scripts\install-service-windows.ps1` 之后） |
|---|---|
| 换端口 / 其他设置 | `-Port 8080`、`-Verify sample`、`-Combat server`、`-BindHost 127.0.0.1`（只给反向代理用） |
| 公用网络也放行 | `-AllowPublicNetwork`（一般不需要；Tailscale 网卡被识别为公用网络时可能需要） |
| 查看状态和最近日志 | `-Status` |
| 重启（更新代码后） | `-Restart` |
| 停止 | `-Stop`（下次开机仍会自动启动） |
| 卸载 | `-Uninstall`（删除计划任务、防火墙规则和 `service.env.cmd`） |

建议同时关闭睡眠，否则小主机会在无人操作时休眠：`powercfg /change standby-timeout-ac 0`。

<details>
<summary>替代方案：用 NSSM 注册成真正的 Windows 服务</summary>

```powershell
winget install NSSM.NSSM            # 或从 https://nssm.cc 下载
nssm install StrongholdProtocol "C:\Program Files\nodejs\node.exe" server\index.js
nssm set StrongholdProtocol AppDirectory C:\Stronghold-Protocol
nssm set StrongholdProtocol AppEnvironmentExtra PORT=3000 HOST=::
nssm set StrongholdProtocol AppStdout C:\Stronghold-Protocol\logs\server.log
nssm set StrongholdProtocol AppStderr C:\Stronghold-Protocol\logs\server.log
nssm start StrongholdProtocol
```

防火墙规则仍需按 1.2 手动添加。两种方式只选一种。
</details>

### 1.5 更新

```powershell
cd C:\Stronghold-Protocol
powershell -ExecutionPolicy Bypass -File scripts\install-service-windows.ps1 -Stop   # 装了开机自启时
git checkout -- data/assets.json    # 素材清单由 setup 重新生成，先还原以免 git pull 冲突
git pull
npm ci
node tools/setup.mjs                # 补下载新增的素材（已有文件会跳过）
powershell -ExecutionPolicy Bypass -File scripts\install-service-windows.ps1 -Restart
```

没装开机自启的话，最后一步改成重新双击 `start-windows.bat`。

#### 用整合包安装的：更新包

0.2.1–0.3.x 的旧发布曾有更新包 `Stronghold-Protocol-v<版本>-update.zip`；当前 `tools/package.mjs` 已不再生成 `--update` 包（会报 unknown argument），升级请用完整包/精简包或 `git pull`。旧说明：只含比之前的 0.2.x 版本改动过的文件（程序、数据、运行依赖，以及改动过的素材），通常只有几 MB。它用来升级用 0.2.0 及以后的完整包或精简包装好的文件夹（适用的版本写在 Releases 说明里）；全新安装、0.1.x 和 GitHub「Download ZIP」源码包请用完整包或精简包，`git clone` 的用上面的 `git pull`。

```powershell
cd C:\Stronghold-Protocol
powershell -ExecutionPolicy Bypass -File scripts\install-service-windows.ps1 -Stop   # 装了开机自启时；没装就关掉服务器窗口
Expand-Archive -Force <下载目录>\Stronghold-Protocol-v<版本>-update.zip C:\       # 解压到安装文件夹的上一层，合并进 C:\Stronghold-Protocol、覆盖同名文件
powershell -ExecutionPolicy Bypass -File scripts\install-service-windows.ps1 -Restart
```

没装开机自启的，最后一步改成双击 `start-windows.bat`。也可以在资源管理器里打开 zip，把其中 `Stronghold-Protocol` 文件夹的全部内容复制到安装文件夹，选「替换目标中的文件」。macOS / Linux：停止服务器后运行 `unzip -o Stronghold-Protocol-v<版本>-update.zip -d <安装文件夹的上一层>`（安装文件夹名为 `Stronghold-Protocol`）；不要用访达拖放，它会把同名文件夹整个替换掉。

启动时（双击启动、`npm start`、开机自启的计划任务、NSSM / systemd 都一样）服务器先完成更新：按 `MANIFEST.json` 核对全部程序文件（代码、数据、运行依赖、前端库和说明文档；素材归 setup 管，不在其中），删除 `UPDATE.json` 列出的、新版本不再使用的旧文件（只删内容与旧版本发布时完全一样的文件：自己改过的文件、自己装的内容包、`logs`、`.cache` 都不会动），再把 `UPDATE.json` 改名为 `.update-applied.json`，然后照常启动，日志里有一行「已更新到 v<版本>」。

- **文件夹不是更新包对应的版本**（例如 0.1.x、只解压了一部分、程序文件被改过）：服务器**不启动**，提示「这个更新包只能覆盖在 v0.2.0 … 的整合包安装上（检测到 N 个文件与 v<版本> 不一致或缺失）」并举出几个文件（开机自启的，`-Status` 显示的日志里能看到）。新旧文件混在一起运行，容易出现看起来像游戏 bug 的错误，所以宁可不启动。下载完整包重新安装，或把更新包重新完整解压一遍再启动（`UPDATE.json` 还在，会重新检查；在此之前什么都不删）。
- 只有说明文档、`scripts\`、`tools\` 里的文件不一致：照常启动，日志里列出是哪些文件。`UPDATE.json` 损坏：跳过并提示，按现有文件启动。
- **精简包装的也能用**：程序部分与完整包完全相同；更新包带着完整包里改动过的素材，其余素材仍由 setup 补齐。如果更新包带来了新的本地客户端素材清单（`data/local-assets.json`）而这台电脑没有对应的素材，启动时会提示：从同一版本的完整包复制 `public/assets/local/`（第 6 节），或运行 `node tools/setup.mjs --local` 提取，不需要时删掉 `data/local-assets.json` 即可。
- 更新包不联网、不会自动更新，和完整包一样从 Releases 手动下载。`npm run doctor` 的「文件校验 MANIFEST.json」一行随时显示全部程序文件是否与这个版本一致（源码目录没有这个文件，不做校验）。

不用更新包也可以：停止服务器，把新版本的整合包解压到新目录后从那里启动（完整包已含素材；装了开机自启的，在新目录重新运行一次 `install-service-windows.ps1`）。用精简包或 GitHub「Download ZIP」源码包的：解压新版本后，把旧目录里的 `public\assets`、`public\fonts`、`.cache` 和 `data\local-assets.json`（若有）复制过去，可避免重新下载（setup 只补下新增的素材）。

## 2. 让不在同一网络的朋友加入

### 2.1 Tailscale / ZeroTier（推荐给家用小主机）

组一个虚拟局域网：不需要公网 IP、不需要改路由器、不暴露到互联网。

- **Tailscale**：主机和朋友都安装 <https://tailscale.com/download>（Windows：`winget install Tailscale.Tailscale`）并登录。朋友用自己的账号时，在 Tailscale 管理后台把这台主机「Share」给他们，或邀请他们加入你的 tailnet。朋友访问 `http://<主机的 100.x.y.z 地址>:3000`（`tailscale ip -4` 查看；开了 MagicDNS 也可以用 `http://<主机名>:3000`）。
- **ZeroTier**：在 <https://my.zerotier.com> 创建网络，主机和朋友安装客户端并加入同一个 Network ID，在后台勾选授权成员；访问 `http://<主机的 ZeroTier IP>:3000`。
- 连不上时运行 `node tools/doctor.mjs`：看 VPN 网卡是否被 Windows 识别为「公用网络」，是的话按 1.2 改为专用，或安装自启时加 `-AllowPublicNetwork`。

### 2.2 cloudflared 临时隧道（朋友什么都不用装）

```powershell
winget install --id Cloudflare.cloudflared      # macOS: brew install cloudflared
cloudflared tunnel --url http://localhost:3000
```

把输出的 `https://xxxx.trycloudflare.com` 发给朋友。页面是 https 时客户端自动改用 `wss://`，不需要任何配置；服务器会通过隧道转发的 `CF-Connecting-IP` 识别真实来源（`TRUST_PROXY=auto`）。临时隧道每次启动地址都不同，且没有可用性保证；需要固定地址请使用 Cloudflare 账号 + 自己域名的「命名隧道」。

**固定访问地址能省很多流量**：浏览器的缓存、设置、统计和断线令牌都按地址（域名或 IP + 端口）分开保存。地址一换，对玩家来说就是一个新网站：每个人进游戏都要把图片、模型和音频重新下载一遍（第一局约 20–50 MB），设置和本机统计也看不到了。临时隧道每次重启都换域名，所以固定朋友圈子长期开服时，建议用命名隧道、Tailscale（2.1）或固定的公网 IP / 局域网 IP（1.3），让大家一直用同一个地址。

### 2.3 路由器端口转发

仅当你有**公网 IPv4**（很多宽带是运营商级 NAT，没有公网 IP，此时请用 2.1 / 2.2）：

1. 先按 1.3 固定主机的局域网 IP。
2. 路由器「虚拟服务器 / 端口转发」：外部端口 3000（或任意端口）→ 内部 `主机IP:3000`，TCP。
3. 朋友访问 `http://<你的公网 IP>:外部端口`。

注意：游客不需要账号也能进来（独立模拟 / 建同盟）；本 fork 的**野排匹配需要登录**，账号与统计存在服务器本机的 `node:sqlite`。知道地址的人都能进来。服务器对来自互联网的连接有按网络的数量限制（每个网络最多 64 个连接，房间 / 对局数量也有上限），但仍建议不玩时关掉转发，或优先用 Tailscale。

### 2.4 反向代理与 HTTPS（有域名时）

必须部署在**域名根路径**（客户端使用 `/data/`、`/vendor/`、`/ws` 等绝对路径，不支持挂在子路径下）。代理需要转发 WebSocket 升级（路径 `/ws`）。建议让服务器只监听本机：`HOST=127.0.0.1`（Windows 自启：`-BindHost 127.0.0.1`）。

**Caddy**（自动申请 HTTPS 证书，WebSocket 无需额外配置）：

```caddy
game.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

**Nginx**：

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}
server {
    listen 443 ssl http2;   # 新版 Nginx（1.25.1 起）写成 listen 443 ssl; 加一行 http2 on;
    server_name game.example.com;
    ssl_certificate     /etc/letsencrypt/live/game.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/game.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 1h;      # WebSocket 长连接
    }
}
```

**HTTP/2**：客户端由数百个小脚本模块组成（0.2.0 起进入对局时约 340 个），隔着公网时建议让代理以 HTTP/2 提供页面：所有模块走同一条连接，远距离玩家首次进入对局明显更快。Caddy 默认就是 HTTP/2；Nginx 见上面的 `http2`。服务器本身只说 HTTP/1.1，局域网或本机游玩不受影响。HTTP/2 省的是往返等待，不减少字节数。

**压缩**：服务器自己压缩脚本、样式、数据和 Spine 的 `.skel` / `.atlas`：浏览器支持 brotli 时用 brotli（0.2.6 起，质量 5，比 gzip 快且更小：实测 `.skel` 小约 27%、游戏数据 JSON 小约 26%、前端库小约 14%、脚本小约 5%），否则用 gzip；图片和音频本来就是压缩格式，原样发送。浏览器只在 HTTPS 页面（以及 `localhost`）上声明支持 brotli，所以通过代理或隧道的 https 地址访问时用 brotli，局域网里的 `http://192.168.x.x:3000` 这类地址用 gzip。代理不需要另开压缩（Caddy 的 `encode`、Nginx 的 `gzip` 遇到已经压缩的响应会跳过）。

**Cloudflare 缓存**（命名隧道或自己的域名经过 Cloudflare 时）：Cloudflare 默认只缓存常见扩展名，`.skel`、`.atlas` 和没有扩展名的音频地址 `/media/…` 都不在其中，每个请求都会回到开服的电脑。在 Cloudflare 控制台的「缓存规则」里加一条：主机名是你的游戏域名、且 URI 路径以 `/assets/`、`/fonts/` 或 `/media/` 开头时「符合缓存条件」，边缘 TTL 选「使用源站的 Cache-Control」。0.2.6 起素材清单里的地址带内容哈希（`/assets/~<哈希>/…`），服务器给这类地址一年的 `immutable`，换了内容的文件会换地址，所以长期缓存是安全的；`/data/`、页面和脚本不要加进规则（它们要随服务器更新）。注意：边缘公开缓存官方素材会增加被投诉的风险，大量媒体文件也要留意 Cloudflare 的服务条款；只给自己人玩时不加这条规则也可以。

https / wss 说明：页面通过 https 打开时客户端自动连接 `wss://同一域名/ws`；http 时用 `ws://`。服务器本身只提供 http，证书由代理 / 隧道负责。代理与服务器在同一台机器或内网时，`TRUST_PROXY=auto` 会信任它的 `X-Forwarded-For` / `X-Real-IP`；代理在公网另一台机器上时设 `TRUST_PROXY=1`（同时确保游戏端口只对代理开放）。

## 3. Docker

```bash
# A) 构建时下载素材（需要联网，约 550 MB）
docker build -t stronghold-protocol --build-arg FETCH_ASSETS=1 .
docker run -d --name stronghold -p 3000:3000 --restart unless-stopped stronghold-protocol

# B) 不把素材打进镜像：先在宿主机运行 node tools/setup.mjs，然后挂载
docker build -t stronghold-protocol .
docker run -d --name stronghold -p 3000:3000 --restart unless-stopped \
  -v "$PWD/public/assets:/app/public/assets:ro" stronghold-protocol
```

镜像从源码（`git clone`）构建，Releases 的整合包不含 `Dockerfile`。镜像基于 `node:22-alpine`，多阶段构建，只含生产依赖；`public/vendor` 在构建时生成。`.dockerignore` 排除了 `public/assets`（不会把宿主机素材打进构建上下文）；`public/fonts`、`data/assets.json` 和 `data/local-assets.json` 若存在会被复制进去。环境变量同 README（`-e SP_VERIFY=sample` 等）。健康检查：`GET /healthz`。

docker compose 示例：

```yaml
services:
  stronghold:
    build:
      context: .
      args: { FETCH_ASSETS: "1" }
    ports: ["3000:3000"]
    restart: unless-stopped
    environment:
      SP_VERIFY: "off"
```

## 4. macOS / Linux 常驻

- 临时开服：`scripts/start.sh`（或 `npm start`），保持终端窗口打开。macOS 首次会询问是否允许 node 接受传入连接，选「允许」。
- Linux systemd（`/etc/systemd/system/stronghold.service`，路径与用户按实际修改）：

  ```ini
  [Unit]
  Description=Stronghold Protocol game server
  After=network-online.target
  Wants=network-online.target

  [Service]
  WorkingDirectory=/opt/Stronghold-Protocol
  ExecStart=/usr/bin/node server/index.js
  Environment=PORT=3000 HOST=::
  Restart=always
  RestartSec=5
  User=stronghold

  [Install]
  WantedBy=multi-user.target
  ```

  `sudo systemctl daemon-reload && sudo systemctl enable --now stronghold`；日志 `journalctl -u stronghold -f`；防火墙 `sudo ufw allow 3000/tcp`。

## 5. 排错

| 现象 | 处理 |
|---|---|
| 任何问题 | `node tools/doctor.mjs`：Node 版本、依赖、素材完整性、端口、局域网地址、防火墙、网络类型 |
| `端口已被占用 / EADDRINUSE` | 已经有一个服务器在运行（自启任务？）或其他程序占用 3000：换端口 `scripts\start-windows.bat --port 3001` |
| 朋友打不开页面 | 防火墙规则 / 网络类型（1.2）；确认用的是 `LAN` 地址而不是 `localhost`；访客 Wi-Fi 常开启「AP 隔离」；不在同一网络请看第 2 节 |
| 画面是占位图、没有声音 | 素材没下完：重新运行 `node tools/setup.mjs`（会续传）；缺失明细在 `.cache/assets-report.json`。默认仅原始源和 jsDelivr；可用 `--asset-source=mirror` 手动开启前缀镜像（见上文） |
| 素材下载很慢 / 失败 | 网络问题可随时中断，重新运行会跳过已完成的文件；`node tools/fetch-assets.mjs --concurrency=4` 降低并发。有文件没下载成功时，素材清单 `data/assets.json` 保持不变（脚本列出缺少的条目并以非零状态结束；游戏里缺的图片用占位图，缺的声音不播放），重新运行即可补齐 |
| 表情显示成默认图标、「玩法说明」只有文字要点 | 素材没下载完整：重新运行 `node tools/setup.mjs`（表情和教程图随其他素材一起从公开镜像下载，不需要客户端）；缺失明细在 `.cache/assets-report.json` |
| 本地提取失败 | 游戏照常运行，只是第 6 节表格里的几样换成替代样式。确认客户端已下载全部资源；Python 版本太新导致依赖安装失败时，安装 Python 3.12 后删除 `.venv-extract` 再运行 `node tools/setup.mjs --local` |
| 3D 棋盘没出现 | 需要本地提取的棋盘贴图（`node tools/doctor.mjs` 会显示「3D 棋盘可用」），以及支持 WebGL2 的浏览器。没有客户端的服务器可以从同一版本的整合包复制本地素材（第 6 节） |
| 素材地址里的 `~` 加一串字母数字 | `/assets/~<哈希>/…` 是 0.2.6 起的带版本地址（见第 0 节「网络」），浏览器可以长期缓存，属于正常现象。怀疑它导致问题时，可以用 `SP_ASSET_INDEX=0` 启动服务器临时关闭（清单改回普通地址），并请在 issue 里说明 |
| 想知道开服电脑上传了多少流量 | 浏览器打开 `http://localhost:3000/healthz?traffic=1`（换成你的端口）：`traffic.http` 是服务器启动以来各类内容（`assets` 图片和模型、`audio` 音频、`code` 页面和脚本、`data` 游戏数据和素材清单）发出的字节数和请求数（压缩后的实际字节，`notModified` 是只回了「没变」的 304），`traffic.ws` 是 WebSocket 的线上字节（`wireOut` / `wireIn`，压缩后）和压缩前的消息字节（`payloadOut` / `payloadIn`）。数字只在内存里，重启后从 0 开始；只有本机和局域网（含虚拟局域网地址）的访问能看到，公网访问者（包括经隧道 / 反代转发来的）只拿到普通的 `/healthz`。玩家那边：设置 →「问题反馈」复制的诊断里有一行 `traffic:`，是这个页面从打开起下载的字节数（`cached` 是浏览器缓存直接给的，不占流量；`external` 是其他网站，例如 Google 字体） |
| 断线 | 同盟模拟 10 分钟内、独立模拟 24 小时内（`config.constants.singleReconnectTime`）用同一浏览器重新打开页面，自动回到原座位。同盟掉线期间按原阵容自动作战、到时自动准备（不会代为购买；想让 AI 代打请用「离开模拟 → 暂离（AI 托管）」）；独立模拟不计时，等你回来 |

## 6. 本地客户端素材（可选）

`public/assets/local/` 里的官方素材是从本机安装的《明日方舟》客户端里提取的（`tools/local-extract`，DESIGN §13）：`node tools/setup.mjs` 检测到客户端时会询问是否提取，之后可以用 `node tools/setup.mjs --local` 重新提取，或用 `--game "<…/StreamingAssets/AB/Windows>"` 指定客户端目录。`data/local-assets.json` 是这次提取的**本机清单**（git 忽略）；`data/local-assets.committed.json` 是**随仓库提交**的清单，列出 `public/assets/local/**` 里已经提交的那部分素材（由 `node tools/local-extract/committed-manifest.mjs` 生成）。服务器在找不到本机清单时就用提交清单来顶（`server/http/static.js`），所以 `git clone` 下来的源码仓库**不需要提取**也能拿到这些官方素材；setup / fetch-assets 从公开镜像下载的素材不包含这部分，Releases 的完整包里也都带上了。

没有本地素材时游戏照常运行，只是下面几样换成替代样式：

| 内容 | 没有本地素材时 |
|---|---|
| 官方 3D 棋盘（贴图、模型、地图特效） | 2D 棋盘，地块由程序绘制 |
| 各战场的官方场景（沙地等 11 个战场，0.2.5 素材包；完整包在提取后带上，精简包和源码可在本机下载并提取，见下） | 3D 棋盘用程序生成的金属地块 |
| 部分官方界面图标与底板：交流按钮和表情面板的边框、暂停面板、装备替换窗口、干员调配界面、队友状态与漏怪标记、模组类型图标等 | 样式相近的替代图形、图标或文字 |
| 灼热 / 炽焰源石虫的官方模型 | 染成橙色 / 红橙色的普通源石虫 |
| 40 个召唤物的官方模型（多数自选召唤物，以及凯瑟琳的爬行号·防护单元、凛御银灰的风雪之眼；公开镜像没有） | 召唤物头像（菱形底板） |
| 部分官方战斗特效贴图（卡尔茨 S2 的 `fx/kalts2` 组，以及本季可见阵容全体 118 名干员各自的 `fx/<charId>` 组，见 `EFFECT_FX_BUNDLES`） | 按官方配色手绘的程序化特效（始终可用，离线、无客户端也能画）；没有特效包 / 特效包为空的干员保持程序化 |
| **官方战斗特效运行时（0.3.0 起）**：干员的普攻 / 技能 / 天赋 / 浮游单元 / 状态循环按官方 prefab 播放；需要 per-machine 的 `data/local-fx.json`（约 1.2 MB）+ `public/assets/local/fx/**`（约 291 MB，**已随仓库提交**） | 本作程序化 / 本地贴图两层（`public/js/render/fx/**`，始终可用、离线；设置里「官方特效」也只有提取到清单时才显示）—— **缺 `data/local-fx.json` 时不报错、不空白**，只是看不到官方特效 |

表情（6 套 × 6 个）和「玩法说明」的 19 页教程图公开镜像也有：`node tools/setup.mjs` 会和其他素材一起下载（约 21 MB），不需要客户端；有本地素材时优先显示本地的。

**没有客户端的服务器**想要上表中的官方素材：从**同一版本**的完整包（[Releases](https://github.com/dxingkongzhixia/stronghold-protocol-secondary-development-download/releases)）里，把 `public/assets/local/` 文件夹、`data/local-assets.json` **和 `data/local-fx.json`**（0.3.0 起的官方战斗特效清单；per-machine、约 1.2 MB）复制到服务器项目目录下的相同位置。服务器每次请求都会重新读取这几处，不必重启，玩家刷新页面即可。一定要用与服务器代码相同版本的完整包：各版本提取的内容和清单可能不同（例如灼热 / 炽焰源石虫的模型是 0.1.0 之后才加入的，召唤物模型是 0.2.0 加入的），混用其他版本的文件会缺图或用错图。复制后 `node tools/doctor.mjs` 会显示本地素材的条目数和「3D 棋盘可用」；**官方特效是否可用**可以直接看 `GET /data/local-fx.json` 是不是非空（空清单 → 客户端静默走本作特效）。

**只更新了 `public/assets/local/fx/**` 还不够**：`data/local-fx.json` 是每台机器自己的清单（不随 git 推送）。仓库新增官方特效 prefab（例如 2026-12-14 的源石地块 `map_promote_01`）后，只把新素材推到服务器、没同步这份清单时，客户端找不到 prefab 会静默退回程序化/旧特效（源石地板会变成程序化棕色壳，没有红色光幕）。部署素材变更时请一并上传当前机器的 `data/local-fx.json`（或在那台机器重新提取 fx）；`node tools/doctor.mjs` 的「官方特效清单」会对照 `public/assets/local/fx/index.json` 的 `generic.tile`，清单缺少 `map_promote_01` 等时会提示重新提取。

**0.2.0 之前提取过的**：召唤物模型是 0.2.0 新增的提取项，旧的提取结果里没有（`node tools/setup.mjs` 会提示「缺少新版的自选召唤物模型」）。有客户端的电脑运行 `node tools/setup.mjs --local` 重新提取即可，只想补这一项也可以在提取用的 Python 环境里运行 `tools/local-extract/extract.py --only spine/token`（新文件写入 `public/assets/local/spine/token/`，清单里其他条目保持不变）。

**各战场的官方场景**（0.2.5 素材包，维护者 2026-10-12：可以进完整包；精简包和源码安装可以在本机下载）：官方棋盘是每个战场一个做好的场景（11 个战场，其中 9 个是沙地）。场景包只在赛季开放期间随客户端分发，赛季外的客户端里没有。仓库不存放这些官方文件。有客户端的电脑可以 `node tools/setup.mjs --scenes`（询问或强制下载并提取；`--no-scenes` 跳过）。也可以分两步：`python3 tools/local-extract/fetch_scenes.py`（从官方 CDN 下载赛季版本 `26-04-13-12-31-42_e9b560` 的 33 个场景包，共 22,801,308 字节，放进 `.cache/official-scenes/`；`--list` 只看清单不下载），再用提取环境的 Python 运行 `tools/local-extract/extract.py --only scene`（材质和贴图仍取自本机客户端；`--game` 可指定客户端目录）。没有 Python 3.8+，或 UnityPy / lz4 / Pillow 没装好时，setup 只提示并继续，3D 棋盘用金属地块。没有客户端时贴图取不出来，从同一版本的完整包复制 `public/assets/local/` 和 `data/local-assets.json`。作者估计每个场景在进对局时另下载约 2–7 MB，各场景共用贴图约 3 MB；本机没有跑过提取，完整包因此增加的解压体积没有实测。

**3D 棋盘贴图的下载量**：每位玩家进入对局时都要从开服的电脑下载 3D 棋盘的 12 张贴图。提取时会给这 12 张各写一份 WebP（颜色贴图有损、质量 95，法线和数据贴图无损），清单里列的是 WebP，同名 PNG 留在旁边给裁切工具和 setup 用。这部分下载量从约 6.7 MB 降到约 2 MB，网速慢的远程联机最明显。只有 PNG 的本地素材（例如在这一改动之前提取的）可以用提取时的 Python 环境运行 `tools/local-extract/extract.py --webp` 就地补上，只需要 Pillow，不需要客户端。

**「玩法说明」教程图的下载量**（0.2.6 起）：本地提取的 19 页教程图每页 1.2–1.5 MB，玩家每翻一页都要从开服的电脑下载。提取时同样给每页写一份 WebP（有损，质量 90，放大两倍对比看不出差别），清单列 WebP，PNG 留在旁边；19 页合计从约 25.6 MB 降到约 4.2 MB。看说明时只预载下一页（以前前后两页都预载）。已经提取过的同样用 `tools/local-extract/extract.py --webp` 补上。

## 7. 打包发布（维护者）

Releases 的 zip（完整包、精简包；旧版本曾有更新包）由 `tools/package.mjs` 生成，在**源码仓库**里运行（整合包里没有这个工具）：

```bash
npm run package -- --dry-run --list   # 只检查：列出每个文件和大小，不写任何文件（精简包加 --lite）
npm run package -- --out <目录>        # 完整包 Stronghold-Protocol-v<版本>.zip
npm run package:lite -- --out <目录>   # 精简包 Stronghold-Protocol-v<版本>-lite.zip
# --update 包已停用：tools/package.mjs 不再接受该参数
```

提取了官方战场场景时（0.2.5），完整包会带上 `public/assets/local/scene/`（`--dry-run` 摘要里会打印 `battlefield scenes` 一行）；没提取也能打包，3D 棋盘回退金属地块。要带上 11 个官方场景，先运行 `python3 tools/local-extract/fetch_scenes.py`，再运行 `python3 tools/local-extract/extract.py --only scene`（或 `node tools/setup.mjs --scenes`），然后再 `npm run package`。这些文件自 **2026-10-14** 起已纳入版本库（此前被 git 忽略，绝不提交），所以源码仓库里就有；精简包仍不带场景，`.cache/official-scenes/` 在拒绝名单里。

- **打进去的**：`git ls-files` 里的 `server/`、`shared/`、`data/`、`public/`（不含 `public/dev/`）、`packs/`（随仓库提交的内容包；只在本机安装、没提交的不打进去）、启动脚本、玩家会运行的工具（setup、vendor、fetch-assets 与 `tools/assets/`、doctor，以及 setup 调用的 `tools/local-extract/` 和 `crop-board-atlas.mjs`）、服务器和 fetch-assets 读取的 4 张研究数据表（`docs/research/` 的 `03-operators`、`05-enemies`、`05-maps`、`07-assets` 四个 JSON）、`package.json` / `package-lock.json`、许可证与说明（`LICENSE`、`NOTICE.md`、`THIRD-PARTY-NOTICES.md`、`README.md`、`CHANGELOG.md`）、`docs/PLAYING.md` 和本文；然后在临时目录里生成 `packs/index.json`（打进去的语言包和内容包的列表，供纯静态托管使用；服务器自己会实时列出，见 [PACKS.md](PACKS.md)），再 `npm ci --omit=dev` 装上运行依赖和 `public/vendor`。完整包再加上 `data/assets.json` 列出的素材、`public/fonts`，以及本地提取的 `public/assets/local/` 和 `data/local-assets.json`。磁盘上有、清单却没列出的文件不打进去（例如 0.2.0 移出自选的焰狐龙梓兰的旧素材）。
- **不打进去的**：`test/`、维护用的工具（数据构建、golden、botbench、i18n、导入检查、本工具等）、`scripts/make-windows-bundle.mjs`（Windows 便携包，见 [WINDOWS.md](WINDOWS.md)）、其他文档、研究笔记和 `docs/img/`、`handoff/`、`.github/`、`types/`、lint / 编辑器 / Docker 配置。和 0.1.x 的整树打包（全部跟踪文件加上 `public/assets` 的全部内容）相比，0.2.0 的完整包少了约 640 个文件、解压后小约 26 MB，zip 小约 8 MB。
- **打包前的检查**（`--dry-run` 也全部做一遍）：拒绝名单（`pv`、`review`、`.cache`、`.claude`、`.git`、`logs`、`.env`、`scripts/service.env.cmd`、`handoff`、`test` 等）；每个打进去的模块的相对导入、玩家用的 npm 脚本（start / setup / doctor / launch / postinstall / vendor / assets）都指向包里的文件；完整包里 `data/assets.json` 和 `data/local-assets.json` 列出的文件都在（缺了先运行 `node tools/fetch-assets.mjs`）；没有只差大小写的两个路径；包里的文件（二进制素材也查）不含个人目录路径（`/Users/…`、`C:\Users\…`、`/home/…`）或本机的账户名（运行时从系统读取；`SP_PACKAGE_SCAN_NAMES=a,b` 可以再加名字）；打进去的已跟踪文件没有未提交的改动（重新生成的 `data/assets.json` 要先提交）。有任何问题都会列出原因、以非零状态结束，不写 zip；正式打包时还会核对临时目录里的文件和计划完全一致。
- **玩家包里的脚本和文档链接**：临时目录里的 `package.json` 只留下每条 `node <文件>` 都指向包内文件、并且至少指出一个文件的脚本（`start`、`dev`、`setup`、`doctor`、`launch`、`postinstall`、`vendor`、`assets`）。`test`、`golden`、数据构建、lint、本工具等不留，避免玩家运行 `npm test` 时在没有测试文件的情况下得到「0 个测试、成功退出」。`README.md`、`CHANGELOG.md`、`NOTICE.md`、`THIRD-PARTY-NOTICES.md`、`docs/PLAYING.md` 和本文里，指向包内没有的文件的相对链接改成该版本 GitHub 标签上的同一路径（版本号去掉末尾的 `-dev` 后加 `v`；图片用 `raw`，其余用 `blob`）；`../../releases/latest` 改为仓库的 Releases 地址。源码仓库里的这些文件仍是相对链接。
- **需要**：已下载素材的仓库（完整包）——打包前先联网运行一次 `node tools/fetch-assets.mjs`，补齐清单计划但本机还没有的素材（清单只列出磁盘上有的文件，打包工具看不出缺了哪些；`data/assets.json` 有变化就先提交）；能访问 npm 的网络（`npm ci`）；`zip`（或 bsdtar 的 `tar`，Windows 10 起自带）。`--out` 默认是系统临时目录下的 `stronghold-protocol-release`，不能在仓库里面；`--force` 覆盖已有的 zip，`--keep-stage` 保留打包用的目录供检查。

**资源中继（发布顺序的第一步）**：本项目自己的素材源在中继机 `https://relay.strongholdprotocolcsym.top:56148` 上（103.205.254.40，ssh `-p 57435`，NAT 56148→8080，证书走 DNS-01；2026-10-26 从旧阿里云北京机迁来），**先** `node tools/push-assets-relay.mjs`（推即部署），**再** `node tools/push-gitee.mjs` 推 github 主仓 + gitee 镜像。中继机的接入、路由与 nginx 配置见 [`docs/ASSETS.md`](ASSETS.md)「The relay」，发布顺序见 [`docs/AI-WORKFLOW.md`](AI-WORKFLOW.md) (c)。

**域名与 HTTPS（备案后）**：生产域名 `strongholdprotocolcsym.top`（备案 **浙ICP备2026085059号-1**，页脚展示）。要启用 HTTPS 与本地缓存：

1. **解析**：给域名加 A 记录指向生产机（`183.66.27.19`），www 子域按需。
2. **证书**：在反代（宝塔 / nginx / caddy）上签证书并启用 HTTPS，HTTP 跳转 HTTPS。
3. **⚠️ 中继也要 HTTPS**：HTTPS 页面**不允许**明文 `http://` 子资源（mixed content），`http://123.57.150.185` 会被浏览器拦掉、客户端静默回退到免费 CDN。给中继一个**子域名**（如 `relay.strongholdprotocolcsym.top`，备案覆盖主域名）并在中继机上签证书，然后把 [`public/asset-mirrors.json`](../public/asset-mirrors.json) 的第一个源改成 `https://…`（服务器端的 `/asset-index.json` 会跟着它走，见 `server/assetindex.js` `assetSources()`）。
4. **验证**：HTTPS 下 **Service Worker 才会注册**（本地缓存 / 增量同步那条链），`设置 → 美术资源缓存` 出现；用 `node tools/check-delivery.mjs --live` 核对链条顺序与 `fromCache`。
5. **备案号页脚**：i18n 键已存在，但当前标题页**尚未渲染** `.title-beian`；上线前需补上并加测试钉住。

## Bot rehearsal delegation and training samples

| option | meaning |
|---|---|
| `SP_BOT_REHEARSAL=host` | offer an AI teammate's layout rehearsal to the current human host's browser (a kill switch: unset/`off`/`server` keeps it on the server; `host`/`on`/`1`/`true`/`yes` enable it; also `startServer({ botRehearsalDelegate })`). Resolved by the lobby and forwarded to hosted matches, including `hostId`/`setHost` so the task targets the current host; a data-only content set runs on the host page's checked copy, while scripts/native/unloaded sets answer `error` and the server rehearses itself immediately |
| `SP_TRAINING=on` | enable the bot-rehearsal training recorder (**opt-in, default off**; it writes `var/training.db`, its own SQLite file, with a 2 GB disk guard) |
| `SP_AGENT_SEATS=on` | enable **agent seats** (docs/AGENT-SEATS.md): a real player mints a one-time invite and an external AI takes a bot seat through ordinary `g.*` intents. **Opt-in, default off**; no API key and no outbound call. The seat is bound to the inviter: leave/kick releases it at once, a disconnect after 30 s || `SP_TRAINING_SAMPLE=0.25` | fraction of bot preps kept on the server while delegation is on, so their scores (the labels) are recorded |

### Bot rehearsal delegation switch（单独控制）

`SP_BOT_REHEARSAL` 是**启动默认值**；运营后台（`/admin` →「界面」→「Bot 彩排下放」）可以随时在线覆盖，无需重启：

| 值 / 入口 | 行为 |
|---|---|
| 环境变量 `SP_BOT_REHEARSAL=host\|on\|1\|true\|yes` | 启动默认**开启**：AI 队友的候选站位交给当前房主浏览器 Worker 计算；超时（默认 3 s）或内容集含脚本/native 时服务端立即接管 |
| 环境变量未设置 / `off` / `server` / `0` | 启动默认**关闭**：服务端切片彩排（原行为） |
| 后台「自动」 | 删除 `var/bot-rehearsal.json`，重新跟随环境变量 / `startServer({ botRehearsalDelegate })` |
| 后台「开启」/「关闭」 | 写入 `var/bot-rehearsal.json`（`{"mode":"on"}` / `{"mode":"off"}`），覆盖环境变量；**对之后新开的对局生效**，已在进行的对局保持原设置 |
| HTTP API（需 owner/admin token） | `GET /admin/api/bot-rehearsal` → `{ok, mode:'auto'\|'on'\|'off', enabled}`；`POST /admin/api/bot-rehearsal` body `{mode:'auto'\|'on'\|'off'}`（只读 token 不可 POST，写入记 `var/admin-audit.log` 的 `bot-rehearsal` 事件） |

优先级：**后台文件 > 启动参数/环境变量 > 默认关闭**。`var/bot-rehearsal.json` 位于代码树外，部署不会覆盖；删掉该文件或后台选「自动」即回到环境变量。`/healthz` 的 `perf.loop` 与 match host 心跳可用来观察开启后的负载。

The recorder is best-effort: a failed write, or less than 2 GB free on the DB filesystem, drops samples and never
touches a match. Retention is handled by the (P2) trainer export/prune; the file is git-ignored and never served.

### The nightly trainer and the prior

- sh tools/install-training-cron.sh installs (idempotently) one crontab line: every 2 hours (`0 */2 * * *`) runs
  node tools/train-bot.mjs --auto under nice -n 19 / ionice -c3, as **www** (via runuser) so `var/training.db` and the
  published prior keep their owner — a root-owned `-wal` would freeze the recorder. The job skips itself while a match
  is running; the 2-hour cadence means a missed window is retried later the same day.
- It exports rows older than 14 days to var/training/archives/YYYY-MM.jsonl.gz (manifest with row counts + sha256),
  prunes them, fits the family prior and publishes server/match/botPrior.json **atomically** (previous kept as
  .prev) only when the hold-out gates pass; otherwise the previous prior stays.
- server/match/botPrior.js re-reads the file at the next bot prep (no restart). SP_BOT_PRIOR=off disables it;
  /healthz reports prior: { enabled, loaded, version, samples, rankCalls, applied, fallbacks }.
- Reports: var/training/report-YYYY-MM-DD.json; archives are pruned at 12 months or 6 GB (--months / --max-bytes).
- The trainer skips publishing when the fitted table is identical to the live prior (same `samples` and `byKey`), so the
  2-hourly schedule does not bump the version or hot-reload an unchanged prior; the report says `unchanged model`.
- To audit the current data without publishing, run `node tools/train-bot.mjs --dry-run` (it writes the report and
  never replaces the prior). To publish immediately, back up `server/match/botPrior.json`, then run
  `node tools/train-bot.mjs` **without** `--auto`; the gate must pass, the old prior is kept as `.prev`, and the
  running server picks up the new version at the next bot prep. `--auto` deliberately skips while a match is active,
  so it is not the command to use for a manual publish. The candidate priors only rank layouts for rehearsal;
  the rehearsal simulation still chooses the winner, and the heuristic first plan is always retained.

### Recording wiring (checked 2026-12-02)

- The row is handed over in `server/match/botPrepEndSteps` (after `legacy prepEnd`, so the applied plan is what the
  digest sees) and the rehearsal job must carry its per-candidate scores (`createRehearsalJob` exposes
  `job.results = run.score.results`). A refactor had dropped the call and the job's `results`, so `SP_TRAINING=on`
  recorded nothing between the 2026-11-14 prune and 2026-12-02: `var/training.db` stayed at 0 rows and the prior
  stayed at v3 (2026-10-23, act1/act2 only). `test/match/training-record.test.js` now covers both the wiring and a
  real bot rehearsal end to end.
- `node tools/matchrun.mjs --training [file]` records a headless run with the same rows (default `var/training.db`),
  and `--version act3autochess@V3_1` plays the 规程 data set. Use it to bootstrap samples on an idle box; the rows are
  the same rehearsal labels the live server writes.
- Dataset split: the prior key is `<stageId>|<round>` and stage ids are mode-specific (`act2autochess_*` /
  `act3autochess_*`), so 盟约 and 规程 rows can share one DB/one prior without leaking into each other's keys; a mode
  with no rows simply falls back to the heuristic. No separate dataset is needed — watch the per-stage counts in the
  trainer report instead.

## Content-set builds (room plugins)

| option | meaning |
|---|---|
| `SP_CONTENT_BUILDER=1` | build a room's content set in a child process (`server/plugins/contentBuilderChild.js`, started at boot) instead of on the server's thread; the lobby applies the set as soon as it is built. Off = the synchronous build (also the fallback when a build fails). |
| `SP_CONTENT_CACHE=1` | keep built sets on disk under `.cache/content-sets/` (default **on when the child builder is on**); a combination built before — including before a restart — is a file read, not a build. `0` disables it. |
| `SP_CONTENT_CACHE_DIR=…` | where those entries live (default `<repo>/.cache/content-sets`, bounded to 48 entries / 256 MB, oldest first out). |
| `SP_MATCH_HOST_MAX=1|2|…` | cap concurrent gameplay-plugin match hosts for a small server; defaults to the existing ceiling of 6 and is clamped to 1–6. Vanilla rooms are unaffected. |
| `SP_PLUGIN_DEBOUNCE_MS` | optional coalescing window for a host's plugin clicks. **Unset or 0 (recommended): the build starts at once and is applied when it finishes.** A large value is a fixed delay on every switch — the pre-2026-11 default of 5000 was removed from production on 2026-11-02. |

The production box runs `SP_CONTENT_BUILDER=1` with no `SP_PLUGIN_DEBOUNCE_MS`. The cache is safe to delete while
the server is stopped (it rebuilds on demand); killing the child process is harmless (the next build forks a new one).

**Diagnosis** — how the layers are keyed, why a rebuild can be silent, the traps hit on 2026-11-01/02 and the commands
to check a live box: [`PLUGIN-BUILD.md`](PLUGIN-BUILD.md).
