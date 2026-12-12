# MATCHMAKING §7–§12 — 退出与断线

Part of [MATCHMAKING.md](../MATCHMAKING.md)

## 7. 退出与断线

- **对局中退出**：沿用既有 `Match.onLeave` → 座位标记 `left`、`bot.js` **AI 接管**（本功能未改这块，仅复用）。
- **排队中退出**：`Matchmaker.leave` 立即移出池。
- **匹配瞬间掉线**：`createMatchedRoom` 只给**仍连接**的会话落座，空出来的座位由 AI 补上。
- **关闭浏览器 / 断线**（在线状态）：游客**立即**离线；登录用户保留"在线"**5 分钟**（`PRESENCE_GRACE_MS`）再离线——见 §12。断线不结束对局（AI 接管）。

## 8. 客户端界面

### 标题页 `screens/title.js` — 只有一个身份：博士代号 = 账号名

- 顶部 `博士代号 · CALLSIGN` 输入框**既是游客代号，也是登录 / 注册时的账号名**（不再有两个名字输入框）。
- **主按钮**动态化：
  - 未登录 + 输入框为空 → **「游客进入 · 随机代号」**：点击用 `randomGuestName()`（`游客` + 4 位数，`net.js`）进入，并提示「已随机生成游客代号「游客XXXX」」；
  - 输入了代号 → 「进入作战」，以该代号游客身份进入；
  - 已登录 → 「进入作战」，输入框锁定为账号名（`disabled`）。
- **「账号登录 / 注册」（可折叠）**：展开后 `登录 | 注册` 两个页签 + 一个密码框 + `登录并进入 / 注册并进入`。账号名取自上方代号框。成功后 `auth.ok` → 显示「已登录 · <账号名>」+「退出登录」，代号框自动填入账号名，token 存 `localStorage('sp.pref.authToken')`。
  - 表单抽到 `public/js/ui/account.js`（`AccountForm` / `AccountWho` / `AccountDialog`），标题页与大厅共用。
  - **不会"点不动"**：提交按钮只在**代号不可用 / 离线**时禁用；密码过短会在**点击后用 toast 提示「密码至少 6 位」**，并在下方显示提示语，不再默默置灰。
  - **重名会明确显示**：注册时如果代号已被占用（**不区分大小写**），表单内会**常驻红字**「代号「X」重名，已被占用 —— 请换一个」，同时弹 toast；改代号后自动清除。
- **关键修复**：`main.js` 让标题页在进入前也先发一次 `hello`（临时名 `博士`）。否则服务器以 `hello required` 拒绝 `auth.*`（`server/net.js` 要求先有 session），登录/注册按钮点了没反应。

### 大厅 `screens/lobby.js`

- 顶栏左侧 **「在线 N」** 徽标（`.online-badge`）：数据来自**服务器** `/healthz` 的 `online`（= 真实在线人数，含登录用户断线后 5 分钟宽限；与 `/admin` 同源；客户端每 15s 拉一次）。**点击打开游戏内浮层**（`OnlineOverlay`，复用游戏自己的组件/风格，数据取免令牌的 `/online/api`，每 4s 刷新）——列出 名字 / 是否登录 / 状态 / 房间，**不开新页面**。
- **在线玩家浮层的搜索 / 行→统计 / 返回来源（owner 2026-10-11 扩展）**：
  - **搜索**：卡片顶部一个搜索框（`TextField`，文本存 `ui.onlineFilter`，**只存内存、不持久**），按**代号 / 房间号 / 状态**（状态键如 `queue` 或其译名如「野排排队」，大小写不敏感）过滤；右侧显示「可见/总数」与清除按钮，无匹配时显示「没有匹配的玩家」；`/online/api` 的 4s 轮询与 名字 / 是否登录 / 状态 / 房间 各列不变。纯过滤函数 `filterOnlinePlayers(list, query)`（`screens/lobby.js`）。
  - **行 → 统计数据**：已登录玩家的行（带 `>` 箭头，`onlineStatsTarget` 判定）点开其**公开对局记录**（`server/stats.js` `stats.view`，只读），复用 `screens/stats.js` 的统计页——**不写新查看器**；游客 / 无名行不可点。**没有记录**或服务端读不到时给出明确空态 / 加载态，列表不受影响（`statsBodyState` 的 `no-target` / `empty`，见 §40.6）。
  - **返回来源**：从在线列表点开某玩家记录时记下来源（store 的 `ui.onlineStatsReturn`，**一次性、非持久**，与 §36.4 的 `ui.roomsReturn` 同一模式）。关闭统计页（返回按钮 / `Esc`）即**回到在线玩家浮层**并保留搜索文本；`Esc` 先弹回列表、再按一次才关列表。**只有在线列表这一入口置位**——标题 / 大厅「统计」按钮 / 等待室的入口（`openStats`）会清除该标记，关闭即普通关闭。返回标题 / 会话重置 / 房间接管（`backToLobby`、被踢、野排解散）一并清除。浮层开关本身也在 store（`ui.onlineOpen`），一次性标记由 `setOnlineStatsReturn` / `consumeOnlineStatsReturn` 维护（`public/js/store.js`）。
  - 测试：`test/ui/online-overlay.test.js`（过滤、行→统计接线含「无记录玩家」、返回来源生命周期）。
