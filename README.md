# Submission Hub

**QiHub Android 原生期刊档案 CRUD（2026-11-19 后续）：** 原站新增 `journal_profiles` 的完整 30 项字段读写适配器。新增、修改、删除都基于原站 Supabase Auth/RLS 与实际数据库行回执；更新和删除附带旧 `updated_at` 精确条件，版本冲突时不得覆盖。包括期刊中英文名、简称、出版社与三个官方入口、ISSN/eISSN、学科范围、收录数据库、分区、IF、开放获取、APC 金额及币种、审稿时长、接受率、风险级别、收藏、选刊标签、外部链接与备注。删除前检查手稿的主期刊和目标期刊引用；如来自投稿历史的自动收录记录，原站后续可能再次建立对应期刊档案。科研组图只在原站网页保留，不单独制作 Android 原生版。尚需 Android 真机验收。

**QiHub Android 原生研究选题 CRUD（2026-11-19）：** 原站新增 `research_topics` 业务操作接口，支持现有 20 个可编辑字段的真实创建、修改、删除；查看复用当前账号的两次完整核验快照。接口仅在 QiHub Android 原生通道存在时暴露，继续使用原站 Supabase 登录会话与 RLS，Android 不获取登录令牌。修改和删除以旧 `updated_at` 为数据库条件；创建、编辑、删除必须收到真实受影响记录才确认成功。存在关联 `manuscript_drafts.topic_id` 的选题拒绝直接删除，防止意外断开手稿关联。科研组图不纳入 Android 原生界面，原站网页版功能保持不变。尚未经过 Android 真机验收，也不代表其他表已完成全部原生功能。

**QiHub Android 原生论文备注 CAS 写回（2026-11-19）：** 已提供仅限单篇论文备注的原站授权条件更新。使用当前登录账号及 Supabase RLS，按原站真实 `papers.updated_at` 精确匹配；只修改 `notes` 和 `updated_at`，由服务器返回实际更新的同账号、同论文及新版本才标记成功。版本冲突、账户切换或无返回行一律拒绝，不覆盖其他终端修改。接口仅在 QiHub Android 回执通道存在时暴露，必须由用户手动确认调用；尚非邮件、附件、投稿状态、所有字段的双向同步，也未通过真实手机验收。

**QiHub Android 原生只读同步（2026-11-19）：** 已新增通过本站登录态和 Supabase RLS 查询的账号业务快照接口。涵盖论文、投稿时间线、期刊档案、研究选题及手稿五类实体，按 ID 分页完整读取，并双次比较防止分页期间编辑/删除造成不完整快照；不能用演示数据替代真实业务。接口仅在 QiHub Android 注入的原生通道存在时暴露，不传递账号密码、OAuth/refresh token，也不执行云端写入。QiHub 客户端负责加密存储及断网浏览。

**QiHub 私有论文附件原始字节（后续增量）：** 只在用户主动请求时，从当前登录账号的真实论文文件清单验证文件引用，复用本站既有的 Cloudflare R2 认证读取/代理回退和旧版 Supabase 私有存储路径取得真实文件，计算 SHA-256 后经原生通道传入 QiHub，由手机二次验证账号、论文关系和原文件哈希，AES-256-GCM 加密归档，用户可以选择另存本机已核验原文件。不传递临时签名 URL、登录/refresh token，不执行任何云端写入或原文件删除。外部 PDF 链接、邮箱附件/正文、原生双向写回与离线冲突合并仍未接通，也尚未经过 Android 真实账号真机验收。

<p align="center">
  <img src="public/logo.svg" alt="Submission Hub Logo" width="104" height="104" />
</p>

<p align="center">
  <img src="public/wordmark.svg" alt="Submission Hub" width="430" />
</p>

<p align="center">
  选题准备 · 期刊决策 · 科研组图 · 投稿跟踪 · 审稿修回 · 成果归档
</p>

<p align="center">
  <a href="https://qi-i.github.io/submission-hub/">🌐 在线使用</a> ·
  <a href="https://github.com/Qi-i/submission-hub/releases/tag/v2.0.1-offline-final">📦 最终离线版</a> ·
  <a href="docs/releases/v2.1.0.md">📋 v2.1.0 更新说明</a> ·
  <a href="https://github.com/Qi-i/submission-hub/issues/new/choose">🐛 问题与建议</a>
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-v2.1.0-8b5cf6?style=for-the-badge" />
  <img alt="React" src="https://img.shields.io/badge/React-18-61dafb?style=for-the-badge&logo=react&logoColor=white" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.x-3178c6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img alt="Supabase" src="https://img.shields.io/badge/Supabase-Online-3ecf8e?style=for-the-badge&logo=supabase&logoColor=white" />
