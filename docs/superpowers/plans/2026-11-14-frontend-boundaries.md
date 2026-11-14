# Frontend Boundaries Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. User has authorized three Terra workers and inline integration; no additional approval or commits are required.

**Goal:** 收紧前端 feature 内部组织及跨层依赖，同时保留当前行为与已有修改。

**Architecture:** 功能共置、精简公开入口；应用装配系统事件；外壳公共能力复用。

**Tech Stack:** TypeScript、React、TanStack Router/Query、Tiptap、Vite、Tauri。

**Spec:** ../specs/2026-11-14-frontend-boundaries-design.md

## Global Constraints

- Node >=22.22，使用固定 corepack pnpm。
- 保留未提交工作；只操作本次授权范围，不提交、推送、部署或修改后端。
- 正文样式保留 features/editor/editor-content.css；不改变保存、焦点、输入或鉴权契约。
- 三个工作区域不交叉写入；主代理统一迁移跨区域引用与更新专题文档。

## Review Focus

- 文档载入与切换时工作区宿主、草稿、选区及离开保护保持稳定。
- 原生返回、打开链接、快速收集在路由就绪前后均正确处理。
- 模块移动不能破坏 vi.mock、动态 import、CSS 和 fixture 引用。
- 公共入口不能通过聚合导出新增运行时循环或提前初始化平台会话。
- 移除旧包后，镜像清单、锁文件和各应用构建依赖一致。

## Pre-flight interfaces

- Task 1/2 输出旧→新路径 JSON；Task 4 读取并迁移全仓消费者。
- Task 3 与 Task 4 共享 app/workspace 消费者：迁移前暂停 Task 3 写入，统一迁移后恢复。
- 所有任务共享稳定的行为测试；不得将路径错误当作理由削弱断言。

## Task 1: editor / documents 功能分组

- [x] 读取已有行为测试及当前实现，记录 editor 的 clipboard、menus、toolbars、node-views、selection 与 documents 的 editing、history、references、tags 等归属。
- [x] 仅移动两个 feature 内文件，保留语义，输出路径映射与公开消费入口建议。
- [x] 主代理迁移引用后运行相关 Web 单测和类型检查。

## Task 2: captures / personal-agent 功能分组

- [x] 按 composing、listing、detail、workflow 及 conversation、settings、runtime、approval 等实际职责归组，保留已有 composer/messages/proposals/code 子组。
- [x] 输出路径映射，说明跨 feature 所需入口；不编辑其他区域。
- [x] 主代理迁移引用后验证收集与 Agent 单测。

## Task 3: 外壳、平台与仓库治理

- [x] 先增加平台不反向导入路由、公共外壳动作复用的回归检查，确认当前实现失败。
- [x] 在独占 workspace/platform/app 范围提取公共外壳编排并注册平台应用回调，保留文档保存与宿主。
- [x] 核实并移除未使用 blog-content；补原生路径 PR 检查与基础依赖边界守卫。
- [x] 更新相关测试并证明通过；等待统一引用迁移后完成本区域验证。

## Task 4: 集成与交付

- [x] 合并三组路径映射，精准迁移相对 import、动态 import、mock 与静态资源引用；补充公共入口清单及守卫。
- [x] 更新 architecture、development、testing 专题文档。
- [x] 验证静态依赖、Web 类型、单测、生产构建、相关工具与浏览器 fixture；审查本次差异。
- [x] 交叉复核并修复必要问题，报告当前实测结果和原生／物理输入法限制。

技能更新单独执行：只更新 answer-me-with-html，验证 CLI 版本和原有配置保留。

## 验证记录（2026-11-15）

- 已按快照迁移 106 个文件；原位置没有遗留副本，目标均存在。
- 初轮全仓类型检查 10 个任务、单测 9 个任务、构建 8 个任务通过；最终 Web 210 个测试文件、1461 项通过，Web 类型与构建再次通过。
- 工具测试 52 项、SDK 产物测试 3 项、Chromium/WebKit fixture 40 项通过。
- Lint、格式、TypeScript 弃用扫描和 292 份 Markdown 链接检查通过；292 个 Web 源文件未发现静态运行时循环。
- 独立 Terra 审查指出原生导航丢失与独立外壳快捷键改变抽屉状态；两项均先通过测试复现，再修复并重跑 Web 单测。
- 浏览器复现 WebKit 点击搜索按钮未获得焦点，已显式聚焦触发器；原有焦点、选区、离开保护用例保持断言并通过。
- 源码检查误扫既有 .local 验收缓存，已增加真实 CLI 回归并将该目录排除；未删除已有本地产物。
- answer-me-with-html 已定向更新至 0.5.11，仅更新一个技能。

## 实施选择与限制

- 沿用当前 checkout，以未提交文件快照区分本次增量；保留同一会话和其他工作中的修改。
- 公开入口按模块列出，保留现有合理跨 feature 消费；未用全量 barrel。后续新增跨域入口必须修改清单并经审查。
- 原生 PR 工作流已配置，尚未推送或在 GitHub 执行；本次没有原生真机或物理中文输入法验收。
- 未提交、推送或部署；临时 Vite 服务使用独立 5197 端口，验收后已停止。
