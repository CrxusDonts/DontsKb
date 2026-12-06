package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.MemorySettings;
import com.donts.backend.agent.application.memory.dto.PendingPreferenceCandidate;
import com.donts.backend.agent.application.memory.dto.PersonalMemory;
import com.donts.backend.agent.application.memory.dto.PreferenceEvidence;
import com.donts.backend.agent.application.memory.dto.PreferenceListPage;
import com.donts.backend.agent.application.memory.dto.PreferenceOutcome;
import com.donts.backend.agent.application.memory.dto.PreferenceReceipt;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.memory.service.PersonalMemoryPolicy;
import com.donts.backend.agent.domain.memory.service.PreferenceTextSanitizer;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.OwnerLockApi;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 基于 MyBatis 的个人长期记忆与开关设置持久化适配器：仅守确定性安全、归属、配额、并发与版本底线，不维护自然语言词表。
 */
@Repository
public class MybatisPersonalMemoryStore implements PersonalMemoryStore {
  /** 跨模块账号串行化咨询锁作用域。 */
  private static final String LOCK_SCOPE = "agent.memory";

  /** 单账号生效个人长期记忆上限。 */
  static final int MAX_ACTIVE_MEMORIES = 500;

  /** 单账号后台待印证观察上限。 */
  static final int MAX_PENDING_OBSERVATIONS = 500;

  /** 更正动作操作名。 */
  private static final String ACTION_CORRECT = "correct";

  /** 撤回动作操作名。 */
  private static final String ACTION_FORGET = "forget";

  /** 当前功能的持久化访问入口，参与调用方事务。 */
  private final PersonalMemoryMapper mapper;

  /** 校验来源会话归属的会话 Mapper。 */
  private final ConversationMapper conversations;

  /** 账号存在性与事务级咨询锁契约。 */
  private final OwnerLockApi ownerLocks;

  /** 可选超额个人记忆混合检索器。 */
  private final PersonalMemoryHybridSearch hybridSearch;

  /** Spring 自动装配构造器。 */
  @Autowired
  public MybatisPersonalMemoryStore(
      PersonalMemoryMapper mapper,
      ConversationMapper conversations,
      OwnerLockApi ownerLocks,
      ObjectProvider<PersonalMemoryHybridSearch> hybridSearchProvider) {
    this.mapper = mapper;
    this.conversations = conversations;
    this.ownerLocks = ownerLocks;
    this.hybridSearch = hybridSearchProvider == null ? null : hybridSearchProvider.getIfAvailable();
  }

  /** 向后兼容的三参数构造器，供单元测试直接实例化。 */
  public MybatisPersonalMemoryStore(
      PersonalMemoryMapper mapper, ConversationMapper conversations, OwnerLockApi ownerLocks) {
    this(mapper, conversations, ownerLocks, null);
  }

  private static String uuid(String value) {
    return UuidStrings.require(value);
  }

  private static String hash(String data) {
    return ContentDigests.sha256(data);
  }

  @Override
  public List<PersonalMemory> list(String owner) {
    return mapper.list(owner);
  }