- 顶栏玩家名旁：**未登录**时显示 `游客` 徽标（`.me-chip__guest`）。
- 顶栏 **「登录 / 注册」** 按钮（仅游客显示）：打开 `ui/account.js` 的**账号弹窗**，把当前**游客身份升级为正式账号** —— 账号绑定到**当前会话**，房间 / 对局继续、`playerId` 不变（服务端 `Lobby.bindAccount`），升级后 `游客` 徽标消失、顶栏显示账号名。
- 模式卡 `MODE_CARDS`：**独立模拟 / 同盟模拟 / 同盟匹配** 三张（`.mode-card`，第三张 `id:'mm'`、图标 `signal`、英文 `ALLIANCE MATCHMAKING`；选中一张显示薄荷描边 + **「✓ 已选定」**）。选 **同盟匹配** 即把右侧操作区换成野排动作区，沿用原 **「搜寻队友（野排）」** 按钮与提示：未登录禁用并提示「需先在标题页登录 / 注册账号」；已登录提示「进入共享池，最多 5 分钟凑齐 4 人，不足由 AI 补位」。
- **匹配时不能创建房间**（owner 2026-10-11：「匹配的时候点同盟不要让其可以创建房间」）：**只要在池里**（`mm.queued`），或**当前模式是同盟匹配**，**「创建同盟」/「开始独立模拟」按钮一律禁用**并给出理由提示——排队中：「匹配中不可创建房间，请先退出匹配」；同盟匹配：「同盟匹配不会创建房间」。纯规则 `roomEntryPolicy(mm, roomMode)`（`screens/lobby.js`）返回 `{ blocked, reason, joinClearsQueue }`；`reason` 同时挂在按钮的 Tooltip 与下方 `.create-box__blocked` 提示上，`create()` 处理器也再拦一次（键盘 / 陈旧点击）。模式卡切换后 `entryPolicy` 每次渲染重算，**不会留下可点的陈旧创建按钮**；面板 **「✕ 退出匹配」** 一按（乐观清池 + `mm.state` 重同步）创建立即恢复可用。**加入同盟 / 观战不受影响**（见下）。
- 排队时在**右下角**（难度卡列表下方）渲染**状态面板** `MmPanel`（CSS `.mm-panel`，薄荷描边深色卡 + 括号角）：`ALLIANCE MATCHMAKING` 微型标签、`正在寻找同盟队友` + 动画信号 / 均衡条、右侧大号 `k/4`、细分隔线、难度 / 已等待 / 约 n 后由 AI 补位开局（`fmtMmClock`：不足 1 分钟显示「45s」，≥1 分钟显示 `m:ss`「4:55」，所以 5 分钟窗口不会只显示「300s」）、红描边的 **「✕ 退出匹配」** 按钮（→ `mm.cancel`）。数据全部来自 `mm.state`；文案描述**我们自己的规则**（共享池 / ≤5 分钟 / AI 补位），**不**采用参考站点的「仅匹配真人」「满四人后开始」。纯视图模型 `mmPanelView`（未排队 → `null`）与乐观清池 `clearMmQueue` 单独导出，便于测试。
- **匹配成功**：服务器广播 `room.state` → 路由进房，面板随 `mm.state queued:false` 消失。

### 野排 ≠ 同盟密钥（两条独立流程，别混）

- **同盟密钥**：手建房（`room.create`）得到房间码，或凭码 `room.join` 加入。房间**长期存在**、对局结束后**保留**可再来一局；房间界面显示 **「同盟密钥」**（复制密钥 / 邀请链接）。
- **野排**：`mm.join` 进池 → 匹配成功由 `createMatchedRoom` 建**临时房**（`room.auto=true`）。**不显示同盟密钥**（`room.js` 对 auto 房显示「野排队伍 · 对局结束后自动解散」而非 `InviteBox`）；对局结束**自动解散**，想再玩重新排队。
- 代码上全靠 `room.auto` 区分：`room.state` 带 `auto`，客户端据此决定 UI，服务端据此决定是否解散。
- 两者**互斥**：在池里就不能在房里、反之亦然（`mmJoin` 先退房；`create` / `join` 先退池）。所以大厅在池里时**禁用创建房间**（下方 `roomEntryPolicy` / 「匹配时不能创建房间」）；**加入同盟 / 观战**仍可用——点它们会进房并**自动退池**（服务端 `room.join` / `room.spectate` 在通过校验后 `mm.leave`，客户端也只在 `room.join` / `room.spectate` **成功后**才 `clearMmQueue()`，所以密钥错误那种**失败的加入保留队列**；`main.js onRoomState` 收到 `room.state` 时同样清）。

