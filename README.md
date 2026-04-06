# opencode-feishu-plugin

OpenCode 飞书插件 - 接收飞书消息并创建飞书文档

## 功能

- 接收飞书消息并转发到 OpenCode 处理
- 自动回复用户消息
- 消息去重（防止重复处理）
- 会话复用（同一用户使用同一会话）
- 飞书 MCP 工具支持（创建、搜索、读取文档）

## 安装

```bash
npm install opencode-feishu-plugin
```

## 配置

### 1. 飞书应用配置

1. 打开 [飞书开放平台](https://open.feishu.cn/app)
2. 创建自建应用，获取 `App ID` 和 `App Secret`
3. 添加事件订阅：
   - `im.message.receive_v1` - 接收消息
4. 添加权限：
   - `im:message:send_as_bot` - 发送消息
   - `im:chat:read:chat_id` - 读取群聊信息

### 2. 环境变量

```bash
export FEISHU_APP_ID="你的App ID"
export FEISHU_APP_SECRET="你的App Secret"
```

### 3. OpenCode 配置

在 `opencode.json` 中添加：

```json
{
  "plugins": ["opencode-feishu-plugin"],
  "mcp": {
    "feishu": {
      "type": "local",
      "command": ["npx", "-y", "@larksuiteoapi/lark-mcp"],
      "environment": {
        "FEISHU_APP_ID": "{env:FEISHU_APP_ID}",
        "FEISHU_APP_SECRET": "{env:FEISHU_APP_SECRET}"
      }
    }
  }
}
```

## 使用

### 飞书消息

1. 将机器人添加到群聊
2. @机器人发送消息
3. AI 自动回复

### 创建飞书文档

在 OpenCode 中使用自然语言：

```
用飞书创建一个文档，标题是"项目计划"，内容是...
```

可用的 MCP 工具：
- `create-doc` - 创建云文档
- `fetch-doc` - 读取文档
- `update-doc` - 更新文档
- `search-doc` - 搜索文档
- `list-docs` - 列出文档

## 本地开发

```bash
# 安装依赖
npm install

# 构建
npm run build

# 监听模式
npm run dev
```

## 许可证

MIT
