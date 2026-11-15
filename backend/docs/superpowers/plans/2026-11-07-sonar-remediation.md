# Sonar 问题核实与修复

用户授权直接操作IDEA，核实并修复本项目Sonar问题。IDEA SonarQube for
IDE完整报告为68文件170条；来源为实际UI可访问树，规则/原行号清单保存在本计划隔离工作目录，不以猜测的规则清单代替扫描。

## 边界

- 基线bfcb78f及其后未提交的虚拟线程实现/规范/验证文件均保留，不重置、不提交、不推送。
- 按receiving-code-review逐条核实，使用dispatching-parallel-agents按不重叠文件分工；行为修复先补能复现问题的测试。格式和低影响语法调整不制造镜像单测。
- 复用既有功能测试，保持模块公开契约、正文null/缺失语义、租约、CAS、资源归属和事务原子性。只为减少Sonar计数而替换null为空Map或拆碎完整测试不可接受。
- 不关闭规则、不全局降低门槛、不添加大面积抑制。安全热点按现有20MiB附件契约和实际防护核实，不机械降到8MiB。
- 子任务不自行运行共享Maven或IDEA；先写回归测试再申请root统一RED验证，完成修改后由root统一构建/验证并在IDEA重新扫描。可独立运行Python测试，但不启动已有开发栈或读取真实凭据。

## 文件归属与任务

1. 博客：blog全部（PublicMedia除外）。优先事务自调用和正则；其余该模块Sonar问题按语义修复。
2. 收集：capture全部（含WebPageFetcher/WebTransport的数组值语义与异常接口）。保留虚拟轮询改动、有界平台DNS池、网络策略和总deadline；处理复杂流程及语法建议。
3. 资源/正文：asset全部、PublicMedia字节记录、AssetImageAttributes、TiptapNodes、NativeMarkdownExport及直接对应测试。核实数组值语义和nullable
   attrs契约。
4. root：backend-app、identity、knowledge的TagMapper/importexport、scripts及文档/IDEA/最终验收；不改前三项归属文件。

## 验证与交付

- [x] 保存本轮起始快照及170问题清单。
- [x] 各组修复/保留项给出技术依据，root统一测试并复核边界。
- [x] 用户完成IDEA全项目重扫，已读取15:30报告44条：非Agent29条均有保留依据；新增Agent15条按用户要求排除。
- [x] Maven快速检查、Python、相关真实Testcontainers与实际客户端验证；同步准确报告，交付未提交改动。