### 组件

- `ui/components.js` 的 `TextField` 增加可选 `type`（密码框），**并在密码框右侧提供「眼睛」按钮切换明文 / 密文**（新增 `eye` / `eyeOff` 图标）。
- 账号表单的提交按钮统一为 **`primary` 全宽按钮**（与「进入作战」等主按钮同款：绿色 + 斜纹 + 括号角），不再是灰色小方块；样式与全局按钮一致。

## 9. 运维 / 配置

| 项 | 默认 | 说明 |
|---|---|---|
| `SP_DB` | `<repo>/var/accounts.db` | SQLite 文件路径 |
| `MM_WINDOW_MS` | 300000 | 排队窗口 5 分钟（`shared/constants.js`，单一来源） |
| `MM_SEATS` | 4 | 每组成员数 |
| `SP_VERIFY` | `off` | 服务端**战斗结果校验**模式：`sample` ≈ 每 8 场复算 1 场、`all` 全复算、`off` 关；不一致时**用服务器自己的模拟结果**（不会误拒合法结果）。本机 `server-start.cmd` 已设为 `sample`，可在 `/admin` 看到 `校验 sample · 复算/不一致/拒收/接管` 计数 |
| `var/admin-token.txt` | 首次启动随机生成 | 管理页 `/admin` 的访问令牌（启动日志会打印完整 Admin 链接） |

- 启动：`npm start`（`main()` 以 `accounts: true` 启动，自动建库）。
- 测试默认**不启用**账号（`startServer` 只在 `opts.accounts === true` / 注入 `opts.auth`/`opts.db` 时建库），既有 48 个 `startServer` 测试不受影响。

## 10. 测试

- `test/server/auth.test.js`：密码哈希往返、名字清洗与长度、重名（不区分大小写）、登录、会话过期、**登录轮换作废旧 token**。
- `test/server/matchmaker.test.js`：满 4 即时成组、不足 5 分钟补 AI（`MM_WINDOW_MS=300_000` 默认窗口与 deadline 有专门用例）、分桶、取消 / 断线 / `IN_QUEUE`/`NOT_QUEUED`、`mm.state` 1Hz；`createMatchedRoom`、**退池**、**对局结束解散**、**单账号踢人**、`auth.logout`、**掉线补发结算回放**。`test/ui/mm-look.test.js`：`roomEntryPolicy`（排队 / 同盟匹配禁用创建、退出后恢复）、`fmtMmClock`、加入 / 观战自动退池。
- `test/server/admin.test.js`：状态判定、**在线/离线 presence**（游客断线即时离线 / 登录用户 5 分钟宽限）、快照计数、令牌鉴权、HTTP 路由。
- 运行：`node --test`（全部）。

## 11. 改动文件清单（落到本项目）

> 干净上游克隆在 `D:\DOTK\Stronghold-Protocol-github`（`master` @ `bdb0765`）。下面是本项目相对上游**新增 / 修改**的文件。

### 服务端
| 文件 | 改动 |
|---|---|
| `server/db.mjs` | **新增**：内置 `node:sqlite` 打开 / 迁移 / 内存库 |
| `server/auth.js` | **新增** `AuthService`：scrypt 哈希、名字清洗与校验、注册 / 登录 / 会话（登录**轮换作废旧 token**）、`listAccounts()`、`logout()` |
| `server/matchmaker.js` | **新增**：野排共享池（按难度分桶 / 5 分钟窗口 `MM_WINDOW_MS` / AI 补位 / `mm.state` / `leave`） |
| `server/bootgate.js` | **新增**：`BootGate` 启动预加载排队闸门（`bootSlots` 个通道、FIFO、`drain`、`holdMs` 兜底回收）——见 §14 |
| `server/admin.js` | **新增**：`/admin`(HTML)+`/admin/api/state`（令牌）、`buildPublicSnapshot`（免令牌 `/online/api`，含**可加入房间 `openRooms`**）、`statusOf` / `buildSnapshot`（含 `verify` 计数） |
| `server/lobby.js` | 注入 `auth`+`Matchmaker`；`accountToken` 绑定 + **单账号踢人**（`kickOtherSessions`）；`auth.*`/`mm.*`；`createMatchedRoom`/`makeBot`（`room.auto`）；`create` 存 **`room.public`**（单人房恒 false、野排 false）、`toState().public`；**`boot.claim`/`boot.release` + `bootGate`（§14 排队）**；成组失败通知；**退池**（create/join/leave/断线/返回）；对局结束**解散野排房**；退出登录；`stats().online` 走 presence；`removeMember`/`disposeRoom` 清 resync、给掉线者补结算回放 |
| `server/net.js` | `Session.accountId/accountToken`；`hello` 透传 `accountToken`；**`presenceOnline()`**（游客即时离线、登录 5 分钟宽限）；`closeSession()`（服务器端正确关会话）；`auth.*` 纳入 `HEAVY_TYPES` 限流 |
| `server/index.js` | 建库 + `AuthService` 注入；`/admin` 路由（令牌 + cookie）、`/online/api`；启动打印 Admin 链接；关闭时关库 |
| `server/match/Match.js` | `finish()` 取消 `_pubTimer` |
| `server/sim/Battle.js` | `spawnEnemy` 不再给敌人发友军 `deploy` 钩子；`_checkRedeploys` 部署被拒**退 DP** |