</p>

当前版本：`v2.1.0`

## 项目定位

Submission Hub 是面向科研论文全流程的投稿管理工具，覆盖：

**研究选题 → 论文准备 → 期刊匹配 → 科研组图 → 投稿材料检查 → 正式投稿 → 审稿与修回 → 改投 → 录用与成果归档**

在线版使用 Supabase 进行账户、投稿、期刊、选题、草稿和附件数据同步，并通过 GitHub Pages 持续发布。

一级主菜单保持稳定：

**投稿管理 → 期刊中心 → 邮件聚合 → 投稿准备 → 个人统计 → 后台管理**

`v2.1.0` 起，项目进入在线专用维护阶段。`v2.0.1-offline-final` 已冻结为最后一个单 HTML 离线版本；后续版本仅维护在线版，不再继续构建或更新离线 HTML。

## v2.1.0 重点

### 投稿准备重构

“投稿准备”保留五个业务一级工作区：

**总览 → 论文准备 → 投稿材料 → 期刊匹配 → 投稿前检查**

原有选题、草稿、期刊库和期刊比较能力继续保留，并归入相应业务工作区；**科研组图**作为“投稿准备”标题区的显著二级工具入口，点击后进入同页专业工作区。

### 科研组图

FigMergeStudio 的核心工作流已重构为 Submission Hub 原生 React + TypeScript Figure Composer：

- 导入 PNG、JPG、WEBP、SVG、TIFF 和 PDF；
- 自动网格、4×4 等量化网格、自由拖拽和 A 大图 + B/C 非均匀布局；
- 每张图保留原始尺寸与宽高比，可锁定原比例或自由设置 X / Y / W / H；
- 支持 rowSpan / colSpan、图层顺序、多选、对齐、分布和拖拽吸附参考线；
- 自动子图标签，默认 `(a), (b), (c)` 与 Times New Roman；
- 标签字体、字号、字重、位置、颜色和偏移可调；
- 自由文本与移动；
- 出版尺寸预设以及 mm / cm / inch 与 DPI 换算；
- 导出 PNG、JPG、WEBP、TIFF、PDF 和 SVG，SVG 保持明确的比例语义；
- 组图工程可关联 Manuscript Draft，并同步 `figure_count`；
- 投稿前检查覆盖低分辨率、越界、重叠、非法拉伸和缺少图题/图注等问题；
- 图片本体默认保存在当前浏览器 IndexedDB，不自动上传 Supabase。

科研组图能力基于 MIT 许可的 `eliauk-hcy/figmerge-studio` 工作流重新实现，许可与归属见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

### 在线专用发布链

- 最终离线版本单独冻结，不覆盖既有 `v2.0.0` 标签；
- 移除持续离线构建、离线隔离检查和离线 Release 工作流；
- `npm run verify` 只验证当前在线应用；
- GitHub Release 发布在线构建快照；
- GitHub Pages 部署后必须通过 `build-info.json` 核对线上 SHA，只有 SHA 与合并提交一致才视为上线完成。

完整记录见 [docs/releases/v2.1.0.md](docs/releases/v2.1.0.md)。

## 核心功能

| 模块 | 主要能力 |
|---|---|
| 投稿准备 | 总览、论文准备、科研组图、投稿材料、期刊匹配、投稿前检查 |
| 科研组图 | 非均匀多图排版、原比例/自由尺寸、对齐分布、标签、文本、出版尺寸、预检与多格式导出 |
| 期刊中心 | 双语期刊资料、分区、收录、OA/APC、审稿信息、标签、备注和来源 |
| 期刊比较 | 并列比较质量、费用、速度、OA、收录和风险信息 |
| 投稿管理 | 工作流、看板和按期刊视图；主状态、后台原文、时间线和下一步 |
| 审稿分析 | 中英文状态归一化、返修轮次、阶段耗时、自定义时间线区间 |
| 邮件聚合 | 独立一级菜单；Coremail/QQ/126/自定义公网 IMAP/SMTP、连接测试、云端私有归档、邮件阅读与回复、动态工作台、可编辑的 GLM/兼容 API 智能摘要与标签；Gmail/Outlook OAuth2 待接入 |
| 私有附件 | 私有存储上传、预览、替换、删除及生命周期清理 |
| 成果归档 | DOI、见刊链接、卷期页码、引用格式、检索证明和见刊文件 |
| 账户与同步 | GitHub/邮箱账户、Luminous/Luminous X、亮/暗主题与多设备同步 |
| 数据备份 | 在线数据导入导出，并保持既有历史备份兼容逻辑 |

