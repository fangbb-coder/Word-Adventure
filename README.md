# 小狐狸背单词 · Fox Words

小学生英语单词拼写冒险游戏。默认词库为人教版四年级上册 Unit 1–6 的 110 个词条（含短语），另接入「小学英语单词素材包」与「人教新起点」一、二年级单词表的 **184 本教材 / 23,087 条词条 / 4,441 个词头**，家长可在家长中心按年级 → 上下册 → 教材逐级挑选并指定起始单元。通过看图拼写、听音拼写、字母拼图三种玩法练习拼写，配合错词本、间隔复习、金币与宠物养成。

多账号体系：每个学习账号有独立的账号、独立的本地缓存与独立的学习数据；超级管理员可在后台创建、重置口令或删除账号。

## 快速开始

```bash
npm install
npm run dev
```

生产构建与预览：

```bash
npm run build
npm run preview
```

运行单元测试（219 项 / 25 个测试文件，含服务端集成测试）：

```bash
npm test
```

校验教材构建产物（索引、词表、关卡、发音文件、插画文件必须自洽，任一不符即以非 0 退出码结束）：

```bash
npm run verify:textbooks
```

本地联调（静态站点 + 后端 API 跑在同一端口，便于验证完整闭环）：

```bash
# 终端 A：后端服务（首次启动自动创建 admin / lebao 两个账号）
ADMIN_PASSWORD=your-admin-password CHILD_PASSWORD=your-child-password node server/server.mjs

# 终端 B：构建后启动本地联调服务
npm run build
node scripts/serve-local.mjs        # http://127.0.0.1:5173
```

后端默认监听 `127.0.0.1:3001`，数据目录由环境变量 `DATA_DIR` 指定（默认 `/var/lib/word-adventure`）。

## 功能