### 共享
| 文件 | 改动 |
|---|---|
| `shared/protocol.js` | `hello.accountToken`；`auth.register/login/logout`、`mm.join/cancel`；`room.create` 增设**可选 `public`**（缺省＝公开）；S2C `auth.ok/auth.error/mm.state` |
| `shared/constants.js` | `AUTH_*`（`AUTH_NAME_MAX = NAME_MAX_LEN`）、`MM_*`、**`PRESENCE_GRACE_MS`**；相关错误码与中文 |

### 客户端
| 文件 | 改动 |
|---|---|
| `public/js/net.js` | 账号 token 进出 `hello`；`authRegister/authLogin/mmJoin/mmCancel/setAccountToken`；`randomGuestName()` |
| `public/js/store.js` | `auth` / `mm` 状态切片 |
| `public/js/main.js` | `auth.ok/error`、`mm.state`、`room.closed{matched-end}` 接线；token 持久化；**重连/会话重置清排队态**；标题页临时 `hello` |
| `public/js/screens/title.js` | **重做**：博士代号=账号名；`AccountBox` 折叠登录/注册；空代号→游客随机代号进入 |
| `public/js/screens/lobby.js` | 三张模式卡 `MODE_CARDS`（含「同盟匹配」）+ 野排状态面板 `MmPanel` / `mmPanelView` / `clearMmQueue`（右下角，替代旧的居中 `MmOverlay`）；游客徽标；**「在线 N」徽标 + 游戏内 `OnlineOverlay`**；**「公开同盟」`PublicAlliances`（4s 轮询 `/online/api` 的 `openRooms`，最多 3 个密钥、点击即加入）**；**建房 `公开 / 不公开` 二选一（`lobby.public`）**；账号弹窗；返回时退池 |
| `public/js/screens/room.js` | 野排房不再显示「同盟密钥」，改「野排队伍 · 对局结束后自动解散」；「同盟密钥」框显示 **公开 / 仅密钥** 徽标（`room.public`） |
| `public/js/screens/game.js` | `commitFacing` 定时器随卸载清理 |
| `public/js/battle/runner.js` | `clear()` 保留未送达的 `b.result`（可重发） |
| `public/js/render/spine.js` | 转场按客户端 `SkeletonDataAsset` 的 **defaultMix + from→to pair**（clip 秒，2× 下真实时长减半）：197/221 干员默认 **0（硬切）**，24 个有官方淡入（0.1 / 0.2 / 0.333，见 `docs/research/15-spine-animation-ab.md`）；普攻 `Attack_Begin` 只在**首次攻击**播放（`_onlyPlayBeginAnimWhenFirstAttack`），之后直接循环；无 Begin 的模型也从 loop 预测抬手；移动/眩晕/技能结束/超过 1.6×间隔视为新交战；高攻速压缩下限对齐官方 0.1×；慢攻速按官方 `_maxAnimScale` 放慢上限（176 个干员，18 个 >1×；`spinePacing.js`）；官方 `_preDelay` 先等再压缩抬手（4 个普攻干员 + 技能自身的 `spineSkillPreDelays.js`，cap 75% 窗口，命中帧仍对齐）；`_timeMode=1/2` 的技能攻击按原速播（`spineSkillTimeModes.js`，当前 13 个均为 Begin/End，不影响现有攻击循环）；攻击起手/收尾按官方 `_animations` 映射（193 个干员，26 个有显式 begin/end；`spineRoleData.js`，修斯卡蒂/陈/左乐/临光2 等）；`_mixSettings` 补 10 个模型缺失的攻击/技能 begin/end（`spineTransitionRoles.js`）；官方 `_animations.speed` 逐 clip 倍速（`spineAnimationSpeeds.js`，4 个干员 6 个 clip；窗口按 duration/speed）；channeling 技能按原速播；`castStrike()` 攻击型技能 strike 槽位；眩晕中开启的持续技能 `skillBeginPending`；官方施法特效读取 `windSkip` / `windCastLeft`；模型转向 60 ms 缓动；`_sustainedSkill()` 语义标记（**原有守卫已按上游 v0.1.3 #23 撤除**，见 §15.2） |
| `public/js/render/units.js` | 无官方表的模型（2 个缺表干员、敌人、召唤物、本地模型、皮肤）保留原真实秒 fallback；`onCast` / `windUpCast` / `_turnCast` 与 `render/app/windup.js` 前瞻（`spineStrikeSlots.js` + `spineEnemySkills.js` 接 12 个敌方 prefab 的技能槽位，含杰斯顿、泥岩、昆图斯、「自在」等；`spineEnemySkillsAuto.js` 再从 `fx/index.json` 自动补 74 个敌人的 106 个技能槽（animKey 经官方 prefab 的 `_animations` 映射成 clip，16 个槽位用 prefab 的 begin/loop/end 覆盖）；`spineEnemyRoles.js` 覆盖囚犯两兄弟的整套灰色 *3 角色，`spineEnemyRoleFixes.js` 再按 prefab 的 `Move` 修 7 个模型（碎骨 `Move_02` 等）；`spineEnemyPacing.js` 给 19 个敌方普攻接 `_maxAnimScale=1.1`、喷气人/萨卡兹百夫长接 `_preDelay`，`spineEnemyAnimationSpeeds.js` 给 32 个敌方 clip 接 `_animations.speed`，技能槽带 `_timeMode`/`_preDelay`/`_waitForAttackEvent`/`loops`（held 三段槽 16 个 loop=1、loop-only 90 个 loop=0），大鲍勃 `Attack2`/假想敌：淤困 `Parasitic` 的普攻角色修正经 `PREFAB_SPINE_ROLES` + `refresh-attack-anim` 重建；`tools/assets/spine-enemy-tables.mjs` 生成并 `--check` 把关）；受击闪白保留；定身/2.5% 缩放/受击退让是**非官方表现增强**，默认关闭，`settings.spineImpactAccents` 可开 |
| `public/js/render/units.js` | 被裁剪单位仍衰减闪光/抖动/血条残影 |
| `public/js/render/board3d/scene.js` `materials.js` | PMREM render target 随场景销毁；`_fitShadow` 空包围盒兜底 |
| `public/js/render/textures.js` | 缓存命中必须是**存活**纹理（被 GC 销毁的会重建） |
| `public/js/ui/account.js` | **新增**：`AccountForm`/`AccountWho`/`AccountDialog`；`logoutAccount` 通知服务端解绑 |
| `public/js/ui/components.js` | `TextField` 支持 `type`；新增 `eye`/`eyeOff`，「眼睛」切换明文/密文 |
| `public/js/preload.js` | **新增**：启动预加载（`collectArtUrls` 分 scope / `preloadImages` 并发+取消）+ `BOOT_VIDEO` 启动视频配置（现为自托管 `/assets/loading/boot.mp4?v=2`）；0.2.x 时 `main.js` 在**进标题前**加载**全部美术图片**（scope `all` ≈1910 张 / 104 MB，必须全部加载完才进标题）；**0.4.0 起改为标题先渲染、背景预热**（`PRELOAD_DEADLINE_MS = 20 s` 到点即取消，其余按需加载；冷启动仍走 §14 的 `boot.claim` 闸门，缓存模式跳过闸门） |
| `public/index.html` `public/css/theme.css` | `#boot` 启动页新增**进度条 + 背景视频 + 音提示**（现为自托管 `public/assets/loading/boot.mp4`，可用 `BOOT_VIDEO` 切回 Bilibili iframe）；`.boot__sound` 提示点击开声 |
| `public/js/main.js` | **启动视频生命周期**：静音自动播 → 首次点击/按键 `unlock` 开声音；标题出现时 `stopBootVideo()` **暂停 + 清 `src` + `load()` + 移除**并摘掉手势监听。**否则**：被摘下的 `<video>` 仍占着解码器，且手势闭包把它一直留活，**启动后第一次点击会把它重新播起来（还开了声音）→ 后台持续解码 1080p → 卡顿、并盖住 BGM（"音乐老是没"）** |
| `public/js/main.js` | **启动预加载排队**（§14）：`boot.state` 接线 + `artLikelyCached`（缓存探测）+ `acquireBootSlot`（`boot.claim` 轮询等待）+ 下完 `boot.release`；返回访客跳过排队 |

