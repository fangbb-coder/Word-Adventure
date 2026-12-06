# 如何通过电脑操作（UI）调用 WorkBuddy 生图 —— 实操说明

> 实测环境：Windows 11 + WorkBuddy 5.12.3（桌面端，账号「方保斌」，free 版）
> 实测日期：2026-12-06　　适用场景：批量生成插画 / 图片素材

---

## 0. 一句话结论

WorkBuddy **没有稳定的对外 HTTP 生图 API**（miora MCP 只在 WorkBuddy 进程内部可用）。
要在外部脚本里驱动它出图，实际可行的路径只有一条：**用 computer-use 技能操作 WorkBuddy 桌面 UI**，
把结构化的批量指令贴进它的输入框，让它自己在内部调 ImageGen 并把文件写盘。

关键点：**WorkBuddy 是「执行者」，你的脚本只是「派活的人」。**
它能读本地目录、能调生图、能用 Bash、能写文件 —— 所以批量任务的活可以整个丢给它做，
你的脚本只负责准备输入文件 + 下指令 + 验收产物。

---

## 1. 前置条件

| 项 | 要求 |
|---|---|
| WorkBuddy | 桌面端已安装并**已登录**（本机：C:\Users\win11\AppData\Local\Programs\WorkBuddy\versions\5.12.3\） |
| 登录态 | 必须有真实账号会话，否则界面停在登录页 |
| 积分 | 生图扣积分；免费账号有日额度，会 429 |
| computer-use | 需在 MCode 里启用 Computer Use 插件并授予系统权限 |
| 目标目录 | WorkBuddy 进程要能读写（同一台机器最省事） |

---

## 2. 定位窗口

WorkBuddy 启动后默认**最小化到托盘**，窗口尺寸 237×39、坐标 (-32000, -32000)，
computer_app_list 里常常查不到它。正确做法：

```javascript
// 1) 先用 shell 拿主进程 PID（WorkBuddy 是多进程，主进程是 WorkBuddy-app.exe）
const pid = <第一个 WorkBuddy-app.exe 的 PID>;

// 2) 列出窗口（会看到那个 237x39 的托盘窗口）
const win = await tools.computer_window_list({ pid });
//   -> window_ref: "w1", title "WorkBuddy", bounds {x:-32000,y:-32000,width:237,height:39}

// 3) 激活它（bring_to_front）
await tools.computer_app_activate({ pid, window_ref: "w1" });

// 4) 读状态，拿到真实控件
const st = await tools.computer_app_state({ pid, window_ref: "w1", include_screenshot: true });
```

**坑**：

- computer_app_list 里 WorkBuddy 显示 running: false，因为桌面应用形态与普通 exe 不同 —— **别信这个字段**，
  以 Get-CimInstance Win32_Process 拿到的 PID 为准。
- 主窗口可能被**另一个进程**持有。用主 PID 拿不到窗口时，把其它 WorkBuddy-app.exe 的 PID 都试一遍。
- 窗口最小化时 computer_app_state 返回的坐标全在负数区，必须先 computer_app_activate 恢复。

---

## 3. 界面结构（2026-12 实测）

激活后的 WorkBuddy 界面，关键元素：

| 控件 | AX 特征 | 用途 |
|---|---|---|
| 左侧「最近」 | Button "<任务名>" | 打开历史任务 |
| 输入框 | Edit，value 形如「今天帮你做些什么？@ 添加上下文，/调用技能与指令」 | **粘贴指令的地方** |
| 发送 | Button "发送" | 提交 |
| 模型选择 | Button "Select model: Hy4 flash" | 切换模型 |
| 权限 | Button "默认权限" | 决定能否执行 Bash / 写文件 |
| 后台任务 | Button "N 个后台任务运行中" | 看 sleep 等待状态 |
| 积分消耗 | Text "共消耗" 后跟数字 | 判断额度消耗 |

对话区里每条 WorkBuddy 消息的 Text 节点包含**它自己的汇报**（处理范围、成功数、跳过清单、失败原因）——
这是验收的第一手材料。