- **14 个关卡**：按教材单元划分，共 110 词；通关解锁下一关
- **每次 8 个单词**：到期复习词最多 4 个并排在最前面（到期早、错得多的优先），其余名额给本关新词；新词不够时用学过但没到期的词补足（巩固词，不计入复习数）。复习词只取「按记忆曲线到期且答错过」的词，详见「学习口径」
- **先学后测再拼**：进入关卡先逐个认读 8 个单词（完整拼写 + 音节彩色 + 发音），接着做汉语意思选择题，最后开始拼写
- **汉语意思选择题**：显示英文单词与发音，把正确的汉语意思拖进答题框；干扰项自动从同类别、同单元的单词中生成，选项按释义去重；答错会计入本轮成绩与错词本，并高亮正确答案
- **音节彩色**：单词按音节拆分成不同颜色（如 bas·ket·ball），帮助建立音节意识；短语按单词分组。**覆盖全部 184 本教材的 2,796 个词头**，切到任何教材都有分色
- **错词回炉**：意思选错或拼错的词全部记入错题本；本轮结束后再学一遍、再选一次意思、再重拼一次（最多两轮）
- **键盘拼写**：PC 直接敲击键盘输入，手机 / 平板 / 微信唤起系统键盘；横屏时改用页面内自绘键盘（伪横屏下系统输入法不跟随旋转）；保留原槽位输入框，输入完整后自动判定，无需点选字母卡
- **三种题型**：看图拼写（只给图片）、听音拼写（只给发音）、快速拼写（只给中文意思），题型轮换出现，每种题型只给该题型该有的线索
- **小写字母**：输入与展示统一小写；专有名词保留原大小写（如 PE、Chinese、Ms、Sydney、T-shirt）
- **起始单元**：家长可选择从 Unit 1–6 任一开始，学完 Unit 6 后自动轮回到 Unit 1
- **184 本教材**：家长中心按「年级 → 上下册 → 教材」三级选择（含人教新起点一、二年级），选定后展示教材封面与版本 / 出版社 / 编辑主编 / 教材年度 / 年级册次 / 词数单元数，再选起始单元（U1…Un），确定后弹窗二次确认
- **新账号引导**：刚创建、还没有任何学习数据的账号登录后直接进入家长中心选教材；已有学习数据的老账号不受影响
- **教材切换清进度**：同一词头在不同教材里释义可能不同（例如 one = 一 / 1 /（用于代替…）），切换教材会重置学习进度，避免旧进度张冠李戴
- **lebao 教材固定**：该账号的教材固定为「人教版（主编：吴欣）四年级上册」，界面锁定、服务端二次强制，学习数据一个字节都不动
- **账号体系**：登录后才能学习，每个账号的数据彼此隔离；超级管理员后台可创建账号、重置口令、删除账号（删除会一并清除该账号的学习数据）
- **多设备同步**：进度自动保存到服务器，换手机或平板登录同一账号即可继续
- **横竖屏适配**：竖屏 / 横屏 / 伪横屏（整页旋转）三态手动切换；横屏下学习、拼写、选意思、登录各页均做一屏适配
- **响应式布局**：手机单列、平板两列；拼写槽位按屏宽自适应缩放，长单词也不会超出屏幕；移动端输入框统一 16px 字号，避免 iOS 聚焦自动放大；适配刘海屏安全区
- **判定规则**：忽略大小写与首尾空格，字母顺序严格；短语可连续输入，空格自动对齐；输入时自动过滤非字母字符；连字符等固定字符预填
- **三次提示策略**：第一次鼓励重试；第二次提示字母数量与首字母；第三次展示正确拼写，3 秒后自动进入下一个单词
- **通关条件**：本关所有单词都学习过（拼过或答过）才算通关；没学完则继续本关再练一组
- **复习算法**：连续答对 1/2/3/4/5 次后分别间隔 1/3/7/14/30 天复习；答错进入错词本，10 分钟后可再次复习；**待复习队列只包含答错过且已到期的词**
- **奖励**：答对得金币与经验；按正确率评星（≥90% 三星、≥70% 两星）；当日首次通关额外金币；结算按 sessionId 幂等，同一场练习不会重复发奖。**意思题与拼写题都算，但一个词只算一次**，错误重试与错词回炉不重复计
- **宠物**：喂食消耗金币，提升饱食度与宠物经验；喂食有小狐狸台词（如「谢谢你的食物，真好吃呀！」「Yummy！」）、中文语音朗读、蹦跳摇摆摇头等可爱动作、爱心星光粒子上浮与上扬音效；吃饱或金币不够时各有不同反馈
- **单词图鉴**：按全部/待复习/错词本/已掌握与单元筛选，支持发音（「待复习」与首页同一口径：到期且答错过）
- **家长中心**：4 位数字密码保护（新账号首次登录直接进家长中心设密码，1234 也可用）、学习统计、高频错词、近 7 天学习曲线、自定义词表、CSV 导入、起始单元、发音自动播报开关、数据备份导出与导入、一键清零恢复初始状态。**导出的备份不含家长密码，导入后强制重置并重新上锁**
- **本地持久化**：全部进度同时写入 localStorage（key `word-adventure:data:<用户名>`，按账号隔离），带 `schemaVersion` 与缺字段兼容迁移；联网时增量同步到服务器

## 技术栈

- React 19 + TypeScript + Vite（9 个页面全部 React.lazy 路由级懒加载）
- Tailwind CSS 4
- Zustand
- Vitest（219 项 / 25 个测试文件：`src/**` 单测 + `server/__tests__` 起真实服务子进程的集成测试）
- 后端：零依赖 Node HTTP 服务，scrypt 口令哈希 + HttpOnly 会话 Cookie
- 发音：预生成 mp3（`public/assets/audio`）优先，Web Speech API 兜底
- 音效：Web Audio 合成，无外部音频文件

## 目录