### 样式 / 脚本 / 文档 / 测试
| 文件 | 改动 |
|---|---|
| `public/css/screens/title.css` `lobby.css` `room.css` | 登录块 / 野排按钮 / **野排状态面板 `.mm-panel`（均衡条动画 + 红描边退出）/ 三列模式卡 `.mode-cards`** / **在线徽标 + 在线浮层** / **大厅"贴合视口"**（难度卡滚动、两个按钮常驻）/ **`.create-vis` 可见性二选一** / **`.invite__vis` 公开徽标** |
| `public/css/components.css` | 密码眼睛按钮、账号表单、`me-chip__guest` |
| `server-start.cmd` | 启动时设 `SP_VERIFY=sample` |
| `.gitignore` | 忽略 `var/`（SQLite） |
| `docs/MATCHMAKING.md` `docs/DEV-GUIDE-ZH.md` | 本文 + 导航 |
| `test/server/auth.test.js` `test/server/matchmaker.test.js` `test/server/admin.test.js` `test/server/bootgate.test.js` | 新增测试（`bootgate.test.js`：闸门 slot/FIFO/回收） |

## 12. 服务器管理页 `/admin`（server/admin.js）

看**已注册账号**与**实时在线状态**的管理后台（对局 / 账号只读；通知、反馈状态、插件市场、来源配置是写操作）：

