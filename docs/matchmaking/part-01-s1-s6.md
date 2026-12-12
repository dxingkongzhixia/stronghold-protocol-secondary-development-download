# MATCHMAKING §1–§6 — 架构总览

Part of [MATCHMAKING.md](../MATCHMAKING.md)

## 1. 架构总览

```
客户端 ── hello{name, token, accountToken} ──▶ net.js 鉴权：accountToken → 账号
  auth.register / auth.login ─▶ lobby.register/login ─▶ AuthService(server/auth.js) ─▶ SQLite(server/db.mjs)
  mm.join{difficulty} / mm.cancel ─▶ lobby.mmJoin ─▶ Matchmaker(server/matchmaker.js)
                                                    │  桶: (难度) → 队列
                                                    │  ≥4 立即成组；最早者等待满 5min → 补 AI 成组
                                                    ▼
                                        lobby.createMatchedRoom(sessions)
                                                    ▼
                                     Room(coop, 已就绪) → startMatch()（直接开局）
```

- **账号**：`AuthService` 负责注册 / 登录 / 会话；密码 scrypt 加盐哈希；会话 token 存 SQLite，`hello.accountToken` 恢复登录。
- **匹配池**：`Matchmaker` 单线程事件循环 + 一个 `setInterval(250ms)`；`join` 后立即尝试成组（第 4 人瞬间开局），窗口到期 `tick` 里补 AI 成组。
- **组队→对局**：`Lobby.createMatchedRoom` 建一个 `coop` 房间、人类按排队顺序落座并**自动准备**、其余座位补 AI，随后 `startMatch()`（复用现有开局逻辑与 Match 引擎）。

## 2. 账号系统

- **注册** `auth.register { name, password }`
  - 名字：经 `server/auth.js cleanName` 清洗（NFC、剥离控制/零宽/双向/孤立代理字符、折叠空白），长度 **2–12**（= `NAME_MAX_LEN`，与 `hello.name` 同上限，避免截断；按未截断长度校验）；**唯一性不区分大小写**（存 `name_lower`）。
  - 密码：长度 **6–128**；`scrypt(N=16384, r=8, p=1, keylen=64)` 加盐哈希，存储格式 `scrypt$N$r$p$salt$hash`（成本随哈希保存，日后可升级参数）。
- **登录** `auth.login { name, password }` → 校验（常量时间比较）→ **作废该账号的旧 token**（`DELETE FROM sessions WHERE account_id=?`）→ 新建会话 token。
- **单点登录**：一个账号同时**只有一个有效会话**。在别处登录 → 旧 token 立即失效，且**踢掉**其他设备上已绑定的在线会话（`Lobby.kickOtherSessions` 关闭其 socket，码 **4001 REPLACED**；对方界面提示「该身份已在其他页面登录」并清掉登录角标，重连时 `SESSION_EXPIRED` → 回退游客）。
- **会话**：`sessions(token PK, account_id, created_at, expires_at)`，TTL **30 天**。客户端把 token 存 localStorage，`hello` 时作为 `accountToken` 发送；服务端在 `Lobby.onHello` 里 `auth.resolve(accountToken)` 绑定账号并回 `auth.ok`。
- **登出 / 过期**：`auth.error { code: SESSION_EXPIRED }` → 客户端清 token 并回退游客。
- **游客**：不登录仍可独立模拟 / 私房；**野排（`mm.join`）要求已绑定账号**（否则 `AUTH_REQUIRED`）。
- **个人资料（schema v6，2026-10-24）**：
  - `accounts.art` 是这个账号的**默认立绘**：一个干员 `charId`（默认全身立绘）或核心皮肤键 `charId@skinKey`（该皮肤的 `illust`，docs/SKINS.md），NULL = 座位卡默认外观。新座位创建 / 账号绑定时由 `Lobby.humanSeat` 带进 `seats[].art`，所以同盟里的其他博士都能看到。
  - `accounts.avatar` 是**头像**：上传图片时是 `var/avatars/<sha256 前 32 位>.<png|jpg|webp>`（内容寻址，`GET /avatar/<file>` 取图），或一个干员 `charId`（用该干员的官方头像，客户端从 `data/assets.json` 解析；`account.setAvatar { art: charId | null }` 设置/清除，`null` 回到首字母）。`seats[].avatar` / `spectators[].avatar` 带同一个值；**公开房间目录**（`/online/api` 的 `seats[].avatar`，`screens/rooms.js`）也显示这个头像（上传图与干员头像都显示，加载失败/未设置回退首字母或 AI 图标）。
  - `room.setArt { art, save? }`：改当前座位的立绘（座位 / 观战席都行，服务端按 `data/assets.json` 的 `chars` 校验）；`save: true` 且已登录时同时写入账号默认值。游客可以换，但只影响本会话。
  - `account.setArt { art }`：只改账号默认立绘（需要登录），同时应用到当前座位。
  - `POST /api/account/avatar`（头 `x-account-token`，**≤2 MiB**，PNG / JPEG / WebP 由**字节**嗅探，SVG/HTML 拒绝；每账号 10 次 / 10 分钟）→ `{ avatar, url, account }`；`DELETE` 恢复默认头像；`GET /avatar/<file>` 公开、`immutable` 缓存。成功后 `Lobby.applyProfile` 更新该账号的在线会话与座位并广播 `room.state`，同时推 `auth.profile { account }`。**头像也可以直接用干员头像**（`account.setAvatar { art: charId | null }`，同一列存 charId，客户端按 `data/assets.json` 取图）；上传图片与选择干员头像互相覆盖，`DELETE` / `null` 清除。
  - 头像文件不随账号删除清理（内容寻址，可能被其他账号复用）；`var/avatars/` 与 `var/` 一样不入库。


