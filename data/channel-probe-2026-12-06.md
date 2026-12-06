# 生图通道实测结论（2026-12-06 复核）

对用户提供的三个新接口 + 自查通道的逐条实测结果。

## 1. Cloudflare Workers AI（SDXL）— 不可用（两重原因）

用户给的 Global API Key（`X-Auth-Key: 7a5a6bbfa5b9f8709cd20ba3f3ac29150d164`）与本机 `.env.ai` 里已有的 `cfut_` Token **属于同一账户**（account `4ec11ffa1d2b4019d6ffbd37e610eb76`），所以额度是共享的、不会刷新。

```
POST /ai/run/@cf/stabilityai/stable-diffusion-xl-base-1.0
-> HTTP 410  AiError: Model has been deprecated: @cf/stabilityai/stable-diffusion-xl-base-1.0
              was deprecated on 2026-11-20. See the model catalog for alternatives.

POST /ai/run/@cf/black-forest-labs/flux-1-schnell
-> HTTP 429  AiError: you have used up your daily free allocation of 10,000 neurons,
              please upgrade to Cloudflare's Workers Paid plan
```

- **SDXL 这个模型本身已废弃**（2026-11-20），不是额度问题 —— 用户给的 curl 示例已经过期。
- 账户 10,000 神经元日额度仍在用尽状态（429 code 4006），这条通道整体是死的。
- Worker 已由守护进程低频重试（30 分钟一次），等次日额度重置可自动复活；**未升级 Workers Paid（$0.011/1000 neurons）**。

## 2. agnes-ai API Hub — 可用，质量最高，但配额极紧

- Base URL `https://apihub.agnes-ai.com/v1`，`GET /v1/models` 返回 HTTP 200。
- 图像模型 3 个：`agnes-image-2.5-flash` / `agnes-image-2.1-flash` / `agnes-image-2.0-flash`。
- **端点必须是 `POST /v1/images/generations`**（不是 `/chat/completions`）：
  ```
  body: { model, prompt, n, size }  ->  { data: [{ url }], task_id }
  ```
  用 `/chat/completions` 会返回 400："Model ... is an image model. Use /v1/images/generations."
- 出图：1024×1024 PNG，11–13 秒/张，`data[].url` 是 `platform-outputs.agnes-ai.space` 上的公网链接（需再 fetch 一次下载）。
- **画面质量最好**：干净扁平矢量、纯白底、几乎无文字伪影 —— 符合插画铁律。
- **配额是硬伤**：免费用户速率限制很严。实测并发 4 连发 12 张，只过 1 张，其余全 429
  "You've reached the API rate limit for free users. Upgrade to an Agent Plan"；
  串行 6 张也是 0/6（配额已被前一次并发耗尽）。
- 定位为**低频补充通道**：并发 1 + 429 冷却 60 秒。生产脚本 `scripts/generate-word-images-agnes.mjs`。
- 凭据存 `.env.agnes`（`.env.*` 已被 gitignore），脚本只从文件读。

## 3. AI Horde（匿名众包生图 API）— 可用，中等速率，有文字伪影

- 匿名 key 就是公开的 `0000000000`，`GET /v2/status/models?type=image` 返回 **127 个图像模型**。
- 端点形状：
  ```
  POST /v2/generate/async  body: { prompt, negative_prompt, params: {sampler_name,cfg_scale,steps,n,width,height,seed}, nsfw, c2p, r2, shared }
                           -> 202 { id }
  GET  /v2/generate/status/<id>  -> { generations: [{ img: <R2 签名 URL>, state, model, worker_name }] }
  ```
  **注意**：async 模式下 `/v2/generate/results/<id>` 返回 404，取图必须走 `/generate/status/<id>` 的 `generations[].img`（R2 公网签名 URL，30 分钟有效）。
- **踩坑**：`params.seed` 必须是**字符串**（传数字会 400）；提交限速 **2 次/秒**（超了 429 "2 per 1 second"）。
- 速率：8 并发 / 8 张 / 274 秒 ≈ **105 张/时**。
- 画面：扁平矢量、无水印（原生 512×512 webp，不用像 pollinations 那样裁底 9%），但约 25% 概率出现文字伪影（含 `photos.com` / `depositphotos` 之类图库水印）。
- 生产脚本 `scripts/generate-word-images-aihorde.mjs`（默认模型 `stable_diffusion`，已验证风格合格）。

## 4. 文字伪影普查（新发现，主力通道也有）

插画铁律是「画面里不能出现文字」。用 MiniMax 视觉模型（`connector__matrix__describe_images`）抽检：

- **pollinations 主力通道抽检 40 张 → 4 张带文字**（约 10%）：
  `allyearround` 图中央有伪文字 `rvllodBien`、`hourhand` 钟表底部 `MOADO`、
  `imanenglandteamsfan` 背景 `IƆT`、`kilogram` 底部标签数字。
- AI Horde 抽检 12 张 → 3 张带文字（`photos.com/68570333` 之类）。
- agnes 抽检 3 张 → 1 张带文字（`yearsold` 头顶红色圆圈里的数字「1」）。
- **结论：文字伪影是三个通道共有的通病，必须靠自动化质检兜底，不能靠提示词消除。**

## 5. 新增工具

| 脚本 | 作用 |
|---|---|
| `scripts/vision-qc.mjs` | 视觉质检：本地图 → `upload_temp_url` → `describe_images` 批量判读，输出带文字清单。连接器在 batch>12 时会丢结果，脚本内已做二分重试 |
| `scripts/sweep-text-artifacts.mjs` | 清扫器：质检命中 → 备份到 `data/quarantine-text/` → 删除 `words-gen/<key>.webp`，让生成通道自动重做 |
| `scripts/generate-word-images-agnes.mjs` | agnes-ai 生产通道 |
| `scripts/generate-word-images-aihorde.mjs` | AI Horde 生产通道 |
| `scripts/probe-cf-sdxl.mjs` / `probe-agnes-image.mjs` / `probe-agnes-rate.mjs` / `probe-aihorde-*.mjs` | 各通道探测脚本，备查 |

视觉质检吞吐约 **0.8 张/秒**（40 张 51 秒），可做全量 4,362 张扫描。

## 6. 通道总表（2026-12-06 现状）

| 通道 | 状态 | 速率 |
|---|---|---|
| pollinations 7 池 | 主力，全在 | ~400 张/时 |
| AI Horde | 已接（守护进程纳管） | ~105 张/时 |
| agnes-ai | 已接（并发 1 + 冷却） | 受配额限制，~15 张/时 |
| 豆包 ×3 | 额度未恢复 | 0 |
| 千问 | 积分 0 | 0 |
| Cloudflare | 死（SDXL 已废弃 + 额度用尽） | 0 |
| Kimi | 会员专属 | 0 |
| OpenRouter | 生图需余额 ≥$1 | 0 |
| WorkBuddy | 无额度 | 0 |

## 7. 密钥轮换提醒

本轮有 3 个密钥被明文贴进对话，均已落盘到 gitignore 的 `.env.*` 且不进命令行，但**都应后台轮换**：

- OpenRouter `sk-or-v1-...`
- Cloudflare Global API Key `7a5a6b...`
- agnes-ai `sk-uhWl98s...`