- **公开在线数据** `/online/api`（**免令牌**）：返回当前在线玩家（名字 / 是否登录 / 状态 / 房间 / **版本**）+ **公开同盟房间 `openRooms`**（`[{ code, difficulty, difficultyName, host, humans, full, freeSeats, version?, seats }]`，含**房主设为公开**、**手建 coop、未开局**的房间——大厅已满的也在内并标 `full:true`，**未满在前**、组内按人数降序、最多 12 条），**不含账号列表、IP、最后登录**；由大厅顶栏「在线 N」徽标的**游戏内浮层** `OnlineOverlay` 每 4s 拉取。**没有独立网页版**（数据来自 `server/admin.js` 的 `buildPublicSnapshot`）。`version` 只在非默认版本出现（客户端回落到 `act2autochess`）；`online[]` 的玩家在房间 / 对局中有座位时带 `version`，大厅 / 野排排队为 `null`。公开房间全屏、Hub 右侧小条、在线玩家弹窗都显示版本标签，在线搜索也匹配版本 id / 名称。
- **建房可见性（公开 / 不公开）**：大厅「创建同盟」按钮上方有 `公开 / 不公开` 二选一（`public/js/screens/lobby.js`，仅同盟模式显示，选择记忆在 `lobby.public`）；创建时作为 `room.create.public` 发送（`shared/protocol.js` 的**可选**布尔字段，**缺省＝公开**）。服务端存进 `room.public`（`server/lobby.js`：**单人房恒为 `false`**；野排房 `false`；`toState().public` 下发），房间屏「同盟密钥」框据此显示 **公开 / 仅密钥** 徽标（`public/js/screens/room.js`）。**只有 `public:true` 的手建同盟房才会进 `openRooms`。**
- **公开同盟（大厅「加入同盟」区）**：`public/js/screens/lobby.js` 的 `PublicAlliances` 同样 **4s 异步轮询** `/online/api`，把 `openRooms` 里**未满的最多 3 个**密钥显示为 `code-chip`（悬停看「难度 · 人数/4 · 房主」），**点一下即填入密钥并加入**（已满的 `full` 房跳过，不显示）；无公开房间时整行不渲染。
- **在线 / 离线判定**（`server/net.js presenceOnline`，`/admin`、`/online/api`、`/healthz` 与大厅徽标同源）：socket 连着即在线；**游客断线立即离线**；**登录用户断线后保留"在线"5 分钟**（`PRESENCE_GRACE_MS`，覆盖刷新 / 网络抖动）再离线。
- **管理页访问**：`http://<主机>:3000/admin?token=<令牌>`；令牌在 `var/admin-token.txt`（首次启动随机生成），启动日志会打印完整链接（`Admin: http://localhost:3000/admin?token=…`）。无 / 错令牌 → `403`。首次用 `?token=` 打开会下发一个 30 天的 HttpOnly cookie，之后裸链 `/admin` 也可访问。
- **数据接口**：`GET /admin/api/state?token=…` → `{ now, counts, queue, verify, rooms, accounts, online, origins, bugs, bugCounts, agents, agentStats, notices, plugins }`（页面每 2 秒自取一次；后几项是 AI 席位、插件与内容、界面、来源配置等视图加进来的）；`verify` 是 `SP_VERIFY` 抽检计数（复算 / 不一致 / 拒收 / 接管）。公开在线数据另见 `/online/api`。
- **状态判定**（`statusOf`，只读，不改任何对局逻辑）：

  | 状态 | 含义 | 判定 |
  |---|---|---|
  | 离线 | presence 不在线 | 游客：断线即离线；登录用户：断线超过 5 分钟（`PRESENCE_GRACE_MS`）后离线 |
  | 在线 | 已连接、空闲 | 有会话但不在房间 / 队列 / 对局 |
  | 组队中 | 在大厅房间里，未开始 | `roomCode` 指向未开局的房间 |
  | 野排排队 | 在野排池中等待 | `matchmaker.byKey` 命中 playerId |
  | 野排游玩 | 野排自动开局的对局中 | 房间 `inMatch` 且 `room.auto === true` |
  | 同盟游玩 | 手建同盟对局中 | 房间 `inMatch`、`mode === 'coop'`、非 auto |
  | 单人游玩 | 独立模拟对局中 | 房间 `inMatch` 且 `mode === 'solo'` |