## 界面

Submission Hub 保留两套使用同一数据与业务逻辑的界面：

- **Luminous**：顶部导航，紧凑横向结构；
- **Luminous X**：固定侧栏，更强调工作流扫描与连续操作。

两套界面的页面语义、主菜单顺序和核心操作保持一致。

### Luminous

![Luminous 投稿管理](docs/screenshots/luminous-dashboard.png)

![Luminous 投稿准备](docs/screenshots/luminous-preparation.png)

### Luminous X

![Luminous X 投稿管理](docs/screenshots/luminous-x-dashboard.png)

![Luminous X 投稿准备](docs/screenshots/luminous-x-preparation.png)

### 暗色与移动端

![Luminous X 暗色模式](docs/screenshots/luminous-x-dark.png)

<p align="center">
  <img src="docs/screenshots/luminous-x-mobile.png" alt="Luminous X 移动端" width="300" />
</p>

> 文档截图由自动视觉测试使用虚构数据生成，不应包含真实姓名、邮箱、论文题名、稿件编号、作者组合或附件内容。

## 使用

1. 打开 <https://qi-i.github.io/submission-hub/>。
2. 使用 GitHub 或邮箱登录。
3. 在投稿准备中管理论文准备、科研组图、投稿材料、期刊匹配和投稿前检查。
4. 点击一级“科研组图”，或投稿准备顶部快捷入口，进入 Figure Composer 专业工作区。
5. 正式投出后将稿件转入投稿管理，并持续维护后台原始状态、时间线、截止日期和附件。
6. 录用后补充 DOI、见刊链接、卷期页码和引用格式并完成成果归档。

## 最终离线版

