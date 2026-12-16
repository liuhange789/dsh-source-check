# 出处体检（Source Check）— 每条引用都打开看，撑不撑得住

一段语气自信、末尾挂个链接的文字，造假成本最低，转发代价最高。出处体检会把回答里的每条引用真的打开，把它和引用它的那句话逐条比对，给出等级：支持、部分支持、不支持、死链、打不开。句子里的数字会与原文逐字比对。

## 安装

```bash
dsh plugin --profile web add dsh-source-check
```

装好之后直接用一句话问，或者敲斜杠命令：

- `/src-check`  在命令行里检查引用
- 或者直接说需求，让模型调用工具

## 它给你什么

- 每条引用五个等级，并附页面标题、原句、命中的词和 HTTP 状态。
- 数字比对专抓那种"链接是真的、数字是错的"段落。
- `offline` 模式只提取和列出引用，不打开任何链接。
- 每个链接只请求一次，不爬站、不要账号。

## 模型可调用的工具

| 工具 | 作用 | 风险 |
| --- | --- | --- |
| `source_check` | 打开并评级文本中的每条引用 | R0 read-only |
| `source_check_docs` | 对本地文件里的说法做同样的事 | R0 read-only |

## 你可以敲的命令

| 命令 | 作用 |
| --- | --- |
| `/src-check` | 在命令行里检查引用 |

## 实际输出长这样

```text
1 citation(s): 1 supported, 0 partial, 0 unsupported, 0 dead, 0 unreachable.

| grade | host | claim made next to it |
| --- | --- | --- |
| SUPPORTED | nodejs.org | Node.js 24 became the active LTS line in October 2025 per . |

Per citation:

SUPPORTED https://nodejs.org/en/about/previous-releases
  page: Node.js — Node.js Releases
  claim terms found in the page: 3/5 (60%)
  found: node, active, line
  status: HTTP 200
```

## 兼容性

- `dsh` >= 0.2.2-rc.5 < 0.3.0，实测版本 0.2.2-rc.5；Node >= 20。
- 以 DSH bundle 形式发布（`dsh.bundle.patch` + `cordis.patch.yml`），`--dump-config` 里能看到 `# == dsh-source-check` 这一层。
- MIT。不要账号、不发遥测、没有后端、也不要求自己的 API key：用 DSH 已配好的模型。

## 安全与数据

只打开你要求检查的链接，每个一次。不会发送任何关于你的信息：不用 cookie、不要账号。

## 限制

它给的是证据，不是判决：词语重合度只是启发式，最差的两三行仍要自己看。需要登录的页面会被报成打不开，而不是被下结论。

---

[English README](./README.md) · 其他插件：[dsh-doctor](../dsh-doctor) 等本套十件
