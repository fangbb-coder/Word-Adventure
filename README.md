# Word Adventure

小学生英语单词拼写冒险游戏。基于人教版四年级上册 Unit 1–6 的 110 个词条（含短语），通过看图拼写、听音拼写、字母拼图三种玩法练习拼写，配合错词本、间隔复习、金币与宠物养成。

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

运行单元测试：

```bash
npm test
```

## 功能

- **14 个关卡**：按教材单元划分，共 110 词；通关解锁下一关
- **每次 8 个单词**：4 个本关新词 + 4 个前面关卡的复习词；复习优先选错词本里最紧急的词（到期早、错得多的优先），错词不足时用前面做对的词补足（按最久未练优先，多轮闯关自动轮换覆盖前面所有学过的词）；不足 8 个时自动互补，首关即为 8 个新词
- **先学后测再拼**：进入关卡先逐个认读 8 个单词（完整拼写 + 音节彩色 + 发音），接着做汉语意思选择题，最后开始拼写
- **汉语意思选择题**：显示英文单词与发音，把正确的汉语意思拖进答题框；干扰项自动从同类别、同单元的单词中生成，选项按释义去重；答错会计入本轮成绩与错词本，并高亮正确答案
- **音节彩色**：单词按音节拆分成不同颜色（如 bas·ket·ball），帮助建立音节意识；短语按单词分组
- **错词回炉**：拼写中错过的词全部记入错题本；本轮结束后再学一遍、再选一次意思、再重拼一次（最多两轮）
- **键盘拼写**：PC 直接敲击键盘输入，手机 / 平板 / 微信唤起系统键盘；保留原槽位输入框，输入完整后自动判定，无需点选字母卡
- **三种题型**：看图拼写、听音拼写、快速拼写（看中文意思拼写），题型轮换出现
- **小写字母**：输入与展示统一小写；专有名词保留原大小写（如 PE、Chinese、Ms、Sydney、T-shirt）
- **起始单元**：家长可选择从 Unit 1–6 任一开始，学完 Unit 6 后自动轮回到 Unit 1
- **多设备同步**：进度自动保存到服务器，换手机或平板打开同一网址即可继续（最后写入优先）
- **响应式布局**：手机单列、平板两列；拼写槽位按屏宽自适应缩放，长单词也不会超出屏幕；移动端输入框统一 16px 字号，避免 iOS 聚焦自动放大；适配刘海屏安全区
- **判定规则**：忽略大小写与首尾空格，字母顺序严格；短语可连续输入，空格自动对齐；输入时自动过滤非字母字符；连字符等固定字符预填
- **三次提示策略**：第一次鼓励重试；第二次提示字母数量与首字母；第三次展示正确拼写，3 秒后自动进入下一个单词
- **通关条件**：本关所有单词都学习过（拼过或答过）才算通关；没学完则继续本关再练一组
- **复习算法**：连续答对 1/2/3/4/5 次后分别间隔 1/3/7/14/30 天复习；答错进入错词本，10 分钟后可再次复习
- **奖励**：答对得金币与经验；按正确率评星（≥90% 三星、≥70% 两星）；当日首次通关额外金币；结算只发生一次
- **宠物**：喂食消耗金币，提升饱食度与宠物经验；喂食有小狐狸台词（如「谢谢你的食物，真好吃呀！」「Yummy！」）、中文语音朗读、蹦跳摇摆摇头等可爱动作、爱心星光粒子上浮与上扬音效；吃饱或金币不够时各有不同反馈
- **单词图鉴**：按全部/待复习/错词本/已掌握与单元筛选，支持发音
- **家长中心**：密码保护（默认 1234）、学习统计、高频错词、自定义词表、CSV 导入、起始单元、发音自动播报开关、一键清零恢复初始状态
- **本地持久化**：全部进度同时写入 localStorage（key `word-adventure:data`），带 `schemaVersion` 与缺字段兼容迁移；联网时增量同步到服务器

## 技术栈

- React 19 + TypeScript + Vite
- Tailwind CSS 4
- Zustand
- Vitest
- 发音：预生成 mp3（`public/assets/audio`）优先，Web Speech API 兜底
- 音效：Web Audio 合成，无外部音频文件

## 目录

```
public/assets/words/        57 张具象词插画（512px WebP）
public/assets/audio/        110 个内置词发音（en-GB mp3，按词条 id 命名）
scripts/generate-audio.mjs  批量生成发音音频（edge-tts）
scripts/generate-syllables.py  按音节拆分词库（pyphen，en_US）
src/data/words.ts           110 个词条与 14 个关卡定义
src/data/syllables.ts       音节拆分数据（由脚本生成）
src/components/             学习页（StudyRound）与拼写页（SpellRound）组件
src/services/               存储、复习算法、奖励、发音、音效、服务器同步、8 词计划
src/store/gameStore.ts      全局游戏状态与持久化
src/utils/                  拼写判定、字母池、关卡轮换、CSV 解析
src/pages/                  首页、地图、关卡流程、结算、宠物、图鉴、家长中心
server/server.mjs           零依赖 Node 同步 API（GET/PUT /api/data）
```

## 发音

微信内置浏览器与部分 Android WebView 没有可用的英语语音（`speechSynthesis.getVoices()` 为空），因此内置词条统一预生成 mp3：

