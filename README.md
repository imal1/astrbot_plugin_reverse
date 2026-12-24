<p align="center">
  <picture>
    <source media="(max-width: 640px)" srcset="docs/images/cover-mobile.png">
    <img src="docs/images/cover.png" width="100%" alt="反差 Reverse · 群里一本正经，私聊有点犯规。问「下雨了，今晚还看星星吗？」群聊版回答「今晚取消，周六八点原地集合。」私聊版回答「星星改天看。今晚想看你脸红。」">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/imal1/astrbot_plugin_reverse/releases/latest"><img alt="最新版本" src="https://img.shields.io/github/v/release/imal1/astrbot_plugin_reverse?label=Reverse&amp;color=425fba"></a>
  <a href="https://github.com/AstrBotDevs/AstrBot"><img alt="需要 AstrBot 4.30.4 至 5.0 之前的版本" src="https://img.shields.io/badge/AstrBot-%3E%3D4.30.4%2C%20%3C5-158579"></a>
  <a href="https://github.com/imal1/astrbot_plugin_reverse/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/imal1/astrbot_plugin_reverse/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-7357b8"></a>
</p>

<p align="center">
  <a href="#安装"><strong>安装插件</strong></a>　·　<a href="#试用反差人格">导入示例</a>　·　<a href="#从高冷到偏心">反差养成</a>　·　<a href="#管理员指令">管理员指令</a>　·　<a href="#费用与隐私">费用与隐私</a>
</p>

