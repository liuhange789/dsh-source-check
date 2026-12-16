# Source Check — open every citation and grade whether it holds

A confident paragraph with a link at the end is the cheapest thing to fake, and the most expensive to forward. Source Check opens every citation in an answer, compares the page with the sentence that cites it, and grades the pair: supported, partial, unsupported, dead or unreachable. Numbers in the claim are compared literally against the page.

## Install

```bash
dsh plugin --profile web add dsh-source-check
```

Then just ask in plain language, or run the slash command:

- `/src-check`  check citations from the command line
- or ask in words and let the model pick the tool

## What it gives you

- Five grades per citation, each with the page title, the claim, the matched terms and the HTTP status.
- Number comparison catches the paragraph that cites a real page with a wrong figure.
- `offline` mode extracts and lists citations without opening anything.
- One request per link, no crawling, no account.

## Tools the model can call

| Tool | What it does | Risk |
| --- | --- | --- |
| `source_check` | open and grade every citation in the text | R0 read-only |
| `source_check_docs` | same, for a local file of claims | R0 read-only |

## Commands you can type

| Command | What it does |
| --- | --- |
| `/src-check` | check citations from the command line |

## What you actually see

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

## Compatibility

- `dsh` >= 0.2.2-rc.5 < 0.3.0, tested on 0.2.2-rc.5. Node >= 20.
- Ships as a DSH bundle (`dsh.bundle.patch` + `cordis.patch.yml`), so `--dump-config` shows a `# == dsh-source-check` layer.
- MIT. No account, no telemetry, no backend, and no API key of its own: it uses the model DSH already has.

## Safety and data

Opens only the URLs you asked it to check, once each. Nothing about you is sent; no cookies, no account.

## Limits

This is evidence, not proof: term overlap is a heuristic, so read the two or three worst rows yourself. Pages behind a login are reported as unreachable rather than judged.

---

[中文说明](./README.zh.md)
