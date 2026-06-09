# ai-news-feishu-push

每天定时抓取 AI 资讯，整理成一条中文简报，通过飞书机器人**私聊推送**给你。
零依赖（只用 Node 内置模块），一个 `.mjs` 文件搞定。

```
🤖 AI 新闻日报 · 2026-06-09 晚间

━━━ 🔥 AI HOT 精选 ━━━
1. xxxxx
   xxxxx
   🔗 https://...

━━━ 🛠 Follow Builders ━━━
🎙 播客
• xxxxx — Latent Space
🐦 Builder 动态（按热度）
• @karpathy（Andrej Karpathy）：xxxxx
```

## 数据源

| 源 | 内容 | 归属 | 是否必需 |
|---|---|---|---|
| [aihot.virxact.com](https://aihot.virxact.com) | 中文 AI 资讯每日精选（公开 REST API） | 第三方公开站点 | ✅ 必需，无需配置 |
| [follow-builders](https://github.com/zarazhangrui/follow-builders) | X / 播客上的 AI builders 动态 | © zarazhangrui，公开仓库 | ⬜ 可选 |

> 本项目只做**抓取、整理、推送**这层编排。两个数据源都归各自作者所有，本仓库不包含它们的代码。

---

## 快速开始（5 步，约 10 分钟）

### 前置要求

- **Node.js ≥ 20.6**（需要 `--env-file`，`node -v` 检查）
- 一个**飞书企业/团队**（个人版飞书也行）——你要能进 [飞书开放平台](https://open.feishu.cn/) 建应用

### 第 1 步：克隆并安装 lark-cli

```bash
git clone https://github.com/<你的用户名>/ai-news-feishu-push.git
cd ai-news-feishu-push

# 飞书官方 CLI，用来发消息
npm install -g @larksuite/cli
```

### 第 2 步：创建飞书机器人应用

1. 打开 [飞书开放平台 → 开发者后台](https://open.feishu.cn/app)，点**创建企业自建应用**，填名称（如 `AI新闻推送`）。
2. 进入应用 → **凭证与基础信息**，记下 **App ID** 和 **App Secret**。
3. 进入 **权限管理**，开通以下权限（机器人发私聊消息需要）：
   - `im:message`（获取与发送单聊、群组消息）
   - `im:message:send_as_bot`（以应用的身份发消息）
   - `contact:user.base:readonly`（仅当你要推给别人、需搜索对方 open_id 时才需要）
4. 进入 **应用功能 → 机器人**，开启「机器人」能力。
5. 进入 **版本管理与发布**，创建版本并**发布**（企业内自建应用一般是管理员自动/手动通过）。发布后权限才生效。
6. **重要**：让接收消息的人（也就是你自己）在飞书里跟这个机器人**发一条消息**，或把机器人加为联系人——否则机器人无法主动给 ta 发私聊（飞书的反骚扰限制）。

### 第 3 步：登录 lark-cli 并拿到你的 open_id

```bash
# 用第 2 步的 App ID / App Secret 初始化（secret 走 stdin，不留在命令历史里）
lark-cli config init
# 按提示输入 App ID，粘贴 App Secret，brand 选 feishu

# 自检：连通性 / 凭证是否 OK
lark-cli doctor

# 用你自己的飞书账号做一次 OAuth 登录（Device Flow：终端给出链接+码，
# 在浏览器里确认授权即可）
lark-cli auth login

# 登录后，直接读出你自己的 open_id
lark-cli auth status
```

`auth status` 的输出里 `userOpenId` 那一行，形如 `ou_xxxxxxxxxxxxxxxx`，
就是要填进 `.env` 的 **open_id**：

```json
{
  "appId": "cli_xxxxxxxx",
  "userName": "你的名字",
  "userOpenId": "ou_xxxxxxxxxxxxxxxx"   ← 复制这个
}
```

> 想推给别人（不是自己）：让对方也跟机器人发过消息，再用
> `lark-cli contact +search-user --as user --query "对方名字"` 查 ta 的 open_id。

### 第 4 步：配置 .env 并试跑

```bash
cp .env.example .env
# 编辑 .env，把 FEISHU_USER_OPEN_ID 填成第 3 步拿到的 ou_xxx
```

先**不推送**预览效果：

```bash
npm run dry      # 等价于 node --env-file=.env push-ai-news.mjs --dry-run
```

终端能看到排好版的 markdown 就说明抓取正常。然后真正推一条到飞书：

```bash
npm start        # 等价于 node --env-file=.env push-ai-news.mjs
```

飞书里收到机器人私聊 = 成功 ✅

### 第 5 步：设置定时（每天 9:00 / 21:00 各一次）

#### （A）macOS — launchd

```bash
# 1) 用模板生成你的 plist（自动替换路径占位符）
sed -e "s#__NODE_BIN__#$(command -v node)#g" \
    -e "s#__REPO_DIR__#$(pwd)#g" \
    -e "s#__HOME__#$HOME#g" \
    deploy/com.example.ai-news-feishu-push.plist \
    > ~/Library/LaunchAgents/com.example.ai-news-feishu-push.plist

# 2) 加载
launchctl load ~/Library/LaunchAgents/com.example.ai-news-feishu-push.plist

# 3) 立刻手动触发一次验证
launchctl start com.example.ai-news-feishu-push
tail -f launchd.err.log     # 看日志
```

改时间：编辑 plist 里的 `StartCalendarInterval`，然后 `launchctl unload` 再 `load`。

#### （B）Linux / 服务器 — cron

```bash
crontab -e
# 加两行（每天 9:00 和 21:00）：
0 9  * * * cd /path/to/ai-news-feishu-push && /usr/bin/node --env-file=.env push-ai-news.mjs >> push.log 2>&1
0 21 * * * cd /path/to/ai-news-feishu-push && /usr/bin/node --env-file=.env push-ai-news.mjs >> push.log 2>&1
```

---

## 数据源 2（可选）：接入 follow-builders

想让简报里也包含 X / 播客的 builder 动态，安装
[follow-builders](https://github.com/zarazhangrui/follow-builders)，然后在 `.env` 里指向它的 `scripts` 目录：

```bash
FOLLOW_BUILDERS_SCRIPTS=/绝对路径/follow-builders/scripts
```

不配置则只推 aihot 一个源，脚本会自动跳过这一段，不报错。

---

## 配置项一览（.env）

| 变量 | 必需 | 说明 |
|---|---|---|
| `FEISHU_USER_OPEN_ID` | ✅ | 收件人 open_id，`ou_` 开头 |
| `LARK_CLI` | ⬜ | lark-cli 路径，默认从 PATH 找 |
| `FOLLOW_BUILDERS_SCRIPTS` | ⬜ | follow-builders 的 scripts 目录，不填则只推 aihot |

运行期还认两个环境变量：
- `SLOT="上午"` —— 覆盖简报标题里的时段（默认按当前小时判断「上午/晚间」）
- `--dry-run` —— 命令行参数，只打印不推送

## 常见问题

- **机器人发不出消息 / 报权限错误**：检查第 2 步权限是否开全并**重新发布版本**；确认你跟机器人发过消息。
- **launchd 不触发 / 找不到 node**：launchd 不继承登录 shell 的 PATH，plist 里已写死常见 PATH，必要时把 `LARK_CLI` 设成绝对路径写进 `.env`。
- **简报是空的**：两个源近 24h 都没新内容时会跳过推送（属正常）；想强行看效果用 `npm run dry`。

## License

MIT。数据源 aihot、follow-builders 分别归各自作者所有，本项目不主张其内容版权。
