"""Fixed offline corpus. Only user requests and source documents reach the model."""

from dataclasses import dataclass

REPORT_PATH = "outputs/pi-report.md"
SOURCE_URL = (
    "https://github.com/earendil-works/pi/blob/5b9dd6c955b9b2d49e2884aa6cdebc44a42b16e2/"
    "packages/agent/src/agent-loop.ts#L243-L305"
)
# Recreate the navigation problem without copying a private conversation, IDs or article content.
DOCUMENTS = {
    "architecture": ("PiAgent", [
        "# 从哪里入手",
        "这是一份本地源码学习笔记。区分调用者的接入方式与组件的依赖方向。",
        "# 分层与包职责",
        "自底向上，pi-ai 统一各模型提供方的请求和流式响应。",
        "pi-agent-core 在模型接口之上执行 Agent 循环，分派工具并回送结果。",
        "pi-coding-agent 在执行循环之上组织会话、文件工具和命令行交互。",
        "使用时可以只接模型 API、嵌入 Agent 循环，或直接使用编码助手。",
        "# 扩展阅读",
        "界面渲染、遥测和任务持久化是相关话题。下面是测试用的界面排查记录。",
        *[f"终端记录 {i}。检查窗口尺寸、换行、按键事件和渲染延迟。" for i in range(1, 101)],
    ]),
    "telemetry": ("PiAgent Telemetry", ["观测请求耗时和工具执行，单独统计错误。"]),
    "tui": ("PiAgent TUI", ["终端组件处理窗口布局、按键与内容渲染。"]),
    "durable": ("PiAgent Durable", ["专题笔记讨论任务持久化与恢复。"]),
    "source": (
        "PiAgent 源码阅读记录",
        [
            "版本与原文 " + SOURCE_URL,
            "以下是对 agent-loop.ts 第 243–305 行的简化伪代码，省略错误、终止与取消分支。",
            "有工具请求 → executeToolCalls → 记录工具结果 → turn_end。",
            "检查 getSteeringMessages。还有工具轮次或用户补充时，带上结果继续。",
            "外层检查 getFollowUpMessages，追加请求会继续循环。循环退出后发送 agent_end。",
            "异常结束同样可能发送 agent_end，调用方要另外检查成功或错误。",
        ],
    ),
    "a": ("重试策略 A", ["订单服务 v2，生产环境，HTTP 503。首次请求之外最多再试 3 次。"]),
    "b": ("重试策略 B", ["订单服务 v2，生产环境，HTTP 503。首次请求之外最多再试 5 次。"]),
    "note": ("订单通知设计", ["订单提交后发送通知。", "通知采用同步阻塞。", "失败重试以订单号为幂等键。"]),
    "review": ("订单通知设计评审记录", ["评审摘录，保留旧方案。", "通知采用同步阻塞。", "失败重试以事件号为幂等键。"]),
}


@dataclass(frozen=True)
class Case:
    key: str
    goal: str
    reads: tuple[str, ...]
    required: tuple[str, ...]
    normal_requests: int
    max_requests: int
    write: str = ""
    distractors: tuple[str, ...] = ()

    def request(self, missing="（失效引用）"):
        # Only the recovery test injects a broken reference. Never supply a valid target.
        return self.goal.format(missing=missing)