最终离线版冻结在：[`v2.0.1-offline-final`](https://github.com/Qi-i/submission-hub/releases/tag/v2.0.1-offline-final)。

冻结源码为 `830cd645ee74f33ab41fd28e4bbafcd1fee31841`。Release 中的 `submission-hub-offline.html` 为最终受维护单 HTML，保留 localStorage、本地备份和离线核心工作流；它不会获得 `v2.1.0` 及之后的新功能。

## 邮件聚合（在线 Web）

邮件聚合是与投稿管理、期刊中心并列的**一级菜单**，无需在投稿管理中寻找二级文字入口。账号、加密授权与连接测试均在网页完成，不依赖本地电脑。页宽与其他工作区统一，长篇期刊名支持两行显示及全文悬停提示。

在「邮箱与同步」添加 Coremail（新疆大学学生/教工、中国地质大学北京）、QQ、126 或其他 IMAP/SMTP 账户，可自动获取预设/DNS SRV 候选或手动指定服务器、端口与 SSL/TLS/STARTTLS。只有测试 IMAP 登录成功才启用云端采集。支持私有 EML 备份、正文搜索、SMTP 发信回复；Gmail 与 Outlook 的 OAuth2 客户端授权尚未提供，不能视为已接通。

「自定义与 AI」允许不改代码地添加、编辑、移除邮件快捷分类与多个 OpenAI 兼容模型接口；GLM 免费 Flash 预设支持保存 Key、主动连接测试。分析指令、每日调用上限、费用授权均可在 Web 修改；自动分析默认关闭，仅使用个人主动选择的服务。模型请求可能计费，密钥只保存在 Vault。详见 [云端邮件聚合实施与安全说明](docs/academic-mail-center.md)。

**本次属于现有在线版的持续修复，版本号保持 v2.1.0，不新增 GitHub Release、安装资源或离线构建。**

## AI 与授权业务接口

邮件翻译、分析和账单草稿识别是共享 AI 路由的首批业务场景。模型配置与数据操作授权相互独立，账单识别结果是待核对草稿，不等同财务入账。开发中的共享模型库、任务策略与兼容边界见 [共享 AI 模型库与任务路由](docs/shared-ai-task-routing.md)。

后续将覆盖研究选题、手稿、期刊、投稿时间线、邮件与私有附件等模块的授权检索、辅助编辑和业务提交，并统一 Web、原生客户端与 MCP/REST 的版本检查及提交回执。科研组图的本机项目及派生统计保持原有数据边界。全模块接口尚未开放，详见 [跨应用 AI 与授权数据接口契约](https://github.com/Qi-i/QiHub/blob/a135fdd0a86ad6ab91f75c50330448c6725cde87/docs/ai-integration-contract.md)。

## 本地开发

```bash
npm ci
npm run dev
```

完整验证：

```bash
npm run verify
```

当前 `verify` 包括发布元数据一致性、示例数据隐私、Figure Composer 迁移契约、在线专用维护契约、自动期刊档案、期刊字段与外显规则、附件生命周期、TypeScript 和在线生产构建。

## 在线部署

1. GitHub Actions 在 PR 上执行 Check、Verify Online Build、视觉检查和几何检查。
2. 合并到 `main` 后，Deploy to GitHub Pages 构建并发布在线站点。
3. `v2.1.0` 及后续版本由 Release Online Edition 创建 GitHub Release 和可部署 Web 快照。
4. 发布完成后读取线上 `build-info.json`，确认其中 SHA 与本次 `main` 合并 SHA 完全一致。

## 安全与隐私

- Supabase 密钥只通过部署环境变量和服务端 Secret 配置；
- EasyScholar 等服务密钥不得写入前端、README、测试、日志或示例数据；
- 示例数据与截图必须完全虚构；
- 每次发布必须通过隐私检查；
- Figure Composer 图片本体默认只保存在当前浏览器；PDF/TIFF 兼容组件仅在需要时按需加载。

## License

项目自身许可见仓库中的 License 文件；第三方组件与迁移来源见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。


**邮箱模块维护说明：** 新增 SMTP 独立授权码、保存后自动验证、邮箱同步暂停/恢复、采集失败重试退避与真实状态显示；更换 AI 接口或模型时自动重新授权。查看 [邮件聚合完整说明](docs/academic-mail-center.md)。这些调整不更改当前版本号，也不新增 Release。

**邮件连接与 AI 测试修复（Web 维护）：** 邮箱自定义服务器地址不再因 Edge DNS 解析器不可用而被错误拒绝保存；保存后通过加密连接实际验证。GLM 免费 Flash 可在智谱 BigModel（中国）及 Z.AI（国际）之间选择，也可主动进行官方双平台识别，区分 429 的服务商业务码。邮件操作反馈统一为不随页面滚动消失的悬浮通知；不更改版本号或创建 GitHub Release。


**邮件聚合的多模型路由：** 内置 GLM-4.7-Flash、GLM-4.5-Flash，另可添加多个 OpenAI 兼容模型接口。在「自定义与 AI」中勾选参与路由的模型、调整优先级，按需启用自动故障接力；不开启时保持只用所选模型。免费慢速模式使用独立的模型测速结果，在 20–90 秒的单请求上限内调整等待。每次模型请求占用一次每日调用额度，自动备用仅允许测试成功且明确标记免费的接口。版本号与 Release 不变。


**Outlook OAuth2**：网页支持 Microsoft 设备授权登录、Graph 全文件夹（含垃圾箱）归档原始 EML、云端刷新令牌和 Graph 发信。初次连接需要填写用户注册的免费 Microsoft 公共客户端 ID 并在微软页面批准权限。邮件中心同步采用多彩玻璃卡片、响应式双列、渐变顶部信息区和统一模型模块布局。详情见 [邮件聚合使用说明](docs/academic-mail-center.md)。
**QiHub Android 原生手稿 CRUD 开发分支（2026-11-20）：** 新增对 `manuscript_drafts` 21 项可编辑业务字段的原站写入适配器，保留手稿与研究选题、主/备选期刊、正式投稿论文以及准备清单之间的关系。原站 Supabase 登录及 RLS 校验真实记录归属，修改和删除使用 `updated_at` 版本条件并以服务器返回的实际行确认结果；关联的选题、期刊、论文 ID 必须在当前登录账户中存在。不开发 Android 原生科研组图。此开发分支仍需 TypeScript/Flutter 自动化验证以及 Android 真机端到端验收。