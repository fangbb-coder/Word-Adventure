# 超算 a (scnet) 图像能力实测（2026-12-06 10:50）

结论：**scnet 没有文生图模型。它的多模态通道只有 MiniMax-H3 一个视频模型，且日配额极小。**

## 一、模型清单

`GET https://api.scnet.cn/api/llm/v1/models` → HTTP 200，**30 个模型，全是文本 LLM**：

GLM-5.4 / GLM-5.3 / GLM-5.3-Flash / GLM-5.2 / GLM-5.1 / GLM-5 / DeepSeek-V4.1-Flash(-1017) /
DeepSeek-V4-Pro-0813 / DeepSeek-V4-Flash-0731 / Qwen4-Max / Qwen3.8-Max / Qwen3.8-Flash /
Qwen3.7-Max / Qwen3.7-Plus / Qwen3.6-27B / Qwen3.5-122B-A10B / Qwen3-Embedding-8B /
Kimi-K3.1-Pro(-Highspeed) / Kimi-K3 / Kimi-K2.7-Code / Kimi-K2.6 / Kimi-K2.5 /
MiniMax-M3.1-Flash / MiniMax-M3 / MiniMax-M2.7 / MiniMax-M2.5 / Spark-X2.5 / SCNet-Max

无任何 image / flux / sd / seedream / imagen / dall-e 类模型。
`?type=image`、`?category=image`、`?limit=500` 都不改变返回（始终同样 30 个）。

## 二、`/images/generations` 端点

`POST /v1/images/generations` 对**所有**模型都返回 404 `Model X not found` —— 包括清单里的 GLM-5.4、
Kimi-K3.1-Pro、Qwen4-Max（这三个在 `/chat/completions` 上是 200）。
说明该端点绑定的是**另一套图像模型注册表**，这个账户在其中没有任何条目。

## 三、真正的多模态端点（OpenAI/Anthropic 兼容都不覆盖）

关键线索：`MiniMax-H3` 在 `/chat/completions` 和 `/anthropic/v1/messages` 上报的都是
**HTTP 511「模型不支持 OpenAI Completions 协议」/「不支持 Anthropic 协议」**，
而不是「模型不存在」。所以它**存在**，只是走别的协议。

反查方法：往 `/videos/generations` 里灌候选模型名，看错误码 ——

| 错误 | 含义 |
|---|---|
| `422 10005 Model X not found` | 该端点不认识此模型 |
| `422 10013 parameters is required...` | **模型存在**，只是参数不全 |
| `511 模型不支持…协议` | 模型存在，但该协议不支持它 |
| `429 200100 daily requests per person has reached the quota` | 日配额用尽 |

按此法逐个试了 20 个候选，**只有 `MiniMax-H3` 落到「存在」分支**；
MiniMax-H3-Max / M2.5 / M2.7 / M3 / M3.1-Flash / Image-01 / Hailuo / Kling / Wan / Vidu 全部 404。

### 端点形状（已探明）

```
POST https://api.scnet.cn/api/llm/v1/videos/generations
Headers: Authorization: Bearer <key>
         Content-Type: application/json
         X-MultiModal-Async: true          <-- 缺这个报 422 10013
Body: {
  model: 'MiniMax-H3',
  input: { prompt: '<提示词>' },           <-- 合法参数是 input.prompt，不是顶层 prompt
  parameters: {
    resolution: '768p',                    <-- 只允许 [768p, 2k]；写 '768P'/'720p' 都报非法
    duration: 6,                           <-- 视频秒数
    ratio: '1:1'                           <-- 必填，text-to-video 不允许 adaptive；
  }                                          允许 21:9 16:9 4:3 1:1 3:4 9:16
}
-> 200 { output: { results: null, task_id: '...', task_status: 'pending' } }
```

任务查询：`POST /v1/tasks` body `{"task_ids":["<id>"]}`，或 `GET /v1/tasks/<id>`。

## 四、为什么不能当插画通道

1. **H3 是视频模型**：参数全是 `resolution`/`duration`/`ratio`（视频参数），没有 image 模式开关。
2. **日配额极小**：第一个任务提交成功，第二次立刻 `429 200100`
   「The number of daily requests per person in the model has reached the quota」。
   即**每天 1 个左右**，对 4,362 张的缺口毫无意义。
3. **首个任务也失败了**：`task_status: failed`，`error_code: 10008`，
   `error_message: Video Generation Error`（提交 10:51:16 → 失败 10:51:45）。
4. **按调用量计费**：用户明确说明「按实际调用量计费」，本就不属于免费通道范围。

即便能抽静帧，一天 1 个视频任务也补不上缺口，且视频抽帧的构图不适合单词卡。

## 五、凭据处置

key 存 `.env.scnet`（`.env.*` 已被 gitignore），脚本只从文件读，不进命令行。
该 key 已在对话中明文出现，**建议后台轮换**。

## 六、附：这次摸出来的通用探测手法（值得复用）

1. **`/models` 清单不一定是全集**：scnet 的 `MiniMax-H3` 就不在 30 个模型里，但确实可用。
   清单只是「这个端点组」的映射表，多模态模型挂在另一套注册表上。
2. **用错误码区分「不存在」和「参数/协议不对」**：
   `10005 not found` = 不存在；`10013` = 存在但参数缺；`511` = 存在但协议不对；`429` = 配额。
   靠这个信号可以反查未被列出的模型。
3. **逐个字段报错反推 schema**：服务端会回「Unknown request parameter 'X'」，
   逐个试字段名就能定位合法参数（`input` 就是这样试出来的）。
4. **空 body 也能拿到必填项提示**：只给 `{model}` 时回「input 不能为空」，
   再给 `{model, input}` 就回「parameters is required, 'resolution' and 'duration' must be provided」。