- **界面**：**后台控制台**（2026-10-15 重构，见 §12.1）：左侧栏导航（hash 路由）+ 右侧主区，今天是 **11 个视图 + 2 个链接**：运营组「概览 / 房间 / AI 席位 / 账号 / 在线 / 通知 / 反馈 / 插件与内容 / 界面」，诊断组「文档链（链接）/ 沙盒（链接）/ 测速 / 来源配置」。三张表（注册账号：ID / 代号 / 身份 / 状态 / 房间 / playerId / 注册时间 / 最后登录；在线会话：名字 / 账号或「游客」/ 状态 / 房间 / 地址 / 最近活动；房间：房间码 / 模式 / 难度 / 状态 / 类型「野排/手建」/ 玩家 / AI）都支持**页面内搜索**与**点表头排序**；游客没有账号，只出现在「在线会话」。状态用带圆点的彩色徽标，计数卡按「玩家 / 对局」分组，另有账号状态分布条与运行状态表；侧栏底部有「实时」指示、刷新按钮与快捷键提示，每 2 秒自动刷新。
- **安全**：令牌鉴权；`server/admin.js` 只读取 `registry` / `lobby` / `matchmaker` / `auth`，不暴露密码哈希。若不想让局域网访问，靠防火墙 / 反代限制 `/admin`。

### 12.1 界面重构：长滚动页 → 后台控制台（2026-10-15）

- **动因**：owner「管理员后台界面进行大优化，让其更像真正的后台」。原页面是**一条长滚动**：9 张计数卡平铺在最前，通知 / 玩家反馈 / 账号 / 在线 / 房间依次直排；表格没有搜索与排序，页内没有导航，信息靠滚动定位。
- **布局**：左侧**侧栏**（品牌 + 分组导航「总览 / 运营」+ 底部实时指示、`校验 …`、刷新时间、立即刷新按钮、快捷键提示）+ 右侧主区（吸顶标题栏：视图标题 / 副标题 + 服务器时间）。窄屏（≤900px）侧栏折叠为顶部导航行，双栏区改单栏。
- **视图与路由**：`概览 / 房间 / AI 席位 / 账号 / 在线 / 通知 / 反馈 / 插件与内容 / 界面 / 测速 / 来源配置` 等视图一次只显示一个，用 **hash 路由**（`#rooms`、`#bugs` …）切换 —— 刷新、书签、浏览器后退都回到同一个视图；侧栏各项带实时计数（房间 / 账号 / 在线 / 通知条数），**反馈**显示的是**待处理**条数。2026-10-15 重构时是六个视图（概览 / 房间 / 账号 / 在线 / 通知 / 反馈）；其后 AI 席位（§17.3 / `docs/AGENT-SEATS.md`）、插件与内容、界面、文档链、沙盒、测速（§12.2）、来源配置（§12.3）陆续加入，下面的「第 N 个视图」只是当时的编号，现以侧栏为准。
- **概览（仪表盘）**：计数卡按「玩家 / 对局」两组呈现（新增「组队中」一格）；**账号状态分布**堆叠条 + 图例（账号口径，各状态之和 = 注册账号数，游客属会话数故单独标注）；**运行状态**表（在线会话 / 野排队列 / 战斗校验 / 待处理反馈 / 自动刷新）；**最近通知** 3 条。
- **表格**：三张表加入**客户端搜索**（在已取回的这一页内过滤；`/` 聚焦当前视图的搜索框、`Esc` 清空）与**点表头排序**（同列再点反向，标题带 ↑/↓）。搜索词与排序是脚本状态，**每 2 秒轮询后保留**；计数标签在有筛选时变成「显示 X / 共 Y 个」。
- **轮询**：仍是 2 秒一次；**页面隐藏时暂停**、切回时立刻补一次；**首帧无论可见与否都渲染一次**（否则在后台标签页首次打开会一直是空白 —— 自查时踩到）。
- **键盘**：`1`–`9` 切换视图（`VIEW_ORDER` 现 11 个）（焦点在输入框 / 文本域 / 下拉里时不生效），`/` 聚焦当前视图的搜索框，图片预览里 `Esc` 关闭、`←` `→` 翻页（原行为不变）。
- **不变（重要）**：接口与行为原样 —— `/admin/api/state` 的 2 秒轮询与参数（`bugStatus` / `bugSort` 仍走服务端过滤）、`/admin/api/notify` 推送与「更新日志」记账、反馈的状态按钮 / 筛选 / 排序 / 导出 / 图片放大、令牌鉴权与 30 天 cookie、**只读**定位（不改对局 / 账号，如踢人 / 关房 / 改身份；通知、反馈状态、插件市场、来源配置是明确例外）。页面仍是**自包含单文件**（`server/admin.js` 的 `ADMIN_HTML`，零外链资源），沿用原有元素 id。
- **测试**：`test/server/admin.test.js` 新增结构断言（侧栏六个导航项与对应视图、hash 路由与快捷键接线、三张表的搜索 / 排序元素、仍是自包含页面且保留 `服务器管理` 与 `/admin/api/bug/image/`）；`test/server/community.test.js` 原有的页面断言不变。