---

## 4. 下指令：把批量任务整个丢给它

实测有效的做法是：**一条长指令说清全部规则**，而不是拆成多轮对话。

本项目实际用的指令原文（可作为模板）：

```text
继续执行，直接开跑不要先向我确认，积分消耗已授权。
任务分两步：
  第一步补完上一批剩下的 50 个词，映射文件在 D:\程序\00-active-projects\WordAdventure\data\wb-remain-50.json；
  第二步处理下一批 150 个词，映射文件在 D:\程序\00-active-projects\WordAdventure\data\wb-next-150.json。
规则同上一批：
  - 提示词原样使用不要改写
  - 用 ImageGen 生成
  - 缩放 512×512 转 WebP 质量 78 存到 D:\程序\00-active-projects\WordAdventure\public\assets\words-gen\<key>.webp
  - 文件名严格用 key
  - 画面有水印就裁底部约 9%
  - 有文字就跳过并记进 skipped-words.txt
  - 不要覆盖已存在文件
关键：ImageGen 返回 429 额度不足时不要放弃、不要跳过剩余词，
  用 Bash 执行 sleep 1800 等 30 分钟后再重试，如此循环直到额度恢复并把两步全部跑完。
每完成 10 个简短汇报一次进度，最后汇报总数、成功数、跳过清单和失败原因。
```

### 指令里必须写清的 7 件事

1. **输入文件路径**（词 → 提示词的映射 JSON）
2. **输出路径与命名规则**（目录 + <key>.webp，文件名严格用 key）
3. **尺寸与格式**（512×512，WebP 质量 78）
4. **提示词不许改写**（否则风格会漂）
5. **水印处理**（裁底部约 9%）
6. **文字处理**（有文字就跳过并记录，不要硬塞）
7. **429 的处置**（sleep 1800 循环重试，不许放弃剩余词）

### 为什么要显式授权积分

WorkBuddy 生图属于高积分操作，会弹审批浮层（插件的 high-credit-tools.json 里把 miora_text_to_image
归到 approvalKind: imageGen / group: miora-image）。指令里写「积分消耗已授权」可以减少反复确认，
但**不能绕过**真正的付费确认 —— 额度用尽时它会直接 429。

---

## 5. 输入文件格式

把待生成清单写成 JSON 数组，字段 key（文件名）+ prompt（提示词原文）：

```json
[
  { "key": "try", "prompt": "A picture with absolutely no writing: ..." },
  { "key": "fan", "prompt": "A picture with absolutely no writing: ..." }
]
```

实测这批走的是 data/wb-remain-50.json（50 条）和 data/wb-next-150.json（150 条）两份。

---

## 6. 验收：别信汇报，读产物

WorkBuddy 自己会汇报「成功 100 个，全部为 512×512 WebP」。**这是它说的，不等于事实。**
必须自己核：

```powershell
(Get-ChildItem 'public/assets/words-gen' -Filter '*.webp').Count   # 数量对不对
node scripts/qc-illustrations.mjs                                    # 逐张解码验格式/尺寸
Get-Content 'data/skipped-words.txt'                                # 跳过清单是否合理
```

本次实测：WorkBuddy 汇报 100 个成功，实际核出 **13 个**底部有水印需裁、
**1 个**（please）画面中央有大写字母 G、裁切无法去除 → 记入 skipped-words.txt。
「报告说了」与「报告成立」在这里是分开的。

---

## 7. 额度耗尽时的行为

实测 WorkBuddy 的自恢复逻辑（它自己实现的，不用你管）：

- ImageGen 返回 **HTTP 429「额度已用尽」**
- 它会按指令执行 sleep 1800（30 分钟）后台等待
- 到点自动重试，循环，直到额度恢复
- 每轮都会汇报当前状态（等待中 / 已完成 N 词 / 跳过清单）
- 界面右下角出现「N 个后台任务运行中」徽标

