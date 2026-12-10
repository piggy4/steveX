# Qwen via Alibaba Cloud Model Studio

Set the following `llm` configuration for the planner (Beijing endpoint):

```json
{
  "llm": {
    "apiKeyEnv": "DASHSCOPE_API_KEY",
    "baseUrl": "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
    "model": "qwen4-35b-a3b",
    "enableThinking": true,
    "reasoningEffort": "low"
  }
}
```

Load the API key into the environment of the SteveX process. Do not put it in
the configuration file. If you previously saved it with Windows DPAPI:

```powershell
$file = Join-Path $env:LOCALAPPDATA 'SteveX\secrets\dashscope-api-key.dpapi'
$key = (Get-Content -LiteralPath $file -Raw).Trim() | ConvertTo-SecureString
try {
    $env:DASHSCOPE_API_KEY = [System.Net.NetworkCredential]::new('', $key).Password
} finally {
    $key.Dispose()
}
```

Start SteveX from the same PowerShell session. Use the endpoint for your
account's region. Set `enableThinking` to `false` and omit `reasoningEffort`
for non-thinking mode. If both options are absent, neither is sent.
The planner consumes only the final message content; reasoning text is not
executed or appended to planner history. Existing screenshot settings still
control whether the request includes an image. This setup does not use GBNF.

See the [Model Studio Chat API](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-chat-completions).
