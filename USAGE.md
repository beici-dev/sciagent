# 怎么用

三条路：浏览器、命令行、把它当库调用。全部不需要联网，除了 `claude-cli`。

---

## 一、浏览器（最直观）

```
cd D:\sciagent
node daemon\server.mjs
```

然后打开 **http://127.0.0.1:7788/**

页面上：

| 区域 | 做什么 |
|---|---|
| 左上 Workspace | 填目录路径，点 Survey，列出文件并标出每个的格式 |
| 右上 Task | 选 provider，写任务，点 Run，模型返回结果 |
| 右下 Terminal | 输入命令回车，是真的 shell 会话 |

**provider 选 `echo`** 不花钱，用来确认流程通；选 `claude-cli` 才会真的调模型。

---

## 二、命令行

### 看一个目录里有什么科学文件

```
node agent\run.mjs --dir D:\your\data --provider echo "列出这些文件"
```

### 只打印会送给模型的提示（不调用模型）

```
node agent\run.mjs --dir D:\your\data "分析一下" --dry-run
```

**先看这个再花钱。** 它告诉你模型能看到什么。

### 让真模型回答

```
node agent\run.mjs --dir D:\your\data --provider claude-cli "哪个计算收敛了？"
```

### 输出成 JSON（接管道用）

```
node agent\run.mjs --dir . --provider echo "x" --json
```

---

## 三、单独用格式解析

```js
import { parseAuto, summary } from './formats/index.mjs';

const r = parseAuto('water.log');
// r.kind === 'gaussian'
// r.data.energies        [-76.4089, -76.4197]
// r.data.geometries      [[{atomicNumber:8,x,y,z}, ...]]
// r.data.normalTermination  true

console.log(summary('water.log'));
// { kind:'gaussian', energies:2, geometries:1, lastEnergy:-76.4197, normal:true }
```

支持的格式：**Gaussian**（.log/.out）、**LAMMPS**（data / thermo）、**KML**、**CIF**。
认不出就返回 `null`，不瞎猜。

---

## 四、用守护进程（自动化）

```js
import { DaemonClient } from './daemon/client.mjs';

const c = new DaemonClient('ws://127.0.0.1:7788');
await c.connect();

// 跑一条命令
const r = await c.request('exec', { argv: ['python', '-c', 'print(1+1)'] });
console.log(r.stdout);          // "2\n"

// 读文件
await c.request('fs.write', { path: 'note.txt', data: 'hello' });
const f = await c.request('fs.read', { path: 'note.txt' });

// 起一个交互会话
await c.request('spawn', { id: 'sh', argv: ['powershell'] });
c.on('output', (m) => process.stdout.write(m.data));
c.ws.send(JSON.stringify({ t:'input', rid:'i1', id:'sh', data:'ls\r\n' }));
```

先把服务起起来：`node daemon\server.mjs`

---

## 五、软件目录

```
node catalog\build.mjs
```

会去 PyPI 重新拉一遍 220 个包的**最新版本和简介**，写进 `catalog\catalog.json`。

生成的目录在 `catalog/catalog.json`，结构：

```json
{ "domains": { "geo": [ { "name":"obspy", "version":"1.x", "summary":"..." } ] } }
```

要在自己的代码里用，直接读这个 JSON。**版本是拉取时刻的真实版本，不会过时。**

---

## 六、配置（环境变量）

| 变量 | 默认 | 作用 |
|---|---|---|
| `SCIAGENT_PORT` | 7788 | 端口。设 `0` 用随机端口 |
| `SCIAGENT_HOST` | 127.0.0.1 | 绑定地址 |
| `SCIAGENT_ROOT` | 当前目录 | **工作区根**。所有文件操作被限制在这里面 |
| `SCIAGENT_TOKEN` | 无 | 设了就要求认证（`?token=xxx` 或 `Authorization: Bearer`） |

**`SCIAGENT_ROOT` 是安全边界。** 路径跑出去会被拒绝，测试里专门验过。

---

## 七、常见问题

**端口被占**
```
SCIAGENT_PORT=0 node daemon\server.mjs      # 随机端口，日志里会打印实际端口
```

**终端中文乱码**：Windows 的 OEM 代码页问题。在会话里先敲 `chcp 65001`。

**`claude-cli` 没反应**：先单独验一下 CLI 本身
```
cmd /c "D:\tools\npm\claude.cmd" --version
```

**想看模型到底收到了什么**
加 `--dry-run`，或调 `/api/run` 后读返回里的 `prompt` 字段。

---

## 八、跑测试

```
cd D:\sciagent
npm test
```

32 个测试，覆盖协议、格式、桥接、HTTP。全部离线，不需要模型。

---

## 最小心智模型

```
daemon  管"在哪执行"      —— 终端、文件
formats 管"这是什么"      —— 认得出来才能交给模型
catalog 管"能用什么工具"  —— 220 个包
agent   管"问谁、怎么问"  —— 把摘要而不是文件本身放进提示
web     是上面四样的一个前端
```

**核心设计决定：交给模型的是摘要，不是文件。** 一个 400 MB 的 Gaussian 存档塞不进上下文，它的能量、几何和收敛标志可以。