### 12.2 测速：中继与 GitHub 镜像的实测速率（2026-10-15）

- **动因**：owner「加上中继加载服务器和github镜像的测速，方便发现限速问题」——中继上行被限速时，客户端会按**实测速率**静默切到 GitHub 镜像（`public/js/assetMirror.js`），只看游戏内表现很难判断慢在哪一环。
- **两个视角、一套取样**：侧栏「诊断 → 测速」。**服务器**列 = 本机服务端到各来源；**本机浏览器**列 = 你当前浏览器到各来源（**玩家看到的就是这一列**）。两列用**同一批 URL**：`public/asset-mirrors.json` 的每个来源 + 客户端自己的六个立绘样本（并行拉、单文件 400 KB 上限、2.5 秒预算）——与客户端完全一致。
- **判定按玩家视角**：判定与「现在会加载哪个源」取自**浏览器列**（没有浏览器数据时退回服务器列），规则照抄客户端 `pickMirror`：按配置顺序，来源要跑过**自己的**阈值才被装上 —— 中继（full 来源）**0.4 MB/s**、普通镜像 **0.8 MB/s**，都不行则回落到本服务器。页面直接写出结论（例：「按本机浏览器实测（玩家视角），现在会加载：中继（GitHub 镜像 · jsDelivr 未过阈值被跳过）」）。`test/client/speed.test.js` 会**重读 `public/js/assetMirror.js` 并比对样本路径、两个阈值与预算**，口径漂移即测试失败。
- **接口**：`GET /admin/api/speed?token=…`（令牌门禁；`&force=1` 跳过冷却）。服务端探测在 `server/speed.js`（`readOrigins` / `measureOrigin` / `probeOrigins`），**只 GET 第三方 URL**，不碰大厅 / 注册表 / 数据库；来源清单只来自 `public/asset-mirrors.json`，调用方无法指定目标。
- **成本与节制**：每次约 650 KB/来源；服务端探针有 **10 秒冷却**（冷却内沿用上次结果并标注「冷却中」），按钮可强制重测；切到「测速」视图自动测一次，页面隐藏时暂停（见 §12.1）。
- **测试**：`test/client/speed.test.js`（速率换算、来源清单与 full 标记、带上限/预算的读取与永不抛错、逐源判定与回落、冷却与强制重测、**与客户端常量一致**）；`test/server/admin.test.js`（结构断言含测速视图；`/admin/api/speed` 需令牌）。

### 12.3 来源配置：在后台直接改中继 / 镜像地址（2026-10-15）

- **动因**：owner「地址类的东西最好是放配置文件里，后面换服务器方便修改；服务器管理里最好也能直接换配置，对管理友好」。此前只能看，改地址要动代码或手改文件再重启。
- **一处真相**：`public/asset-mirrors.json` 是**唯一**写下来源的地方（读写都在 `server/mirrors.js`）。`server/assetindex.js` 里原来写死的**仓库名 `ASSET_REPO`、中继兜底常量 `RELAY_FALLBACK`、两条 CDN 模板 `mirrorSources`** 全部删除 —— 客户端（`js/assetMirror.js`）、Service Worker 的 miss 链（`/asset-index.json` 的 `sources`）、`relaySource`、以及测速（`server/speed.js`）现在都只读这一份。`SP_ASSET_RELAY` 覆盖全路由来源；`SP_ASSET_REF=''` 关闭来源层（**不再用来钉 git ref** —— ref 就在 URL 里）。
- **界面**：侧栏「诊断 → 来源配置」。每行一个来源：地址可编辑、可勾「全路由」（= 也能提供 /media · /scene · /clip）、可上移 / 下移 / 删除；另有「+ 添加来源」「保存」「还原上一版」。**顺序即链路顺序**，页面脚注写明这条规则与两个阈值。
- **校验与可逆**：`GET/POST /admin/api/origins`（令牌门禁）。保存前逐项校验（必须 http(s)、不得重复、全路由必须也在来源列表里；留空的行忽略），并把**上一版**留成 `var/asset-mirrors.backup.json`，一键还原。写入走「临时文件 + rename」，客户端不会读到写了一半的配置。
- **立即生效、无需重启**：`/asset-index.json` 的缓存键已包含这个配置文件的 mtime（`server/assetindex.js createAssetIndex`），保存后**下一次请求**即是新配置，客户端下次加载可见。2026-10-15 实测：改 `sources` → `curl /asset-index.json` 立刻反映；点「还原」后文件 md5 与 git 完全一致。
- **测试**：`test/tools/mirrors.test.js`（读取永不抛错、校验规则、原子写入与备份、还原、随仓库发布的那份配置合法且中继仍排第一）、`test/tools/asset-index.test.js`（改为断言「配置即列表、无硬编码、`SP_ASSET_REF=''` 关闭」）、`test/server/admin.test.js`（来源配置视图 + `/admin/api/origins` 需令牌）。
