package com.donts.backend.agent.application.task.port;

import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.QueueAction;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.TaskAdmissionQuery;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.AgentTask;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.RequestedOutput;
import com.donts.backend.agent.domain.task.model.TaskTransition;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;
import java.util.Optional;

/**
 * 任务聚合、准入、调度领取、租约心跳与逐项交付的单一职责持久化端口。
 */
public interface TaskStore {
  /**
   * 在不触发重准备副作用前核对同一幂等操作键是否已完成准入；输入不一致时抛出 OPERATION_CONFLICT。
   *
   * @param query 准入幂等查询参数
   * @return 已准入的任务快照；首次请求返回空
   */
  Optional<TaskView> admitted(TaskAdmissionQuery query);

  /**
   * 在会话锁内幂等准入并创建排队任务，同步冻结模型、策略、沙箱、MCP、技能、初始材料与交付要求。
   *
   * @param command 统一命名入队命令
   * @return 创建或重放命中的任务公开快照
   */
  TaskView enqueue(EnqueueTaskCommand command);

  /** 在所属会话行锁内检查普通任务准入的累计数量上限。 */
  boolean atConversationLimit(String ownerId, String conversationId);

  /**
   * 按可信账号与任务标识查询单个任务公开投影。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @return 任务公开投影，不存在或无权访问时返回空
   */
  Optional<TaskView> findView(String ownerId, String taskId);

  /**
   * 查询指定会话下按创建时间排序的任务公开投影列表。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @return 任务快照列表
   */
  List<TaskView> listViews(String ownerId, String conversationId);

  /**
   * 载入任务聚合根以执行纯领域状态迁移。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @return 任务聚合根
   */
  AgentTask loadAggregate(String ownerId, String taskId);

  /**
   * 在会话锁内使用原目标修订和隔离令牌做条件更新（CAS），同步执行提案作废、流闭合、新预算与事件追加。
   * 条件更新行数为 0 时抛出 OPERATION_CONFLICT 或 AGENT_LEASE_LOST 并回滚整个事务。
   *
   * @param previous 迁移前载入的任务聚合
   * @param transition 领域聚合产出的迁移意图
   * @return 提交后的最新任务公开快照
   */
  TaskView applyTransition(AgentTask previous, TaskTransition transition);

  /**
   * 对运行中或等待确认的任务追加用户引导并推进目标修订（按 operationId 幂等）。
   *
   * @param session 可信设备会话引用
   * @param taskId 目标任务标识
   * @param operationId 幂等操作标识
   * @param expectedRevision 预期目标修订号
   * @param instruction 用户引导正文
   * @param requestedOutputs 会话首轮从这次引导识别的文件交付要求
   * @return 更新后的任务公开快照
   */
  TaskView steer(
      SessionReference session,
      String taskId,
      String operationId,
      long expectedRevision,
      String instruction,
      List<RequestedOutput> requestedOutputs);

  /**
   * 修改排队中任务的目标并递增目标修订（按 operationId 幂等）。
   *
   * @param session 可信设备会话引用
   * @param taskId 目标任务标识
   * @param operationId 幂等操作标识
   * @param expectedRevision 预期目标修订号
   * @param newGoal 替换后的目标正文
   * @return 更新后的任务公开快照
   */
  TaskView editQueued(
      SessionReference session,
      String taskId,
      String operationId,
      long expectedRevision,
      String newGoal);

  /** 对首次排队任务的指定修订执行幂等撤回或补充。 */
  TaskView queueAction(SessionReference session, String taskId, QueueAction action);

  /**
   * 显式恢复受阻任务并开启新预算周期重新入队（按 operationId 幂等）。
   *
   * @param session 可信设备会话引用
   * @param taskId 目标任务标识
   * @param operationId 幂等操作标识
   * @param expectedRevision 预期目标修订号
   * @return 恢复后的任务公开快照
   */
  TaskView resume(
      SessionReference session, String taskId, String operationId, long expectedRevision);

  /**
   * 取消指定任务（非运行态直接取消，运行态转入停止中，终态幂等返回）。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @return 最新任务公开快照
   */
  TaskView cancel(String ownerId, String taskId);

  /**
   * 跳过已被占用的会话锁，领取下一个可执行的排队任务并签发轻量化运行租约。
   *
   * @return 成功领取时返回运行租约，无可执行任务时返回空
   */
  Optional<RunLease> claim();

  /**
   * 依据当前有效租约组装一次运行的不可变执行输入（目标、冻结历史、可见引用、策略、能力、工作流与交付要求）。
   *
   * @param lease 刚领取或正在持有的有效租约
   * @return 不可变运行输入快照
   */
  RunInput loadRunInput(RunLease lease);

  /**
   * 续期当前运行租约并刷新累计活跃耗时；若租约失效、目标修订已漂移或活跃时间预算耗尽则返回 false。
   *
   * @param lease 当前运行租约
   * @return 续期成功返回 true
   */
  boolean heartbeat(RunLease lease);

  /**
   * 在最终事务内复查租约围栏、保存权威交付核验结论并原子推进任务与运行终态。
   *
   * @param lease 当前运行租约
   * @param assessment 应用层 TaskDelivery 计算的逐项交付核验结论，可为空
   * @param forcedBlocker 框架异常或会话撤销强制注入的阻塞编码，可为空
   */
  void finish(RunLease lease, DeliveryAssessment assessment, String forcedBlocker);

  /**
   * 扫描并收尾已过期的待审批提案与已失活的运行租约。
   */
  void recoverExpired();

  /**
   * 查询任务指定目标修订下的交付要求定义列表。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @param goalRevision 目标修订号
   * @return 按序排列的交付要求列表
   */
  List<DeliveryRequirement> deliveryRequirements(String ownerId, String taskId, long goalRevision);

  /**
   * 查询任务指定目标修订下的当前逐项交付状态列表。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @param goalRevision 目标修订号
   * @return 按序排列的交付项状态列表
   */
  List<DeliveryItem> deliveries(String ownerId, String taskId, long goalRevision);

  /**
   * 在租约围栏保护下更新当前目标修订的交付要求与逐项核验结果，并同事务追加 delivery 事件。
   *
   * @param lease 当前运行租约
   * @param requirements 当前生效的交付要求列表
   * @param items 对应的逐项评估结果列表
   */
  void saveDeliveries(
      RunLease lease, List<DeliveryRequirement> requirements, List<DeliveryItem> items);

  /**
   * 为新建任务或引导后的新目标修订写入初始待交付要求记录。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @param goalRevision 目标修订号
   * @param requirements 初始交付要求列表
   */
  void saveInitialDeliveries(
      String ownerId, String taskId, long goalRevision, List<DeliveryRequirement> requirements);

  /**
   * 幂等记录任务已激活的技能名称至 {@code agent_tasks.activated_skills}，供沙箱恢复或续跑自动重挂。
   *
   * @param lease 当前运行租约
   * @param skillName 已激活技能名称
   */
  default void recordActivatedSkill(RunLease lease, String skillName) {}
}