  @Override
  @Transactional
  public PersonalMemory correct(
      String owner, String operation, String id, long revision, String content) {
    String text = PersonalMemoryPolicy.content(content);
    String op = uuid(operation);
    String target = uuid(id);
    lock(owner);
    String fingerprint = hash(JsonUtils.toJson(List.of(ACTION_CORRECT, target, revision, text)));
    PersonalMemory previous = result(owner, op, fingerprint, PersonalMemory.class);
    if (previous != null) {
      return previous;
    }
    if (mapper.update(owner, target, revision, text) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    invalidateAllEvidence(owner, null);
    PersonalMemory saved = mapper.get(owner, target);
    mapper.redact(owner, target, JsonUtils.toJson(saved));
    mapper.record(owner, op, fingerprint, JsonUtils.toJson(saved));
    return saved;
  }

  @Override
  @Transactional
  public PersonalMemory revoke(String owner, String operation, String id, long revision) {
    String op = uuid(operation);
    String target = uuid(id);
    lock(owner);
    String hash = hash("revoke:" + target + ":" + revision);
    PersonalMemory previous = result(owner, op, hash, PersonalMemory.class);
    if (previous != null) {
      return previous;
    }
    invalidateAllEvidence(owner, null);
    if (mapper.revoke(owner, target, revision, null) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    PersonalMemory saved = mapper.get(owner, target);
    mapper.redact(owner, target, JsonUtils.toJson(saved));
    mapper.record(owner, op, hash, JsonUtils.toJson(saved));
    return saved;
  }

  @Override
  @Transactional
  public int clear(String owner, String operation) {
    String op = uuid(operation);
    lock(owner);
    String hash = hash("clear-all");
    Integer previous = result(owner, op, hash, Integer.class);
    if (previous != null) {
      return previous;
    }
    invalidateAllEvidence(owner, null);
    List<PersonalMemory> entries = list(owner);
    for (PersonalMemory m : entries) {
      if (mapper.revoke(owner, m.id(), m.revision(), null) != 1) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
      PersonalMemory revoked = mapper.get(owner, m.id());
      mapper.redact(owner, m.id(), JsonUtils.toJson(revoked));
    }
    mapper.record(owner, op, hash, JsonUtils.toJson(entries.size()));
    return entries.size();
  }

  @Override
  public MemorySettings settings(String owner) {
    MemorySettings settings = mapper.settings(owner);
    return settings == null ? new MemorySettings(true, 1) : settings;
  }

  @Override
  @Transactional
  public MemorySettings settings(String owner, String operation, long revision, boolean enabled) {
    String op = uuid(operation);
    lock(owner);
    String hash = hash("settings:" + revision + ":" + enabled);
    MemorySettings previous = result(owner, op, hash, MemorySettings.class);
    if (previous != null) {
      return previous;
    }
    mapper.initialize(owner);
    if (mapper.updateSettings(owner, revision, enabled) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    invalidateAllEvidence(owner, null);
    MemorySettings saved = mapper.settings(owner);
    mapper.record(owner, op, hash, JsonUtils.toJson(saved));
    return saved;
  }

  @Override
  @Transactional
  public String recall(RunLease lease) {
    lockRun(lease);
    String owner = lease.ownerId();
    if (!settings(owner).enabled()) {
      return "";
    }
    return PreferenceRecallProjector.renderRecall(list(owner));
  }

  @Override
  @Transactional
  public PreferenceListPage listActive(RunLease lease, String query, int offset, int limit) {
    lockRun(lease);
    String owner = lease.ownerId();
    if (!settings(owner).enabled()) {
      return null;
    }
    if (StringUtils.isBlank(query) || hybridSearch == null) {
      return PreferenceRecallProjector.listPage(mapper.listCandidates(owner), query, offset, limit);
    }
    return hybridSearch.search(owner, mapper.listCandidateRows(owner), query, offset, limit);
  }

  @Override
  @Transactional
  public PreferenceOutcome observe(RunLease lease, PreferenceEvidence evidence) {
    return observeReceipt(lockRun(lease), evidence).outcome();
  }

  @Override
  @Transactional
  public PreferenceReceipt observeReceipt(RunLease lease, PreferenceEvidence evidence) {
    return observeReceipt(lockRun(lease), evidence);
  }

  PreferenceOutcome saveFromReview(MemoryEvidenceSource source, PreferenceEvidence evidence) {
    return observeReceipt(source, evidence).outcome();
  }

  PreferenceReceipt observeReceipt(MemoryEvidenceSource source, PreferenceEvidence evidence) {
    String owner = source.ownerId();
    if (!settings(owner).enabled()) {
      return PreferenceReceipt.disabled();
    }
    PreferenceValidator.Preparation prepared = PreferenceValidator.prepare(source, evidence);
    if (prepared.rejection() != null) {
      return prepared.rejection();
    }
    if (!freshForOwner(source, owner)) {
      return PreferenceReceipt.rejected("当前消息早于最近一次记忆清空或重置时间，不能重新写入。", "请基于用户最新的明确指令保存偏好。");
    }
    PreparedPreference preference = prepared.preference();
    String key = preferenceKey(preference.normalizedTopic(), preference.normalizedScope());
    PreferenceReceipt duplicate = checkDuplicateOrStale(source, owner, key, preference);
    if (duplicate != null) {
      return duplicate;
    }
    return save(source, key, preference.topic(), preference.scope(), preference.assertion());
  }

  PreferenceOutcome observePending(MemoryEvidenceSource source, PreferenceEvidence evidence) {
    return observePendingReceipt(source, evidence).outcome();
  }

  PreferenceReceipt observePendingReceipt(
      MemoryEvidenceSource source, PreferenceEvidence evidence) {
    String owner = source.ownerId();
    if (!settings(owner).enabled()) {
      return PreferenceReceipt.disabled();
    }
    PreferenceValidator.Preparation prepared = PreferenceValidator.prepare(source, evidence);
    if (prepared.rejection() != null) {
      return prepared.rejection();
    }
    if (!source.independent()) {
      return PreferenceReceipt.rejected("当前非独立任务，暂不记录后台待印证观察。", null);
    }
    if (!freshForOwner(source, owner)) {
      return PreferenceReceipt.rejected("当前消息早于最近一次记忆清空或重置时间，不能记录观察。", null);
    }
    PreparedPreference preference = prepared.preference();
    String key = preferenceKey(preference.normalizedTopic(), preference.normalizedScope());
    PreferenceReceipt duplicate = checkDuplicateOrStale(source, owner, key, preference);
    if (duplicate != null) {
      return duplicate;
    }
    mapper.pruneEvidence(owner);
    String assertionHash = hash(preference.normalizedAssertion());
    PendingPreference prior = mapper.pendingPreference(owner, key);
    if (prior != null
        && (source.taskId().equals(prior.taskId()) || !fresh(source, prior.observedAt()))) {
      return PreferenceReceipt.observed("本任务已记录该偏好观察；在另一独立任务再次出现或用户明确确认后将自动生效。");
    }
    if (prior == null || !prior.assertionHash().equals(assertionHash)) {
      if (prior == null && mapper.evidenceCount(owner) >= MAX_PENDING_OBSERVATIONS) {
        return PreferenceReceipt.rejected(
            "待复核偏好观察已达上限（" + MAX_PENDING_OBSERVATIONS + " 条），暂无法新增观察。", null);
      }
      mapper.recordEvidence(
          source,
          key,
          assertionHash,
          preference.topic(),
          preference.scope(),
          preference.assertion(),
          preference.quote());
      return PreferenceReceipt.observed("已记录一次偏好观察；在另一独立任务再次出现或用户明确确认时将正式生效。");
    }
    return save(source, key, preference.topic(), preference.scope(), preference.assertion());
  }

  private PreferenceReceipt checkDuplicateOrStale(
      MemoryEvidenceSource source, String owner, String key, PreparedPreference preference) {
    PersonalMemory existing = mapper.activePreference(owner, key);
    if (existing != null) {
      return PreferenceReceipt.unchanged(
          existing.id(),
          existing.revision(),
          "同一主题与适用范围下已有生效记忆，未重复新增。",
          "若需更新或补充该条记忆，请调用 action=correct 并传入 id="
              + existing.id()
              + "、revision="
              + existing.revision()
              + "，或使用更具体的 topic。");
    }
    if (mapper.hasSameQuote(
        owner,
        preference.scope(),
        PreferenceTextSanitizer.normalizeContent(preference.assertion()))) {
      return PreferenceReceipt.unchanged(null, null, "已存在相同内容的生效记忆，无需重复写入。", null);
    }
    if (!fresh(source, mapper.lastPreferenceChange(owner, key))) {
      return PreferenceReceipt.rejected("该主题存在更新的记忆变更记录，当前旧消息不能覆盖。", "请结合用户最新消息操作。");
    }
    return null;
  }

  void confirm(
      MemoryEvidenceSource source,
      PreferenceEvidence evidence,
      PendingPreferenceCandidate earlier) {
    String owner = source.ownerId();
    PreferenceValidator.Preparation prepared = PreferenceValidator.prepare(source, evidence);
    if (prepared.rejection() != null) {
      return;
    }
    PreparedPreference preference = prepared.preference();
    if (!source.independent()
        || !settings(owner).enabled()
        || !freshForOwner(source, owner)
        || !Objects.equals(earlier.scope(), preference.scope())) {
      return;
    }
    PendingPreference pending = mapper.pendingPreference(owner, earlier.key());
    if (pending == null
        || source.taskId().equals(pending.taskId())
        || !fresh(source, pending.observedAt())
        || !fresh(source, mapper.lastPreferenceChange(owner, earlier.key()))
        || mapper.activePreference(owner, earlier.key()) != null
        || mapper.hasSameQuote(
            owner,
            preference.scope(),
            PreferenceTextSanitizer.normalizeContent(preference.assertion()))) {
      return;
    }
    PreferenceReceipt saved =
        save(source, earlier.key(), earlier.topic(), earlier.scope(), preference.assertion());
    if (saved.outcome() == PreferenceOutcome.SAVED) {
      String current = preferenceKey(preference.normalizedTopic(), preference.normalizedScope());
      if (!current.equals(earlier.key())) {
        mapper.clearTaskEvidence(owner, current, source.taskId());
      }
    }
  }

  private PreferenceReceipt save(
      MemoryEvidenceSource source, String key, String topic, String scope, String content) {
    if (mapper.countActive(source.ownerId()) >= MAX_ACTIVE_MEMORIES) {
      return PreferenceReceipt.rejected(
          "个人长期记忆已达上限（" + MAX_ACTIVE_MEMORIES + " 条），无法继续新增。",
          "请先使用 action=forget 清理过时记忆，或用 action=correct 合并更新已有条目。");
    }
    String id = UUID.randomUUID().toString();
    mapper.insertPreference(source, id, content, key, topic, scope);
    mapper.clearPreferenceEvidence(source.ownerId(), key);
    return PreferenceReceipt.saved(id, 1L, "已保存长期记忆并立即生效。");
  }

  void retireDuplicate(String owner, PersonalMemory memory) {
    String topic = mapper.preferenceTopic(owner, memory.id());
    if (mapper.revoke(owner, memory.id(), memory.revision(), null) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    mapper.redact(owner, memory.id(), JsonUtils.toJson(mapper.get(owner, memory.id())));
    String normalizedTopic = topic == null ? null : PreferenceTextSanitizer.normalizeKey(topic);
    String normalizedScope =
        memory.scope() == null ? null : PreferenceTextSanitizer.normalizeKey(memory.scope());
    mapper.clearPreferenceEvidence(owner, preferenceKey(normalizedTopic, normalizedScope));
  }

  @Override
  @Transactional
  public PreferenceOutcome correct(
      RunLease lease, String id, long revision, PreferenceEvidence evidence) {
    return correctReceipt(lockRun(lease), id, revision, evidence).outcome();
  }

  @Override
  @Transactional
  public PreferenceReceipt correctReceipt(
      RunLease lease, String id, long revision, PreferenceEvidence evidence) {
    return correctReceipt(lockRun(lease), id, revision, evidence);
  }

  PreferenceOutcome correct(
      MemoryEvidenceSource source, String id, long revision, PreferenceEvidence evidence) {
    return correctReceipt(source, id, revision, evidence).outcome();
  }

  PreferenceReceipt correctReceipt(
      MemoryEvidenceSource source, String id, long revision, PreferenceEvidence evidence) {
    String owner = source.ownerId();
    if (!settings(owner).enabled()) {
      return PreferenceReceipt.disabled();
    }
    PreferenceReceipt authRejection = PreferenceValidator.verifyUserAuthored(source);
    if (authRejection != null) {
      return authRejection;
    }
    String assertion =
        PreferenceValidator.safeText(
            evidence == null ? null : evidence.assertion(), PreferenceValidator.ASSERTION_LIMIT);
    if (assertion == null) {
      return PreferenceReceipt.rejected(
          "更新后的 assertion 缺失、超出 1000 字符或包含敏感凭据。", "请提供 1–1000 字符的清晰规则正文作为 assertion。");
    }
    String target = uuid(id);
    String op = taskOperation(source, ACTION_CORRECT, target);
    String fingerprint = hash(JsonUtils.toJson(List.of(revision, assertion)));
    PreferenceOutcome previous = result(owner, op, fingerprint, PreferenceOutcome.class);
    if (previous != null) {
      return PreferenceReceipt.saved(target, revision + 1, "已更正指定个人记忆。");
    }
    PersonalMemory memory = mapper.get(owner, target);
    if (!mutable(source, owner, memory, revision)) {
      return PreferenceReceipt.rejected(
          "目标记忆不存在、已撤回或修订号已过期（当前需使用最新 revision）。",
          "请对照已注入的记忆列表或 memory(action=list) 核实最新 id 与 revision。");
    }
    String existingTopic = mapper.preferenceTopic(owner, target);
    String topic = PreferenceValidator.resolveUpdatedTopic(evidence, existingTopic);
    if (topic == null) {
      return PreferenceReceipt.rejected(
          "更新后的 topic 无效（需 2–80 字符且不含凭据）。", "省略 topic 将保留原主题，或提供 2–80 字符的简洁主题词。");
    }
    String scope = PreferenceValidator.resolveUpdatedScope(evidence, memory.scope());
    if (evidence != null && StringUtils.isNotBlank(evidence.scope()) && scope == null) {
      return PreferenceReceipt.rejected("更新后的 scope 超出 100 字符或包含敏感凭据。", "请提供简短范围词或省略 scope 沿用原范围。");
    }
    String key =
        preferenceKey(
            PreferenceTextSanitizer.normalizeKey(topic),
            scope == null ? null : PreferenceTextSanitizer.normalizeKey(scope));
    PersonalMemory conflict = mapper.activePreference(owner, key);
    if (conflict != null && !conflict.id().equals(target)) {
      return PreferenceReceipt.rejected(
          "更新后的主题与适用范围已与另一条生效记忆冲突。",
          "请直接修改既有条目 id=" + conflict.id() + "（revision=" + conflict.revision() + "），或保留原主题。");
    }
    if (mapper.updatePreference(source, target, revision, assertion, key, topic, scope) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    PersonalMemory saved = mapper.get(owner, target);
    mapper.redact(owner, target, JsonUtils.toJson(saved));
    invalidateAllEvidence(owner, source);
    mapper.record(owner, op, fingerprint, JsonUtils.toJson(PreferenceOutcome.SAVED));
    return PreferenceReceipt.saved(target, saved.revision(), "已更正个人记忆并立即生效。");
  }

  @Override
  @Transactional
  public PreferenceOutcome forget(RunLease lease, String id, long revision) {
    return forgetReceipt(lockRun(lease), id, revision).outcome();
  }

  @Override
  @Transactional
  public PreferenceReceipt forgetReceipt(RunLease lease, String id, long revision) {
    return forgetReceipt(lockRun(lease), id, revision);
  }

  PreferenceOutcome forget(MemoryEvidenceSource source, String id, long revision) {
    return forgetReceipt(source, id, revision).outcome();
  }

  PreferenceReceipt forgetReceipt(MemoryEvidenceSource source, String id, long revision) {
    String owner = source.ownerId();
    if (!settings(owner).enabled()) {
      return PreferenceReceipt.disabled();
    }
    PreferenceReceipt authRejection = PreferenceValidator.verifyUserAuthored(source);
    if (authRejection != null) {
      return authRejection;
    }
    String target = uuid(id);
    String op = taskOperation(source, ACTION_FORGET, target);
    String fingerprint = hash(JsonUtils.toJson(List.of(ACTION_FORGET, revision)));
    PreferenceOutcome previous = result(owner, op, fingerprint, PreferenceOutcome.class);
    if (previous != null) {
      return PreferenceReceipt.forgotten(target, revision + 1);
    }
    PersonalMemory memory = mapper.get(owner, target);
    if (!mutable(source, owner, memory, revision)) {
      return PreferenceReceipt.rejected(
          "目标记忆不存在、已撤回或修订号已过期。", "请核实已注入记忆列表或 memory(action=list) 中的最新 id 与 revision。");
    }
    invalidateAllEvidence(owner, source);
    if (mapper.revoke(owner, target, revision, source.createdAt()) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    PersonalMemory revoked = mapper.get(owner, target);
    mapper.redact(owner, target, JsonUtils.toJson(revoked));
    mapper.record(owner, op, fingerprint, JsonUtils.toJson(PreferenceOutcome.FORGOTTEN));
    return PreferenceReceipt.forgotten(target, revoked.revision());
  }

  private MemoryEvidenceSource lockRun(RunLease lease) {
    if (lease == null
        || conversations.lockConversation(lease.ownerId(), lease.conversationId()) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    lock(lease.ownerId());
    MemoryEvidenceSource source = mapper.lockActiveSource(lease);
    if (source == null) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
    return source;
  }

  private static boolean fresh(MemoryEvidenceSource source, Instant after) {
    return source.createdAt() != null && (after == null || source.createdAt().isAfter(after));
  }

  private boolean mutable(
      MemoryEvidenceSource source, String owner, PersonalMemory memory, long revision) {
    return memory != null
        && memory.revokedAt() == null
        && memory.revision() == revision
        && fresh(source, mapper.evidenceAt(owner, memory.id()))
        && freshForOwner(source, owner);
  }

  private static String preferenceKey(String topic, String scope) {
    return hash(JsonUtils.toJson(Arrays.asList(topic, scope)));
  }

  boolean alreadyHandled(MemoryEvidenceSource source, String action, String target) {
    return mapper.used(source.ownerId(), taskOperation(source, action, target)) > 0;
  }

  private static String taskOperation(MemoryEvidenceSource source, String action, String target) {
    return UUID.nameUUIDFromBytes(
            (source.id() + ":" + action + ":" + target).getBytes(StandardCharsets.UTF_8))
        .toString();
  }

  private boolean freshForOwner(MemoryEvidenceSource source, String owner) {
    MemoryEvidenceWatermark watermark = mapper.evidenceWatermark(owner);
    return watermark == null
        || source.id().equals(watermark.evidenceMessageId())
        || fresh(source, watermark.evidenceAfter());
  }

  private void invalidateAllEvidence(String owner, MemoryEvidenceSource source) {
    mapper.initialize(owner);
    Instant after = source == null ? null : source.createdAt();
    mapper.invalidateEvidence(owner, source == null ? null : source.id(), after);
    mapper.clearEvidence(owner, after);
  }

  private void lock(String owner) {
    if (!ownerLocks.lockOwner(LOCK_SCOPE, owner)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  private <T> T result(String owner, String op, String hash, Class<T> type) {
    String previous = mapper.result(owner, op, hash);
    if (previous != null) {
      return JsonUtils.fromJson(previous, type);
    }
    if (mapper.used(owner, op) > 0) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return null;
  }
}
