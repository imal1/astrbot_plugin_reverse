<img src="logo.png" width="96" height="96" align="right" alt="反差 · 鲸鱼娘">

# 反差 · Reverse

一个 [AstrBot](https://github.com/AstrBotDevs/AstrBot) 插件，目标是让同一个角色在不同私聊和群聊中呈现不同性格，保留原有的关系和记忆权限。

**0.1.0 开发预览** 仅提供只读场景检查。人格绑定、融合、养成和记忆联动仍在原型阶段，尚未上架插件市场。

## 试用

1. 在 AstrBot 4.30.4 的测试实例中，将本仓库放入 `data/plugins/astrbot_plugin_reverse`，然后重载插件。无需额外 Python 依赖。
2. 使用管理员账号发送 `/reverse`。私聊会显示当前原生人格，群聊只返回场景和绑定状态。

此版本不写入会话、人格或记忆，不调用模型。卸载时移除插件即可。

## 设计

- [术语表](GLOSSARY.md) · 人格决定如何表达，关系描述彼此的经历。
- [场景与管理](docs/场景与管理.md) · 指定私聊、整群及平台规则。
- [反差养成](docs/反差养成.md) · 档位、习惯值、共同进度与完成条件。
- [设计决策](docs/adr/) · 记忆身份、对话示例和人格融合。
- [原型验证](docs/原型验证.md) · 待验证的问题和验收方法。

插件目录和元数据遵循 [AstrBot 开发指南](https://docs.astrbot.app/dev/star/plugin-new.html)，参考 [Soulter/helloworld](https://github.com/Soulter/helloworld)。
