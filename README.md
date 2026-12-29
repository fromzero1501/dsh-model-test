# dsh-model-test

DSH 桌面端插件：在左侧栏提供「模型检测」独立页面，内嵌 [AIAPIPK 中转站检测工具](https://www.aiapipk.com/detect/)，并把手头的本机 DSH 模型直接填入网站的检测栏，检测完成后自动把结果按时间、模型存档，供以后对比。

## 功能

- 左侧栏「模型检测」入口，主区域原样加载 `https://www.aiapipk.com/detect/`（使用 DSH 桌面端原生内嵌浏览器，不受网站 `X-Frame-Options` 限制）。
- 顶部下拉框列出本机 DSH 已配置的供应商与模型；选中后自动把该模型的接口地址、API 密钥和模型名写入网站的检测栏。
- 网站里的检测完成后自动存档到 `$DSH_HOME/model-test/archives/<jobId>.json`（本机 `DSH_HOME` 为 `C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness`）；未设置 `DSH_HOME` 时回退 `~/.dsh/model-test/archives/`。
- 存档同时保存网站当时渲染出的**结果面板 HTML 与样式表**（`styled` 字段）。打开存档默认用「官网样式」原样展示，也可切换到「结构化数据」看结论、指标、各模块原始结果和完整 JSON；可勾选两条记录并排对比。
- 页面保留策略：切走即释放内嵌页面，检测结束后也释放，不在后台长期占用内存。网站自己的「本浏览器最近检测记录」保存在它的 localStorage 键 `aiapipk_model_detect_history_v1`，插件会在页面释放前把这一项镜像到 `$DSH_HOME/model-test/site-history.json`，下次打开或 DSH 重启后自动恢复（恢复时会重载一次页面）。只有在检测进行中切走时，页面才隐藏保留到任务结束、自动存档后再释放。

## 安装

前置：DSH 桌面端（需要自带浏览器桥的版本；本插件在 `0.4.0-rc.1` 上开发并测试）。仅支持桌面端，网页端没有内嵌浏览器桥。

1. 把本仓库放到本机任意目录（目录内有 `package.json`）。
2. 打开 DSH 桌面端「插件」页，点「添加插件」。
3. 在「包名或地址」中填入本地插件目录的**绝对路径**，例如 `D:\500 工作\DSH\dsh-model-test`。
   - 不要填到「自定义地址」里，那个输入框只接受 `http://` / `https://` 开头的 npm 源地址。
   - 不要加引号，也不需要 `link:` 前缀。
4. 点「安装」。插件没有第三方依赖和构建步骤，安装后热加载即可使用；如果宿主提示需要重启，重启 DSH 桌面端。

卸载：在 DSH 插件页停用或移除本插件即可；已保存的检测存档不会被删除。

## 使用

1. 点左侧栏「模型检测」。
2. 在顶部下拉框选择「供应商 / 模型」（例如 `a6api-dsh` 下的 `deepseek-v4.1-flash-1017`）。
3. 检测栏的「接口地址」「临时 API Key」「检测模型名称」会自动填好；确认无误后在网站里点「开始全面检测」。
4. 检测运行期间，顶部状态会显示进度；完成后自动存档并提示。切换到聊天或其他页面时页面会被释放并保留网站最近记录的本机镜像；检测进行中切走则后台保留到结束、存档后自动释放。
5. 点「历史存档」查看记录；如果该次检测带有官网样式快照，详情默认显示与网站一致的报告界面，也可以切到结构化数据或返回列表勾选两条对比。

## 数据与安全

- API 密钥来自本机 DSH 的供应商配置与凭据存储（`ctx.credentials.resolve(apiKeyEnv)`），不会写进插件代码、日志或存档。
- 选择模型时，宿主端把该模型的地址与密钥返回给渲染层，并直接写入网站检测栏；不经过第三方服务器，也不落盘。
- 存档写入前会递归移除 `apiKey`、`authorization`、`accessToken`、`refreshToken`、`x-api-key`、`x-detect-token`、`secret`、`password` 等敏感字段；网站返回的原始快照中本来也不包含密钥。
- 宿主端路由 `/api/dsh-model-test/*` 与 DSH 主机同源，并校验 DSH 连接鉴权、同源及回环地址；只返回 `GET /dsh-model-test/health` 作为无敏感信息的健康探针（仍受 DSH 全局鉴权约束）。
- 存档与 `site-history.json` 都只在本机磁盘保存，不会自动上传或同步。`site-history.json` 是检测站自己 localStorage 记录的本地镜像，可能含它用于重新打开记录的 job `accessToken`（网站原本就将其存在本机浏览器里），仅放在插件私有数据目录，不写入存档、日志或仓库。
- 网站里清空最近记录后，空列表会同步回本机镜像，下次打开不会把已清空的记录重新恢复出来。
- 官网样式快照来自检测站自身的结果 DOM 与样式表，不包含 API Key 或 `accessToken`；渲染存档时放进禁用脚本的沙箱 iframe，并加内容安全策略，样式里若含脚本或 `</style>` 会被清理/转义。

## 已知边界

- 网站改版（DOM 选择器、检测接口、结果面板结构或任务状态字段变化）可能导致自动填充、自动存档或官网样式捕获失效，需要更新 `client.js` 里的 `dmtFillForm` / `dmtInstallHook` / `dmtCaptureReport`。
- 自动填充依赖网站现有的三个输入控件：`#detect-address`、`input[aria-label="临时 API Key"]`、`#detect-model-input`。
- 切走会释放内嵌页面，只有检测进行中才在后台保留到检测结束并自动存档；重新进入会重新加载检测页并从本机镜像恢复网站最近记录。镜像只覆盖检测站的最近记录键，不含网站其他 localStorage 项（例如管理台登录 token）；首次恢复需要一次页面重载。
- 官网样式捕获的是结果面板渲染瞬间的静态 DOM + CSS，不含交互脚本；检测站在那之后改版不会回改已有存档的样式。
- 复用 DSH 桌面端内部浏览器桥（`globalThis.dshDesktop.browser`）；宿主升级若改变该协议，需要适配。

## 开发与测试

```bash
node --test --test-isolation=none test/host.test.mjs test/client.test.mjs
```

真实链路测试（只在本机运行；会真实消耗所填模型的额度）：

```bash
node test/e2e-live.mjs --live --data-dir <存档目录>
```

`e2e-live.mjs` 使用 DSH profile 中已安装的 `playwright-core` 与本机 Edge 打开真实检测页，执行本插件实际导出的页面注入函数（表单填充、网络事件钩子、官网样式捕获），发起真实检测并用宿主端相同的 `createArchiveStore` 保存存档；它还会用存档里的 `styled` HTML/CSS 离线渲染新页面，校验检测站样式确实生效且脚本被禁用。默认读取 DSH 桌面端凭据文件中的 `A6API_DSH_API_KEY`，不会打印或写入密钥。

## 目录

- `index.js`：宿主端（模型/凭据解析、存档读写、带鉴权的路由注册）。
- `client.js`：客户端（左侧栏入口、主面板 UI、内嵌浏览器控制器（切走释放、检测中后台保留、网站最近记录备份与恢复）、注入钩子、自动填充、官网样式捕获、存档对比界面）。
- `test/`：离线单测与真实链路测试脚本。