```
public/assets/words/        57 张具象词插画（512px WebP）
public/assets/words-gen/    批量生成的插画（512px WebP，按规范化词头键命名）
public/assets/audio/        4,440 个发音（en-GB mp3，按词头 slug 命名）
public/assets/textbooks/    184 张教材封面（480px JPEG）
public/data/textbooks/      教材索引 index.json + 184 册词表（<id>.json）
public/data/syllables.json  音节总表（2,796 个词头，按需加载）
scripts/build-textbooks.mjs  从素材包生成教材索引 / 词表 / 封面
scripts/verify-textbooks.mjs 校验教材构建产物自洽（可当回归门禁）
scripts/generate-word-audio.mjs  批量生成全部词头发音（edge-tts）
scripts/generate-word-images.mjs 批量生成全部词头插画（连接器生图）
scripts/generate-audio.mjs  批量生成发音音频（edge-tts）
scripts/build-syllables.mjs  下载 cmudict → 全教材词头音节拆分 → 写 public/data/syllables.json
scripts/validate-syllables-wolfram.mjs  用 Wolfram 音节数据交叉校验（只作疑点扫描器）
scripts/serve-local.mjs      本地联调：静态托管 dist/ + /api 反向代理
src/data/words.ts           默认册 110 个词条与 14 个关卡定义
src/data/textbooks.ts       默认教材 id 与年级 / 册次常量
src/data/syllables.ts       默认册 110 条人工校对音节（金标准，build-syllables.mjs 的输入）
src/data/syllableOverrides.ts 单词级人工校验覆盖（交叉校验后确认的修正）
src/data/syllabify.ts      音节引擎：字母↔音素对齐 + 音节边界规则（仅构建期使用）
src/data/syllableText.ts    音节小工具：大小写还原、干净词段判定、元音组兜底
src/services/syllables.ts   音节表运行时加载（按需 fetch + 缓存）与短语分组
src/services/textbook.ts    教材加载与过滤（默认册走静态词库，其余按需 fetch）
src/store/textbookStore.ts  当前教材状态（zustand）
src/components/TextbookPicker.tsx  家长中心三级选择面板
src/components/             学习页（StudyRound）与拼写页（SpellRound）组件、内置键盘、账号条
src/services/               登录会话、存储、复习算法、奖励、发音、音效、服务器同步、8 词计划
src/store/gameStore.ts      全局游戏状态与持久化
src/utils/                  拼写判定、字母池、关卡轮换、CSV 解析、横竖屏
src/pages/                  登录、首页、地图、关卡流程、结算、宠物、图鉴、家长中心、账号管理
server/server.mjs           零依赖 Node 后端（账号、会话、学习数据、账号管理）
server/validate.mjs         写入数据的结构校验（服务端与前端测试共用）
server/__tests__/           服务端集成测试（起真实 server 子进程跑 HTTP）
```

## 发音

微信内置浏览器与部分 Android WebView 没有可用的英语语音（`speechSynthesis.getVoices()` 为空），因此内置词条统一预生成 mp3：

- 播放顺序：`/assets/audio/{词条id}.mp3` → 失败时回退 Web Speech API
- 默认音色 `en-GB-SoniaNeural`（英式），语速 `-15%`；`their` 单独用 `en-GB-LibbyNeural`，`pe` 读作 “P E”
- 进入关卡自动预热本组 8 个单词的音频，播放时不再等待网络
- 首次点击页面时解锁音频播放，学习页首个单词也能自动播报
- 自动播放被系统拦截时静默降级，不提示错误，等孩子点击「🔊 听发音」
- 自定义词表（id 以 `cw-` 开头）没有音频，直接使用 Web Speech

重新生成（需要 Python 3 与 `pip install edge-tts`）：

```bash
node scripts/generate-audio.mjs          # 增量生成，已存在则跳过
node scripts/generate-audio.mjs --force  # 全部重新生成
```

> 换音色后必须同时改 `src/services/speech.ts` 的 `AUDIO_VERSION`（或音频文件名）：`/assets/*` 是 immutable 长缓存，同名替换文件客户端不会重新下载，否则改了也不会生效。

## 音节

学习页按音节给单词分色，例如 `basketball → bas·ket·ball`、`office worker → of·fice work·er`。

音节表**覆盖全部 184 本教材的 2,796 个词头**（`public/data/syllables.json`，60 KB），按需 fetch 后缓存、不进主包；表未就绪时先回退到内置的 110 条人工校对。

### 数据来源

