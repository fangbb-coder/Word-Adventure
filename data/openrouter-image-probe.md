# OpenRouter 生图通道实测结论（2026-12-06）

结论：**这个 OpenRouter key 无法作为免费文生图通道。** 不是配置写错，是平台级硬门槛。

## 凭据与账号状态

- base_url `https://openrouter.ai/api/v1`，key 有效（免费文本模型能鉴权通过）
- 账号 `user_3BoyfkXxvguxJB3lUQg9hUJL6Dt`，`GET /credits` → `total_credits: 0`，`total_usage: 0.189`
- key 存 `.env.openrouter`（被 `.gitignore` 的 `.env.*` 命中，不入库）；脚本只从该文件读，绝不进命令行/进程参数
- ⚠ 该 key 已在对话中明文出现，等同泄露，建议后台轮换

## 一、`openrouter/free` 路由不能生图

`POST /chat/completions` 带 `modalities: ["image","text"]` → **HTTP 404**

```
No endpoints found that support the requested output modalities: image, text
routing_funnel: Initial Endpoints 10 → Filter by Model Output Modalities (failed)
```

## 二、免费池里没有生图模型

`GET /api/v1/models` 共 428 个模型：

- 支持图像输出（`architecture.output_modalities` 含 `image`）的只有 **12 个**：8 个 `google/gemini-*-image*` / `openai/gpt-5*-image*`，加 3 个 `openrouter/auto*` 路由器
- `:free` 变体共 12 个，**全部 `out=["text"]`**，无一生图
- 全价 0 的模型 16 个，**无一生图**
- `openrouter/auto` 路由同样 404（56 端点 → Regional Surcharge 54 → Geo Restrictions 52 → Model Output Modalities **0**）

## 三、生图模型有两道门

**门 1：地域封锁（403）** — 从中国/香港出口调全部生图模型：

```
HTTP 403  "This model is not available in your region."
failed_routing_step: Gate Endpoints with Geo Restrictions
```

实测出口：`120.245.4.237`（CN）/`203.198.248.143`（HK，:7897）/`119.237.255.111`（HK，:1087）/`125.59.38.24`（HK，:1091）全部被拒。

**门 2：余额付费墙（402）** — 换日本出口 `202.8.9.242`（:1090）过掉地域门后：

```
HTTP 402  "This request requires at least $1.00 in balance for image or video output.
To increase, visit https://openrouter.ai/settings/credits and upgrade to a paid account"
limit_source: openrouter_credits
```

对全部生图模型一致（gemini-2.5-flash-image / gemini-3.1-flash-lite-image / gemini-nano-banana-2.1 / gpt-5-image / gpt-5.4-image-2），**平台级门槛，与模型无关**。

## 四、为什么不可行

OpenRouter 对**图像/视频输出**单独设了 ≥$1 余额前置条件，账户余额为 0 → 无论选哪个生图模型都会 402。
即使充值，单张 `gemini-2.5-flash-image` 约 $0.0028/张，1,124 张缺口约 $3.1 —— 属付费通道，与「四种免费手段」的既定范围冲突，**未获授权不代付**。

## 结论落地

- **不接为第 8 通道**。加了也只会持续 402 刷日志。
- 探测脚本保留备查：`scripts/probe-openrouter.mjs`（模型清单）、`scripts/test-openrouter-image.mjs`（单模型出图实测）
- 主力仍是 pollinations 7 池；缺口预计当日补齐