- 播放顺序：`/assets/audio/{词条id}.mp3` → 失败时回退 Web Speech API
- 进入关卡自动预热本组 8 个单词的音频，播放时不再等待网络
- 首次点击页面时解锁音频播放，学习页首个单词也能自动播报
- 自动播放被系统拦截时静默降级，不提示错误，等孩子点击「🔊 听发音」
- 自定义词表（id 以 `cw-` 开头）没有音频，直接使用 Web Speech

重新生成（需要 Python 3 与 `pip install edge-tts`）：

```bash
node scripts/generate-audio.mjs          # 增量生成，已存在则跳过
node scripts/generate-audio.mjs --force  # 全部重新生成
```

## 音节

学习页按音节给单词分色，数据由 `pyphen`（离线音节词典，en_US）生成，例如 `basketball → bas·ket·ball`、`office worker → of·fice work·er`。

```bash
python scripts/generate-syllables.py   # 重新生成 src/data/syllables.ts
```

脚本会校验音节拼接后与单词一致；连字符保留在所在音节末尾，专有名词保持原大小写。

## 数据同步与安全

前端启动和回到前台时调用 `GET /api/data`，与本地 `updatedAt` 比较：服务器较新则覆盖本地，本地较新则上传。修改会做 700ms 防抖后 `PUT /api/data` 全量写入。

### API 鉴权

服务端不做登录，但 `/api/data` 读写都必须携带共享密钥（`x-api-key` 或 `Authorization: Bearer`）：

- 密钥在服务器上由 systemd `EnvironmentFile=/etc/word-adventure/api.env`（权限 600）提供，未配置时服务拒绝启动（fail closed）
- 前端构建时通过本地 `.env.production` 的 `VITE_API_TOKEN` 注入，`.env*` 已加入 `.gitignore`
- 密钥比较使用 `crypto.timingSafeEqual` 时间恒定比较，防逐位探测
- 认证失败按 IP 限速（60 秒窗口内最多 10 次失败，超出返回 429），防暴力猜测
- `PUT` 写入前做结构校验：字段类型、取值范围（如 `startUnit` 1–6、`updatedAt` 必须是可解析时间戳）、数组长度上限，拒绝任意 JSON 灌入
- `GET /api/health` 无鉴权，仅返回 `{ ok: true }`

局限说明：密钥会内联进前端 JS 包，能挡住普通访问者随手读写数据，但无法防有意逆向 JS 提取密钥的人。如需更强隔离，再引入账号体系。

### 服务器加固清单

- systemd：`NoNewPrivileges` / `PrivateTmp` / `ProtectSystem=strict` / `ProtectHome`，只放开 `/var/lib/word-adventure` 写权限
- Caddy：仅 80 端口对外；`/api/*` 反代到 127.0.0.1:3001，其余为只读静态文件；响应带 CSP、`X-Frame-Options: DENY`、`nosniff` 等安全头
- 数据文件 `/var/lib/word-adventure/data.json`（环境变量 `DATA_DIR` 可改），原子写入（tmp + rename）

部署步骤（Ubuntu + Caddy）：

```bash
# 1. 同步服务
sudo mkdir -p /opt/word-adventure /var/lib/word-adventure /etc/word-adventure
sudo cp server/server.mjs /opt/word-adventure/server.mjs
sudo chown -R www-data:www-data /var/lib/word-adventure

# 2. 生成 API 密钥并写入（本地 .env.production 放同一个值用于前端构建）
TOKEN=$(openssl rand -hex 32)
echo "API_TOKEN=$TOKEN" | sudo tee /etc/word-adventure/api.env >/dev/null
sudo chmod 600 /etc/word-adventure/api.env

# 3. systemd（EnvironmentFile=/etc/word-adventure/api.env，监听 127.0.0.1:3001）
sudo systemctl daemon-reload
sudo systemctl enable --now word-adventure-api

# 4. Caddy：/api/* 反代到 127.0.0.1:3001，其余走静态文件
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl reload caddy
```

## 词库

词条来自人教版四年级上册附录二单元词汇表：

| 单元 | 主题 | 词数 |
| --- | --- | --- |
| Unit 1 | 职业与家务 | 19 |
| Unit 2 | 朋友与特征 | 13 |
| Unit 3 | 社区与场所 | 18 |
| Unit 4 | 职业与日常 | 15 |
| Unit 5 | 天气 | 24 |
| Unit 6 | 衣物与季节 | 21 |

`cook` 在 Unit 1 为动词、Unit 4 为名词，按两个词条处理；`favourite` 接受美式拼写 `favorite`。

## 已知限制

- 发音依赖设备系统语音；没有 `en-GB` 语音时会回退到任意英语语音，仍不可用时界面会提示但拼写练习可继续。
- MVP 未实现 PWA 离线安装与多孩子档案。
- 同步服务为单家庭共享数据，无账号体系；同一时间只保留一份进度，多设备并发修改时按 `updatedAt` 最后写入优先。
- 清理浏览器站点数据后，重新打开会从服务器恢复进度；服务器数据文件损坏或被删除时只能依赖本地数据回传。

## 内容说明

本项目为家庭学习用途。教材单词表仅包含单词与释义，未打包教材插图、课文或配套音频；插画为 AI 生成的原创示意图。