| 环节 | 来源 | 说明 |
| --- | --- | --- |
| 发音与音节数 | [CMU Pronouncing Dictionary](https://github.com/cmusphinx/cmudict) | 音素序列，唯一权威来源；许可允许再分发 |
| 音节边界 | 本项目自研规则 | 最大合法音节首辅音丛、闭音节判定、不发音字母归属、卷舌元音合并 |
| 人工校验 | `src/data/syllables.ts` + `src/data/syllableOverrides.ts` | 默认册 110 条人工金标准（最高优先）+ 单词级修正覆盖 |
| 抽查 | Cambridge Dictionary | 只作人工核对参考，不抓取 |

```bash
node scripts/build-syllables.mjs   # 下载 cmudict → 全教材词头拆分 → 写 public/data/syllables.json
```

- 首次运行自动把 cmudict 下载到 `scripts/.cache/`（不入库）；需要代理时设置 `HTTPS_PROXY`
- 引擎把字母逐一对齐到音素再切音节，**音节拼回去必须等于原词**（测试断言）
- 表按**单词**建，短语在运行时按空格分组；含注释或整句的词条（如 `maths (=mathematics, math)`）不拆分、整体作一组，保证显示文字不丢
- 专有名词按原文恢复大小写（`Chinese → Chi·nese`、`PE → P·E`）
- 实测覆盖：2,796 个词头里 **2,678 个（96%）** 由 cmudict 对齐得出；词表里没有的 77 个词与对齐失败的 41 个词走元音组兜底

### 交叉校验

```bash
node scripts/validate-syllables-wolfram.mjs   # 下载 Wolfram 音节数据 → 逐词比对 → 差异清单
```

对照源是 Wolfram Data Repository 的《Syllabified English Words》（Mark Greenberg，2026-02-25），**只作疑点扫描器，不作权威基准**：

- 该资源页面**没有 License Information 字段**，notebook 内也没有许可声明，发布者是个人、Wolfram 只是托管方；Wolfram 自己的 Submission Agreement 写明「任何许可限制会在 License Information 字段里展示」——字段为空即没有再分发授权。所以脚本只在本地比对，**其数据不进入本项目任何产物，也不再分发**（缓存放在 gitignore 的 `scripts/.cache/`）
- 实测：我们的 2,772 个词里 2,545 个（92%）能在它表里找到；其中 625 条边界差异**几乎全是系统性惯例差**（它用严格最大起始原则 a·pple / ba·sket，主流教学词典与本项目金标准把一个辅音留在前一音节 ap·ple / bas·ket），不是错误
- 它的音节数在 15 条上与本项目不同，逐条判读后**多数是它自己切错**（把 fire/hour/iron/tired 拆成两音节、chameleon 少一个音节、cycling 多一个音节），只有 6 条确属本项目偏差，已修进 `src/data/syllableOverrides.ts`

## 第三方数据与许可

| 来源 | 用途 | 许可 |
| --- | --- | --- |
| [CMU Pronouncing Dictionary](https://github.com/cmusphinx/cmudict) | 单词发音音素（音节拆分依据） | BSD 三条款式，允许再分发 |
| 国家中小学智慧教育平台公开教学资料 | 教材词表 | 教学用途 |

cmudict 的许可要求再分发时保留版权声明、条款与免责声明，因此其 LICENSE 原文随仓库保留在 `third-party/cmudict.LICENSE.txt`。

## 账号体系与数据同步

### 账号

- 首次启动（`users.json` 不存在）自动创建两个账号：超级管理员 `admin`（口令取 `ADMIN_PASSWORD`，未设置则随机生成并打印在日志里）与学习账号 `lebao`（口令取 `CHILD_PASSWORD`，未设置时退回 `1234lebao`，但服务启动会打印告警，生产环境请显式设置）
- 口令用 **scrypt + 16 字节随机盐**哈希后落盘，比对用 `timingSafeEqual`；`users.json` 里没有明文口令
- 登录成功下发会话 Cookie `wa_session`：`HttpOnly; SameSite=Strict; Path=/api; Max-Age=180 天`——网页脚本读不到，之后请求自动携带
- 超级管理员不参与学习，登录后直达 `#/admin`；普通用户即使手动输入 `#/admin` 也只会看到「无权访问」，服务端同样返回 403
- 重置口令会**吊销该账号的全部旧会话**（凭据轮换必须止血）；删除账号会一并删除其学习数据文件并作废其会话
- 每个账号的学习数据存在独立文件 `data/<userId>.json`，账号之间互不可见

### 接口一览

| 方法 | 路径 | 说明 | 鉴权 |
| --- | --- | --- | --- |
| GET | `/api/health` | 存活检查 | 无 |
| POST | `/api/login` | 用户名 + 口令登录，下发会话 Cookie | 无 |
| GET | `/api/session` | 查询当前会话与身份（未登录返回 `{ authorized: false }`） | 无 |
| DELETE | `/api/session` | 退出登录，作废当前会话 | 无 |
| GET | `/api/users` | 账号列表 | 超管 |
| POST | `/api/users` | 创建普通账号 | 超管 |
| POST | `/api/users/:username/password` | 重置指定账号口令（同时吊销其旧会话） | 超管 |
| DELETE | `/api/users/:username` | 删除账号及其学习数据（不能删自己 / 最后一个超管） | 超管 |
| GET | `/api/data` | 读取当前账号的学习数据（无数据返回 204） | 登录用户 |
| PUT | `/api/data` | 全量保存当前账号的学习数据（支持 `baseRevision` 乐观锁，冲突 409） | 登录用户 |
| POST | `/api/data/import` | 用备份覆盖当前账号的数据 | 登录用户 |

### 同步与冲突合并

- 前端启动、回到前台时调用 `GET /api/data`，与本地 `updatedAt` 比较：服务器较新则覆盖本地，本地较新则上传；修改做 700ms 防抖后 `PUT /api/data` 全量写入
- 拉取结果分五种：**拿到数据 / 服务器没有数据 / 登录失效 / 离线 / 服务端异常**。只有「服务器确实没有这个账号的数据」才允许首次上传；离线、登录失效、服务端异常一律不上传，避免拿旧本地数据覆盖服务器上的新进度
- 写入带 `baseRevision`（上次拉到的服务端版本号）：版本不匹配服务端返回 **409** 并在响应体里带回它当前的 `revision`，客户端采用它作为新基线，再按条目合并后重试
- **冲突合并口径**：单词进度与通关记录按条目合并（计数取较大值，通关取最好成绩），错词本与已发奖的结算 ID 取并集（不会重复发奖），金币 / 经验 / 喂养次数取较大值（任一设备挣到的都不会被抹掉），其余标量以本机为准
- **切换账号时必须重置乐观锁基线**——基线属于某个账号的服务器状态，跨账号复用会让新账号一直带着别人的 revision 去写入，服务端持续 409、数据永远落不了盘
- `updatedAt` 不允许超过服务器时间 10 分钟，阻止用 2099 时间戳永久压制真实数据（防投毒）
- 写入前用 `server/validate.mjs` 做结构校验（与服务端、前端测试共用同一份规则），不合规的数据直接 400；前端 `normalizeData` 保证产出的形状一定能通过
- 数据文件原子写入（tmp + rename），覆盖前保留上一版 `.bak`，误写时可人工回滚

### 抗暴力破解

- **不泄漏用户名是否存在**：用户不存在时同样跑一次 scrypt（占位盐/哈希），响应时间与「密码错误」不可区分；错误响应码在该 IP 试过太多不同用户名后统一为 429，攻击者无法用状态码枚举账号
- **细粒度限速**：同一 IP + 同一用户名连续失败 5 次即锁住**该组合** 5 分钟（返回 429，不再消耗 scrypt），不会连累同 IP 下的其他账号
- **粗粒度扫描判定**：同一 IP 试过的不同用户名超过 20 个后，仅把错误响应统一成 429，**不阻断正确凭据**——限速宁可多花一次 scrypt，也不能把正确密码挡在门外
- 任意账号登录成功即清掉该 IP 的扫描计数
- `PUT /api/data` 与 `POST /api/data/import` 必须携带 `x-requested-with: word-adventure`，否则 403；配合 `SameSite=Strict` 阻断跨站写入
- `GET /api/health` 无鉴权，仅返回 `{ ok: true }`

已知局限：**未启用 HTTPS**，账号口令与会话 Cookie 在传输途中为明文，同一网络内可能被嗅探；裸 IP 也签不出浏览器可信证书，需要先有域名，再启用 Caddy 自动 HTTPS。

### 服务器加固清单

- systemd：`NoNewPrivileges` / `PrivateTmp` / `ProtectSystem=strict` / `ProtectHome`，只放开 `/var/lib/word-adventure` 写权限
- Caddy：仅 80 端口对外；`/api/*` 反代到 127.0.0.1:3001，其余为只读静态文件；响应带 CSP、`X-Frame-Options: DENY`、`nosniff` 等安全头；Caddy 会覆写 `X-Forwarded-For`，转发来的伪造 IP 不会影响服务端限速
- 数据文件 `/var/lib/word-adventure/data/<userId>.json`（环境变量 `DATA_DIR` 可改），原子写入（tmp + rename）并保留 `.bak`

部署步骤（Ubuntu + Caddy）：

```bash
# 1. 后端服务
sudo mkdir -p /opt/word-adventure /var/lib/word-adventure /etc/word-adventure
sudo cp server/*.mjs /opt/word-adventure/        # server.mjs 与 validate.mjs 都要复制
sudo chown -R www-data:www-data /var/lib/word-adventure

# 2. 账号口令（仅首次启动前需要写入；之后改口令走超管后台）
echo 'ADMIN_PASSWORD=你的超管口令' | sudo tee /etc/word-adventure/api.env >/dev/null
echo 'CHILD_PASSWORD=孩子的学习账号口令' | sudo tee -a /etc/word-adventure/api.env >/dev/null
sudo chmod 600 /etc/word-adventure/api.env

# 3. systemd（EnvironmentFile=/etc/word-adventure/api.env，监听 127.0.0.1:3001）
sudo systemctl daemon-reload
sudo systemctl enable --now word-adventure-api

# 4. Caddy：/api/* 反代到 127.0.0.1:3001，其余走静态文件
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl reload caddy
```

## 教材体系

### 规模

| 指标 | 数量 |
| --- | --- |
| 教材 | 184 本（1–6 年级，上 / 下册，21 家出版社，25 个版本） |
| 词条 | 23,087 条 |
| 去重词头 | 4,441 个（按「小写 + 去掉所有非字母字符」归并） |
| 单元 | 1,469 个（每册 3–20 个） |
| 教材封面 | 184 张（480px JPEG） |
| 发音 | 4,440 个 mp3（按去重词头生成，个别词共用历史文件） |

### 默认册

默认册是**人教版（主编：吴欣）四年级上册**（教材 id `be6e00c8-0068-8453-927f-646f6f753a5a`），词条来自其附录二单元词汇表：

| 单元 | 主题 | 词数 |
| --- | --- | --- |
| Unit 1 | 职业与家务 | 19 |
| Unit 2 | 朋友与特征 | 13 |
| Unit 3 | 社区与场所 | 18 |
| Unit 4 | 职业与日常 | 15 |
| Unit 5 | 天气 | 24 |
| Unit 6 | 衣物与季节 | 21 |

`cook` 在 Unit 1 为动词、Unit 4 为名词，按两个词条处理；`favourite` 接受美式拼写 `favorite`。

默认册走**静态词库**（`src/data/words.ts`），首屏无需网络请求；其余 179 册在家长中心被选中时才按需拉取 `/data/textbooks/<id>.json`。

### 三条命名约定（构建端与运行端必须一致）

1. **词条 id**：默认册沿用历史 id（学习进度按 id 存，不能变）；其余教材用词头 slug，小写、空白转连字符、去掉其它符号，同册撞名追加 `-2`
2. **发音文件**：按「规范化词头键」在 `words.jsonl` 里首次出现的写法生成 slug，运行端用同一套规则推导文件名
3. **插画文件**：优先 `public/assets/words/<词条 id>.webp`（历史资源），其次 `public/assets/words-gen/<规范化键>.webp`（批量生成）

默认册的构建产物与静态词库**逐条对齐**（顺序、单元、关卡归属、关卡标题全同），`npm run verify:textbooks` 会断言这一点——一旦漂移，旧的通关记录就会落到别的词上。

### 数据管线

素材包是只读输入，路径 `D:/程序/07-ai-poc/Textbooks_download/教学资料/英语单词素材包`：

```bash
node scripts/build-textbooks.mjs     # 重建索引 / 180 册词表 / 180 张封面（只处理素材包，会覆盖索引）
node scripts/import-pep-xqd-1-2.mjs  # 必须在上一步之后：重新追加人教新起点一、二年级 4 本（按 id 幂等）
npm run verify:textbooks             # 校验产物自洽（任何一项不符即非 0 退出）
node scripts/generate-word-audio.mjs  # 补发音（可续跑，已存在则跳过）
node scripts/generate-word-images.mjs # 补插画（可续跑，额度不足会停下）
```

生图脚本调用连接器 `connector__matrix__generate_image`，每张图消耗一次生图额度；额度不足时接口返回 `err_code: 402`，脚本会停下来并提示，不会空转。

## 学习口径

规则只有一套：界面显示、闯关安排、数据统计都按同一套算。

### 奖励与星级

- 意思题和拼写题都算进本关成绩，但**一个词只算一次**
- 拼写错误重试（同一题重试几次）不重复计
- 错词回炉不重复计：回炉答对只把这个词从「错」改成「对」，不会额外加分
- 一个词算对 = 意思题答对过 **且** 拼写题答对过，两题都过才算这个会了
- 学习进度同样按「每词一次最终结果」记录：错误重试不会把错题次数刷高
- 星级与金币按这个正确率算（≥90% 三星、≥70% 两星）

### 复习（待复习）

- 到期时间按艾宾浩斯记忆曲线：连续答对 1/2/3/4/5 次后分别间隔 1/3/7/14/30 天
- 复习队列**只包含答错过、且已经到期**的词
- 首页「今日到期复习」、家长中心「今日待复习」、单词图鉴「待复习」筛选、闯关计划里的复习词，用的是同一套判断，数字对得上
- 闯关时到期复习词最多 4 个并排在最前面；不足的名额用新词补，不会拿没到期的词顶替复习数
- 学过但没到期的词会作为「巩固词」补足题量，不计入复习数

### 多设备同步

- 拉取结果分五种：拿到数据 / 服务器没有数据 / 登录失效 / 离线 / 服务端异常
- 只有「服务器确实没有这个账号的数据」才允许首次上传；离线、登录失效、服务端异常一律**不上传**，避免拿旧本地数据覆盖服务器上的新进度
- 乐观锁冲突（409）时按条目合并，不整份覆盖

## 已知限制

- **插画已全量覆盖**：23,087 条词条全部带插画字段（4,385 张批量生成 + 57 张默认册历史插画，同一规范化词头共用一张图）。图鉴页没有图也没有 emoji 时回退成首字母色块。
- 发音依赖设备系统语音；没有 `en-GB` 语音时会回退到任意英语语音，仍不可用时界面会提示但拼写练习可继续。
- 未实现 PWA 离线安装。
- 站点为纯 HTTP，账号口令与会话 Cookie 明文传输（同上，需域名才能上 HTTPS）。
- 家长中心口令是 4 位数字、明文存在学习数据文件里；它只在本机校验，服务器端能看到。备份导出**不含**口令，导入后强制重置。它是家庭内防误操作门槛，不是账号安全凭据。
- 关卡页顶部的「N 个新词 · M 个到期复习 · K 个巩固」按本次实际安排的词统计，与首页「今日到期复习」同一口径。
- 清理浏览器站点数据后，重新打开会从服务器恢复进度；服务器数据文件损坏或被删除时只能依赖本地数据回传。
- 服务端拒绝写入「未来时间戳」的数据（防投毒）。若设备时钟比服务器快 10 分钟以上，学习记录会被服务端拒绝（界面显示「⚠️ 离线」），需要先校准设备时间。

## 内容说明

本项目为家庭学习用途。教材词表来自国家中小学智慧教育平台的公开教学资料，仅包含单词与释义，未打包教材插图、课文或配套音频；教材封面为素材包原图，插画为 AI 生成的原创示意图。音节拆分使用 CMU Pronouncing Dictionary 的发音音素（BSD 许可，见「第三方数据与许可」），不含教材原文内容。