## 3. 存储（SQLite）

- **驱动**：Node 内置 **`node:sqlite`（`DatabaseSync`）**，零依赖；导入时抑制其 Experimental 警告。
- **位置**：默认 `var/accounts.db`（`SP_DB` 覆盖），**不在被公开静态服务的 `data/` 目录**；`var/` 已加入 `.gitignore`。
- **表**：`accounts`、`sessions`（见 §2），索引 `idx_sessions_account` / `idx_sessions_expires`；`PRAGMA user_version` 做迁移（当前 **v6**：v2 角色、v3 社区、v4 变更日志、v5 对局统计、v6 个人资料 `art` / `avatar`）。
- **测试**：`openMemoryDb()` 提供内存库。

## 4. 匹配池

- **分桶**：`难度`（FUNNY/NORMAL/HARD/ABYSS）。同难度才可能同队（协议/内容版本由部署保证一致）。
- **入池** `mm.join { difficulty }`：每个会话（playerId）最多一条；已在池 → `IN_QUEUE`；在跑对局 → `ROOM_STARTED`；在未开始的大厅房间 → 先退出该房间。
- **成组规则**：
  - 桶内 **≥4** → 立即取最早进入的 4 人成组（多余者继续等待下一个 4 人）；
  - 桶内最早者等待满 **5 分钟**（`MM_WINDOW_MS = 300_000`）→ 取**当前所有人（1–3）** + AI 补足到 4 成组。
- **退出池**（任何"不再排队"的路径都会移出，**不会留幽灵**）：
  - 点右下角面板的 **「✕ 退出匹配」** → `mm.cancel`，回 `mm.state { queued:false }`（客户端同时乐观清空本地 `mm.queued`）；
  - **离开大厅（点「返回」回标题）** → 客户端自动补发 `mm.cancel`（socket 仍连着，不加这步服务器会把这个人一直留在池里、甚至匹配进他看不到的房间）；
  - **建房 / 加入房间**（`room.create` / `room.join`）→ 服务端自动移出（一人不能同时在池里又在房里）；
  - 断线 / 会话过期 → `Lobby.onDisconnect` / `onExpire` 自动移出；`room.leave` 也会兜底清一次。
- **进度推送**：`mm.state { queued, difficulty, waiting, need, elapsedMs, deadlineMs }`，约 **1 Hz**。
- **并发/重入**：Node 单线程，无需锁；成组时**先从桶里移除**再调用 `onMatch`，不会重复分配；`join` 后立即 `_tryMatch`（第 4 人即时开局），窗口到期在 `tick` 里 `flush`。

## 5. 组队 → 对局

`Lobby.createMatchedRoom(sessions, { difficulty, ai })`：
1. 生成房间码，建 `Room('coop', difficulty)`；
2. 人类按排队顺序落座、`ready = true`、写 `session.roomCode`；
3. **所有空座位补 AI**（含排队期间掉线的会话）；
4. 首位人类为房主；广播 `room.state`；`startMatch()` **直接开局**。

客户端收到 `room.state` 即由路由切到房间 / 对局界面；`main.js` 同时清空排队 UI 状态。

**对局结束即解散**：野排房是临时的（`room.auto === true`），对局结束走 `onMatchEnd` → `disposeRoom(room, 'matched-end')`，玩家收到 `room.closed{reason:'matched-end'}` 回到大厅（客户端只清房间、**保留结算界面**，结算按钮显示「返回大厅」），想再玩需**重新排队**——不会和同一批陌生人被一直绑在一队。手建同盟房则保留，可继续再来一局。

## 6. 协议（`shared/protocol.js`）

| 方向 | 消息 | 说明 |
|---|---|---|
| C2S | `hello { name, token?, version?, accountToken? }` | `accountToken` = 账号会话，用于恢复登录 |
| C2S | `auth.register { name, password }` / `auth.login { name, password }` | 注册 / 登录（都回 `ok`，并推 `auth.ok`） |
| C2S | `auth.logout {}` | 退出登录：服务端解绑会话并作废 token |
| C2S | `mm.join { difficulty }` / `mm.cancel {}` | 进入 / 退出野排池 |
| S2C | `auth.ok { account:{id,name}, token }` | 绑定成功（推送或回包） |
| S2C | `auth.error { code }` | `SESSION_EXPIRED` 等 |
| S2C | `mm.state { queued, difficulty, waiting, need, elapsedMs, deadlineMs }` | 排队进度 |

错误码（`shared/constants.js ERR`）：`AUTH_REQUIRED`、`BAD_NAME`、`BAD_PASSWORD`、`NAME_TAKEN`、`BAD_CREDENTIALS`、`SESSION_EXPIRED`、`IN_QUEUE`、`NOT_QUEUED`，中文本在 `ERR_TEXT`。
常量：`AUTH_NAME_MIN/MAX`、`AUTH_PASS_MIN/MAX`、`MM_WINDOW_MS=300000`、`MM_SEATS=4`。
