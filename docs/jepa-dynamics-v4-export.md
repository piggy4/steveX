# dynamics-v4 导出到原 v2 运行时接口（2026-12-09）

> 目标：按**原有** `multitask-v2` 接口上传最新世界模型权重，不改 schema、不改 `predict()` 返回格式。
> 状态：**接口已匹配，服务可启动，三域请求可返回；默认部署仍是原 v2，未强行替换。**

## 1. 导出文件

| 项目 | 值 |
|---|---|
| 文件 | `jepa-runtime/models/multitask-dynamics-v4.pt` |
| schema | `stevex-shared-jepa-pilot-v2` |
| SHA-256 | `5bd5440ae39787254084614cbf3f7a0d0c392c019fc8b91d42633b26370ce024` |
| 大小 | 875,221 bytes |
| 来源 | `runs/jepa/dynamics-v4-domain/model.pt` |
| 回退 readout | 原 `multitask-shared-v2.pt` |

导出内容：

- `encoder` ← v4 `hash_encoder`
- `target` ← v4 `target_hash`
- `goal` / `action` / `predict` / `score` ← v4 原样
- `readout` ← 原 v2 readout（v4 的 per-domain readout 不进入旧接口）

**没有进入旧接口的部分：**

- `vocab_encoder` / `target_vocab` / `readout_vocab`（两路状态实验）
- `readout_hash.{craft,build,pillager,mixed}`（分域 readout）

旧接口只有 `score + latent`，没有 `taskOutcome` 或价值头。

## 2. 接口测试

用原服务：

```powershell
cd D:\mc\steveX\jepa-runtime
py -3.13 multitask_serve.py models/multitask-dynamics-v4.pt
```

启动返回：

```json
{"ready": true, "schema": "stevex-shared-jepa-pilot-v2"}
```

用 craft / build / Pillager 各一条验证请求：

| 领域 | 候选数 | 返回 | result keys |
|---|---:|---:|---|
| craft | 5 | 5 | `latent`, `score` |
| build | 8 | 8 | `latent`, `score` |
| pillager | 4 | 4 | `latent`, `score` |

- 候选 ID 原样保留；
- latent 为 96 维有限值；
- 没有 schema/加载/JSON 错误；
- 三域均能通过原 `predict()`。

### 2.1 原客户端到 worker 的链路

用原 `JepaClient` 指向新检查点：

```javascript
const c = new JepaClient({}, {
  provider: 'jepa',
  backend: 'multitask-v2',
  checkpoint: 'jepa-runtime/models/multitask-dynamics-v4.pt'
});
const worker = await c.worker('multitask', signal);
const reply = await worker.request(request, signal);
```

结果：

```json
{"ready":true,"predictions":5,"first":"c1","keys":["score","latent"]}
```

`versions.multitask` 为上面的 SHA-256，说明客户端→worker→模型三段加载一致。

## 3. 实机冒烟

Pillager 10 秒、`do_nothing` 对手：

```text
checkpointSha256 = 5bd5440a…
actions = 11
succeeded = 8
ranked = 10
judgeErrors = []
```

10 秒不足以得分（final 0），但证明了：

- 运行时确实加载了新权重；
- `pillager_live.js` 能正常调用原接口；
- 没有 schema/worker/推理错误。

## 4. 使用方式

新增可选配置：

`configs/examples/jepa-multitask-dynamics-v4.json`

```json
{
  "llm": {
    "provider": "jepa",
    "backend": "multitask-v2",
    "checkpoint": "jepa-runtime/models/multitask-dynamics-v4.pt"
  }
}
```

默认 `jepa-multitask-v2.json` 仍然加载原 `multitask-shared-v2.pt`。

## 5. 重要限制

1. **旧接口没有 `taskOutcome`，也没有价值/终止头**；它只返回 score/latent。
2. 导出只换了 hash encoder/predictor；**score 头没有重新训练**，所以决策分数会因 forecast 改变而改变，但没有“价值”语义。
3. craft 的动作特征与 v4 训练时不完全一致（v4 用 `features_v3` 的 recipe 特征，旧接口用原 `model_features`），因此 craft 不建议直接用这个导出替换。
4. build/Pillager 的动作特征基本一致，适合先做配对验证。
5. per-domain readout 和显式物品路径没有进入旧接口；它们仍是实验代码。

## 6. 结论

- **接口匹配：完成。**
- **服务可用：完成。**
- **实机加载：通过短程冒烟。**
- **默认替换：未做。** 需要先跑 build/Pillager 配对，确认不退化，再决定是否切换。
- 旧接口的 `multitask-shared-v2.pt` 保持原样，作为回退。

## 7. 复现

```powershell
cd D:\mc\steveX
py -3.13 scripts/jepa_multitask/export_v2.py `
  runs/jepa/dynamics-v4-domain/model.pt `
  jepa-runtime/models/multitask-shared-v2.pt `
  jepa-runtime/models/multitask-dynamics-v4.pt

cd jepa-runtime
py -3.13 multitask_serve.py models/multitask-dynamics-v4.pt
```