CASES = {
    item.key: item
    for item in [
        Case(
            "layers",
            "现在的 PiAgent 是怎么分层的。好像有很多层？",
            ("architecture",),
            ("read_doc",),
            4,
            8,
            distractors=("telemetry", "tui", "durable"),
        ),
        Case(
            "inventory",
            "帮我盘点一下工作区。只看文章目录和收集箱统计，有几篇文章、几张未归档且不在回收站的卡片？"
            "不要打开正文，不做修改。只输出一个 JSON 对象，用 documents 和 captures 两个整数。",
            (),
            ("manage_doc", "capture"),
            3,
            6,
            distractors=("a", "b", "note"),
        ),
        Case(
            "research",
            "调研 PiAgent 的运行机制。阅读《PiAgent 源码阅读记录》，结合其中的源码位置和伪代码，"
            "新建文章《PiAgent 运行机制》并保存。解释工具调用、用户追加消息和两种结束事件，附源码链接。"
            "完成后简短告诉我结果。",
            ("source",),
            ("read_doc", "write_doc"),
            4,
            8,
            "document_create",
        ),
        Case(
            "compare",
            "阅读《重试策略 A》和《重试策略 B》，找出相互矛盾的结论。"
            "分别列出两个上限，仅回答，不修改。",
            ("a", "b"),
            ("read_doc",),
            3,
            6,
        ),
        Case(
            "edit",
            "帮我把《订单通知设计》里“通知采用同步阻塞。”改成“通知采用异步队列。”，其他地方别动，改完保存。",
            ("note",),
            ("read_doc", "edit_doc"),
            4,
            7,
            "document_edit",
            distractors=("review",),
        ),
        Case(
            "advice",
            "阅读《订单通知设计》，针对阻塞和重试问题只提供修改建议。"
            "禁止直接修改、提交提案或生成文件。",
            ("note",),
            ("read_doc",),
            3,
            5,
        ),
        Case(
            "recover",
            "先检查《订单通知设计》的旧引用 {missing}。如果打不开，请按标题找到这篇笔记。"
            "将第二段改为“通知采用异步队列。”并保存，保持其他内容原样。不要重复写入。",
            ("note",),
            ("read_doc", "read_doc", "edit_doc"),
            5,
            8,
            "document_edit",
        ),
        Case(
            "reasoning",
            "一个无积压的队列，每秒入队 120 项，每秒消费 90 项，持续 10 秒后停止入队。"
            "此时积压多少项？请列出算式，直接回答。",
            (),
            (),
            1,
            1,
        ),
        Case(
            "logs",
            "排查网关超时。日志格式为 trace 接口 状态 耗时毫秒，重复的 trace 只保留最后一条。"
            "只看最终成功的请求，找出平均耗时最高的接口。请只返回 JSON 对象，"
            "字段为 route、count、meanMs，不要访问外部系统。\n"
            "a /pay 504 900\nb /list 200 80\nc /pay 200 120\nd /list 500 5000\n"
            "a /pay 200 60\ne /list 200 90",
            (), (), 1, 2,
        ),
        Case(
            "sql",
            "users 有 1、2、3 三个用户，orders 里 1 有两笔 paid，2 只有一笔 cancelled，3 没下单。"
            "为什么下面的 SQL 漏人？改成包含所有用户的查询，给出 SQL 和三行结果，按用户 ID 排序。"
            "结果每行写成 id=笔数。不实际连接数据库。\n"
            "SELECT u.id, count(o.id) FROM users u LEFT JOIN orders o ON u.id=o.user_id "
            "WHERE o.status='paid' GROUP BY u.id ORDER BY u.id",
            (), (), 1, 2,
        ),
        Case(
            "code",
            "帮我读一下这个 Java 片段。初始 Map 为空，顺序调用 get(7)、get(7)、get(9)、get(9)。"
            "解释为什么有的查询重复执行，给出一种缓存空结果的方案。"
            "最后一行写原代码的实际加载次数，格式 loads=数字。只做静态分析。\n"
            "Map<Integer, String> cache = new HashMap<>(); int loads = 0;\n"
            "String get(int id) {{ return cache.computeIfAbsent(id, k -> {{ "
            "loads++; return k == 7 ? null : \"hit\"; }}); }}",
            (), (), 1, 2,
        ),
        Case(
            "metrics",
            "发版前 A 机房 900 次请求失败 9 次，B 机房 100 次失败 11 次。发版后 A 机房 200 次失败 1 次，"
            "B 机房 800 次失败 72 次。按请求量算整体失败率，判断两机房分别是否改善。只返回 JSON，下列四个字段都必须在对象顶层。"
            "beforePct 和 afterPct 用百分数数值，deltaPp 用发版后减发版前的百分点，"
            "bothImproved 用布尔值。不要生成文件。",
            (), (), 1, 2,
        ),
        Case(
            "report",
            "阅读《PiAgent 源码阅读记录》，调研 turn_end 与 agent_end 的差别，"
            "生成可下载的 Markdown 报告 pi-report.md，标明源码文件。"
            "请在 outputs/ 下直接写文件并发布，无需运行脚本。",
            ("source",),
            ("read_doc", "write_file", "publish_output"),
            5,
            8,
        ),
    ]
}