所以 WorkBuddy 可以**放着不管跑几小时**，这是它相对纯 API 通道的最大优势。

---

## 8. 完整操作脚本骨架

```javascript
// 1) 找 PID
const pid = <第一个 WorkBuddy-app.exe 的 PID>;

// 2) 列窗口 + 激活
const win = await tools.computer_window_list({ pid });
const ref = win.windows.find(w => w.title === 'WorkBuddy')?.window_ref;
await tools.computer_app_activate({ pid, window_ref: ref });

// 3) 读状态，拿到输入框 token
const st = await tools.computer_app_state({ pid, window_ref: ref });
const edit = st.elements.find(e => e.role === 'Edit');   // token 形如 e30

// 4) 打开任务（可选：点左侧历史任务名，或直接新建任务）

// 5) 贴指令 —— 用 set_value 或 type 后回车
await tools.computer_type({ pid, window_ref: ref, element_token: edit.token, text: INSTRUCTION });
await tools.computer_key({ pid, window_ref: ref, key: 'Return' });

// 6) 轮询进度：每轮读一次 state，看对话区最新 Text
//    找「共消耗」数字和「N 个后台任务运行中」徽标

// 7) 完成后自己核产物（不信汇报）
```

---

## 9. 坑位清单（实测踩过的）

| 坑 | 现象 | 解法 |
|---|---|---|
| 窗口最小化在托盘 | computer_app_list 查不到 / 坐标全是 -32000 | 先用 shell 拿 PID，再 window_list + activate |
| running: false 误报 | app_list 说没运行但进程明明在 | 忽略该字段，以 CIM 进程列表为准 |
| 主窗口在别的进程 | 主 PID 无窗口 | 把所有 WorkBuddy-app.exe PID 逐个试 |
| 输入框是富文本 | 一次贴大段可能吞字符 | 贴完读回 Edit 的 value 校验；必要时分段 + 回车 |
| 额度 429 | 生图全部失败 | 指令里预置 sleep 1800 循环重试 |
| 文字伪影 | 画面出现字母/数字 | 让它跳过并记 skipped-words.txt，不要硬塞进产品 |
| 水印在底部 | 底部一条图库水印 | 裁底部约 9% |
| 汇报不等于事实 | 它说「100 个合格」 | 自己跑 QC 逐张验 |
| 提示词被改写 | 风格和别的批次不一致 | 指令里写死「提示词原样使用不要改写」 |

---

## 10. 适用边界

**适合**：

- 批量图生成（几十到几百张）
- 允许「等额度恢复」的长时间任务（它能自己 sleep 循环）
- 需要「读本地文件 → 调生图 → 写本地文件」一条龙的任务

**不适合**：

- 需要精确计时的调用（UI 操作有延迟，不适合当 API 用）
- 高频小批量（每次都要唤醒 UI，效率低）
- 没有积分或积分耗尽的账号（直接 429）
- 需要程序化回调的场景（它没有稳定 webhook）

---

## 附：为什么不能直接调 WorkBuddy 的 HTTP API

WorkBuddy 内部确实有 miora 图像服务，插件在
C:\Users\win11\.workbuddy\plugins\cache\workbuddy-builtin\mcp-miora\<版本>\：

- .mcp.json 把它注册成 **stdio MCP**（command: node, args: [dist/cli.cjs]），不是 HTTP 服务
- 工具清单：miora_text_to_image / miora_edit_image / miora_text_to_video /
  miora_frame_to_video / miora_reference_to_video / miora_write_canvas / miora_open_canvas / miora_query_task
- miora_text_to_image 需要 tempKey（由 connect_cloud_service 返回的 clientTempToken），
  这是**会话级临时令牌**，离开 WorkBuddy 进程就拿不到
- 服务端默认 MIORA_ENDPOINT 未配置时兜底到 https://public.miora.qq.com

结论：MCP 只能在 WorkBuddy 进程内被调用。外部脚本无法复用这条通路，
**所以走 UI 是唯一可行解**。
