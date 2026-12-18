# 参与反差

欢迎分享角色设定、补充使用说明、报告问题或提交代码。请用虚构的对话和账号举例，并先搜索已有讨论或工单。

| 想做什么 | 去哪里 |
| --- | --- |
| 请教配置、分享用法 | [Discussions](https://github.com/imal1/astrbot_plugin_reverse/discussions) |
| 反馈故障、提出功能建议 | [GitHub Issues](https://github.com/imal1/astrbot_plugin_reverse/issues/new/choose) |
| 报告越权、数据泄露等安全问题 | [私密报告](https://github.com/imal1/astrbot_plugin_reverse/security/advisories/new) |

## 提交改动

1. 修改行为前，先在 Issue 中说明使用场景和期望效果。可参考[术语表](GLOSSARY.md)与[设计决策](docs/adr/)。简单的文档勘误可直接发 PR。
2. 从最新的 `main` 新建分支。外部贡献者请先 Fork。一次 PR 聚焦一个问题，修复缺陷时补充能复现它的测试。
3. 运行相关检查。改动管理页时，请把重新构建的 `views/reverse/index.html` 一起提交，保证用户安装后能直接打开。
4. 向 `main` 发起 PR，关联 Issue，说明改动、验证结果和未覆盖的场景。页面改动请附脱敏的桌面和手机截图。合并前需要通过 Python 与 Dashboard 检查并解决评审对话。

请勿提交密钥、真实的账号与群号、日志、聊天记录、插件数据库或其他个人数据。沿用第三方代码或素材时，请注明来源，附上相应许可并标明改动。

## 本地验证

后端测试使用模拟宿主，不需要账号和模型密钥。可在仓库根目录使用 [uv](https://docs.astral.sh/uv/) 运行与 CI 一致的检查。

```bash
uv run --no-project --python 3.13 --with pytest==9.2.0 --with pytest-asyncio==1.5.0 python -m pytest -q
uvx ruff@0.17.7 check main.py reverse tests
uvx ruff@0.17.7 format --check main.py reverse tests
```

管理页使用 Node.js 24 和 Bun 1.4.5。`bun run build` 会先执行 TypeScript 类型检查，再构建单文件页面。

```bash
cd frontend
bun install --frozen-lockfile
bun run test
bun run build
```

实际联调时，请将仓库放到隔离的 AstrBot 实例的 `data/plugins/astrbot_plugin_reverse`，在管理面板中重载并打开「反差」。管理页依赖宿主提供的接口。仅在本地打开 HTML 文件无法连接插件。用虚构数据检查绑定与未绑定的对话，区分模拟结果、宿主联调和真实平台投递。

## 维护约定

需求和开发任务记录在 GitHub Issues。维护者按[五种分诊状态](docs/agents/triage-labels.md)处理新工单。PR 用于交付改动，评审意见在对应的 PR 下解决。

项目原创代码采用 [GNU AGPL v3.0](LICENSE)（`AGPL-3.0-only`）。提交贡献前，请确认你有权按该许可提供相关内容。[第三方组件](THIRD_PARTY_NOTICES.txt)沿用各自的许可。