**反差（Reverse）** 是 [AstrBot](https://github.com/AstrBotDevs/AstrBot) 的场景人格插件。同一个角色，群里是冷静的领队，私聊时却只对你偏心。**切换反差人格，同一段对话仍沿用同一份记忆。**

- **按对话选角色**　私聊按人绑定，群聊按整群绑定。同一个人从群聊转到私聊，可以遇见角色的另一面。
- **按档案选模型**　可以只给私聊版指定一个聊天模型，让群聊版继续沿用通用设置。
- **先试聊，再上线**　在管理页切换六个档位，查看本次设定和原文。试聊不会写入正式记忆，也不会改变养成进度。
- **共享养成进度，保留记忆权限**　切换语气时不改人格 ID 和会话 ID。使用同一档案的对话共享养成进度，私聊记忆不会因此出现在群里。

![反差人格的群聊版和私聊版参考同一个基础人格，分别绑定群聊和私聊。](docs/images/roles.png)

### 有了独立人格，还需要反差吗？

只想按会话选人格，用 [AstrBot 自带的会话设置](https://docs.astrbot.app/use/custom-rules.html)就够了。反差让同一个角色**越聊越偏心，依然记得你们的过去**。它还兼容记忆插件[「我会牢牢记住你」](https://github.com/menglimi/astrbot_plugin_memory_companion)，可用已授权的记忆辅助养成。

<p align="center">
  <img src="docs/images/persona-choice.svg" width="620" alt="独立人格按会话选择领队或朋友。反差人格让同一位领队从克制到偏心，沿用原会话的同一份记忆。">
</p>

## 安装

准备好 **AstrBot `>=4.30.4,<5`** 和可用的聊天模型。安装包已包含管理页，无需安装额外 Python 依赖或自行编译前端。

在 AstrBot 插件市场搜索 [反差](https://cloud.astrbot.app/plugin/imal1/astrbot_plugin_reverse)，确认作者为 `imal1` 后安装。也可以在管理面板打开 **插件 → 已安装 → 安装插件（＋）→ 从链接安装**，粘贴仓库地址。

```text
https://github.com/imal1/astrbot_plugin_reverse
```

离线安装时，在 [Releases](https://github.com/imal1/astrbot_plugin_reverse/releases/latest) 下载 `astrbot_plugin_reverse-版本号.zip`，选择「从文件安装」。升级前请备份插件数据目录中的 `reverse.sqlite3`。

## 试用反差人格

试着在群里和私聊里问同一位观星领队「下雨了，今晚还看星星吗？」

| 反差人格 | 示例回复 | 示例档案 |
| --- | --- | --- |
| 群聊版 | 今晚取消，周六八点原地集合。 | [群聊版 JSON](https://raw.githubusercontent.com/imal1/astrbot_plugin_reverse/main/docs/examples/persona-group.json) |
| 私聊版 | 星星改天看。今晚想看你脸红。 | [私聊版 JSON](https://raw.githubusercontent.com/imal1/astrbot_plugin_reverse/main/docs/examples/persona-private.json) |

> **你**　那你怎么不在群里说？<br>
> **私聊版**　怕他们起哄，更怕你不当真。

1. **导入档案**　把上面的两个链接分别另存为 `.json` 文件。用 Dashboard 管理员账号打开「反差 → 角色档案 → 导入档案」。每次选择一个文件，核对内容，点「导入为新档案」。也可以直接「新建角色档案」，只填档案名和反差设定。
2. **试聊**　首次导入可保留「不使用基础人格」，直接体验两份设定。打开档案，点「试聊」，问同一个问题。图中的台词和进度是演示数据，实际回复由你的模型生成。
3. **选对话**　在「对话绑定」点「给私聊选角色」或「给群聊选角色」。选好档案和机器人，填写用户或群 ID，点「预览变更」，核对后「确认绑定」。下一条消息起生效。

**导入后不会自动绑定或开启养成。** 私聊、群聊分别匹配，依次查找单独绑定、当前平台默认角色、所有平台默认角色。都没有命中时，继续使用 AstrBot 原有设置。

<details>
<summary><strong>查看试聊窗口和示例档案原文</strong></summary>

![在试聊窗口比较语气，可以随时查看本次设定和原文](docs/images/trial.png)

[查看群聊版原文](docs/examples/persona-group.json) · [查看私聊版原文](docs/examples/persona-private.json)

</details>

## 给角色档案选模型

在「反差 → 角色档案」新建或修改一份档案，在「专用模型」里选择一个已启用的 AstrBot 聊天模型。可以先试聊，满意后再保存。**反差人格推荐使用无审查机制的模型。**

- **沿用通用模型（默认）**　新建、导入和升级前已有的档案都默认沿用原设置。正式聊天跟随 AstrBot 的会话选模，试聊使用默认聊天模型，合成和评估沿用「全局设置 → 通用模型」中的选择。
- **指定专用模型**　这份档案的正式聊天、预览和试聊、人格融合、养成评估及获准的历史评估优先使用它，即使 WebChat 手选了其他模型。其他档案和 AstrBot 的会话默认值保持不变。改回「沿用通用模型」即可恢复原有选模方式。

正式聊天需要使用 AstrBot 原生 Agent。专用模型停用、删除或请求失败时，反差会停止本轮回复，不会改用通用模型或备用模型。管理员可在「养成记录 → 运行检查」查看受影响的档案，恢复模型或重新选择。需要私信提醒时，在「全局设置」打开「回复失败时私信管理员」。

[查看电脑版选模示例](docs/images/model-desktop.png) · [查看手机版选模示例](docs/images/model-mobile.png)

## 从高冷到偏心

想保留角色原来的语气，就在档案里选择 AstrBot 已有的「基础人格」，再写下希望逐渐显露的「反差设定」。名字、身份和始终需要遵守的约定放在「固定设定」里。反差只读引用基础人格，你仍然可以在 AstrBot 中维护它。

| 反差档位 | 你说「我没带伞」时，角色可能这样回 |
| --- | --- |
| 10% · 微弱反差 | 服务台可以借伞，记得登记。 |
| 30% · 较弱反差 | 先在门口等，别淋雨。 |
| 50% · 中等反差 | 我带了伞，顺路送你一程。 |
| 70% · 较强反差 | 站那儿别动，我来接你。 |
| 90% · 强烈反差 | 伞不大，你得靠近一点。 |
| 100% · 完全反差 | 其实我带了两把。另一把，突然不想拿出来了。 |

这些台词用来说明强度。10% 时主要沿用基础人格，默认的 100% 直接使用反差正文。固定设定始终保留，对话示例可跟随反差值、独立选档、只用其中一方或关闭。正文里手写的台词会随正文保留。

**想让角色自己慢慢改变？** 确认档案的专用模型或通用评估模型可用，再打开「反差养成 → 养成规则 → 启用自动养成」并保存。可以把下面的判断标准填进「评估条件」。

> 双方自然接住彼此的玩笑时，提高反差值。对方表示不自在时，降低反差值。只问时间、地点或天气时，保持不变。

在「参与成员」中决定谁能影响养成、每个人占多大权重。想让两个群各自养成，可以复制档案后分开绑定。

<details>
<summary><strong>查看养成曲线，了解习惯值、换档和达标保护</strong></summary>

![养成记录。蓝色实线是当前反差值，绿色虚线是长期习惯值。](docs/images/progress.png)

- **反差值**决定当前表现，**习惯值**反映长期形成的倾向。互动减少时，近期趋势逐渐减弱，反差值趋近习惯值。习惯稳定度越高，习惯越难改变。
- 「手动换档」会同步调整反差值与习惯值，清除趋势并保留习惯稳定度。重置会回到建档时的进度，并遵守当前上下限。
- 开启「达标后防止回落」后，习惯值达到目标时，两项数值都不会自动降低。管理员仍可手动换档。
- 后台约每分钟推进一次时间变化。若保存时进度已变动，可保留草稿，同步后重新预览。到「养成记录 → 每次变化」查看变化原因和明细。

</details>

## 管理员指令

默认沿用 AstrBot 管理员。在「全局设置 → 管理员范围」切换为自定义名单后，只有指定机器人下的名单成员能使用指令和接收报错私信。Dashboard 管理权限保持不变。也可以单独关闭指令。

| 指令 | 用途 |
| --- | --- |
| `/reverse` · `/reverse status` | 查看当前绑定。私聊中用 `status` 查看养成进度。 |
| `/reverse list` | 在私聊中列出档案名称和 ID。 |
| `/reverse bind 档案名或ID` · `/reverse unbind` | 绑定当前对话或解除单独绑定。解绑后仍可能命中默认角色。 |
| `/reverse reset` · `/reverse refresh` | 重置当前档案的共享进度，或重新合成正文。 |
| `/reverse pending` · `/reverse confirm 确认码` · `/reverse cancel` | 查看、确认或取消待办操作。 |

群里只显示场景、绑定状态和私聊提示。**写操作需要同一账号在两分钟内私聊同一机器人确认**。在群里发起后，先私聊发送 `/reverse pending`，按提示核对影响范围再确认。

## 费用与隐私

自动养成、记忆联动和报错私信默认关闭。试聊、正文融合和评估可能产生模型费用。请先用虚构内容试用，发送给模型的内容受所选提供商的数据处理政策约束。

<details>
<summary><strong>哪些操作会调用模型？</strong></summary>

已指定专用模型的档案优先使用该模型。下表中的默认选模方式适用于沿用通用模型的档案。

| 操作 | 发送的内容与调用时机 |
| --- | --- |
| 正式聊天 | 由 AstrBot 生成回复。没有基础人格或反差值为 100% 时，跳过额外的正文融合。 |
| 正文融合 | 低于 100% 且有可用基础人格时，按需发送双方正文、固定设定、反差值和表现目标。融合模型默认跟随聊天模型。 |
| 预览和试聊 | 需要混合时单独合成人格。试聊还会向聊天模型发送预览正文、选中的示例、试聊历史和本轮输入。两者与正式缓存隔离。 |
| 互动评估 | 开启后按场景和发言人累计，默认满 5 轮或空闲 10 分钟后评估。发送双方正文、养成引导、待评估问答和可选的已授权记忆。默认使用决策模型，也可另选聊天模型。 |
| 历史评估 | 管理员建档时主动发起。评估模型根据另行授权的历史材料、双方正文和引导建议初始值，确认后才创建档案。 |

时间变化在本地计算。评估失败时，跳过本批互动对进度的影响。

</details>

<details>
<summary><strong>记忆、分享文件和本地数据如何处理？</strong></summary>

- 开启记忆联动后，反差通过「我会牢牢记住你」（`astrbot_plugin_memory_companion`）的接口只读检索当前对话获准的内容。来源不可用、未授权或召回失败时，只评估当前对话。历史初始化需要额外授权。
- 「评估时参考记忆」只控制养成评估。正式聊天仍可接收记忆插件注入的内容。「我会牢牢记住你」2.6.14 的召回接口不接受模型参数，记忆总结、向量检索与重排由该插件管理。私聊和群聊的总结模型可在该插件的「长期记忆总结」中分别选择。AstrBot 的长对话压缩和其他插件的模型设置也独立生效。
- 召回内容不进入正文融合、试聊或共享缓存。反差不直接读取来源数据库，不改写原始记忆。复制档案保留专用模型。导出的分享文件不包含模型选择，只带手写设定、示例、养成引导、参数与代表档位。分享前请检查手写内容中的隐私。
- 插件数据目录中的 `reverse.sqlite3` 保存设置、档案、绑定、已知场景、养成进度与记录、缓存和去重标识。记录可能含用户与群标识，请保护数据库和备份。待评估问答暂存在内存中，反差不另存完整聊天记录或模型请求与响应。
- 停用后原对话恢复 AstrBot 原有行为，保留进度。重新启用时不补算停用时间，重载后不恢复尚未结算的互动。
- 卸载不会主动删除数据。若要彻底清除，请在卸载前打开「全局设置 → 清空全部数据」，确认范围后输入 `CLEAR_ALL`。这会永久删除反差档案、绑定、进度、记录和缓存，并重置插件设置。

</details>

<details>
<summary><strong>角色没切换、停止回复或合成失败怎么办？</strong></summary>

- **没切换**　检查是否启用反差，再到「对话绑定 → 查看当前角色」核对机器人、私聊或群聊 ID 以及默认规则。
- **停止回复**　若其他插件改写了原人格或示例，导致无法安全识别，反差会停止本次回复。到「养成记录 → 运行检查」查看原因。开启「回复失败时私信管理员」后，仅向匹配的管理员发送脱敏摘要。平台不支持私信时只留本地记录。
- **合成失败**　专用模型合成失败时暂停该档案的回复。通用模型合成失败时优先使用仍有效的缓存，否则使用反差原文。基础人格丢失时也使用反差原文。相关养成暂停，已有进度保留。模型故障会在后台重试。
- **仍在用旧正文**　同档且距离上次成功合成不足 5 个百分点时，可复用有效缓存。跨档、累计达到 5 个百分点或更换专用模型、正文、基础人格时，按需重新合成。升级后也可在「运行检查」手动重新合成。

</details>

## 兼容性与参与

**支持哪些平台？** 反差通过 AstrBot 的标准私聊和群聊事件识别对话，适配器清单见 [metadata.yaml](metadata.yaml)。管理页的「机器人」只列出当前 AstrBot 已加载的实例。各平台能否接收群消息、主动私信管理员，取决于接入方式和机器人权限。

在隔离的 **AstrBot 4.30.4** 中验证了安装、重载、从反差 1.2.0 升级和示例导入导出。已用模拟事件检查清单中各适配器 ID 的对话绑定和人格切换。已在 QQ 私聊验证专用模型选用和记忆注入。其他平台的实际投递、记忆来源的完整访问控制与历史授权仍待验证。

[场景与管理](docs/场景与管理.md) · [养成细节](docs/反差养成.md) · [术语表](GLOSSARY.md) · [设计决策](docs/adr/)

[使用讨论](https://github.com/imal1/astrbot_plugin_reverse/discussions) · [反馈问题](https://github.com/imal1/astrbot_plugin_reverse/issues/new/choose) · [参与贡献](CONTRIBUTING.md) · [私密报告安全问题](https://github.com/imal1/astrbot_plugin_reverse/security/advisories/new)

当前分支的原创代码采用 [MIT 许可证](LICENSE)。历史版本的许可信息请查阅对应的[发布记录和附件](https://github.com/imal1/astrbot_plugin_reverse/releases)。

插件结构参考 [AstrBot 开发指南](https://docs.astrbot.app/dev/star/plugin-new.html) 与 [helloworld](https://github.com/Soulter/helloworld)。试聊界面改编自 [Vercel AI Elements](https://github.com/vercel/ai-elements)，保留 [Apache 2.0 许可](frontend/src/components/ai-elements/LICENSE)。其他组件见[第三方许可声明](THIRD_PARTY_NOTICES.txt)。
