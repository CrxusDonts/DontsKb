package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.MemorySettings;
import com.donts.backend.agent.application.memory.dto.PendingPreferenceCandidate;
import com.donts.backend.agent.application.memory.dto.PersonalMemory;
import com.donts.backend.agent.application.memory.dto.PreferenceEvidence;
import com.donts.backend.agent.application.memory.dto.PreferenceOutcome;
import com.donts.backend.agent.application.memory.dto.PreferenceReceipt;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.memory.service.PersonalMemoryPolicy;
import com.donts.backend.agent.domain.memory.service.PreferenceEvidencePolicy;
import com.donts.backend.agent.domain.memory.service.PreferenceRecallScope;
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
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 基于 MyBatis 的个人长期记忆与开关设置持久化适配器。
 */
@Repository
@RequiredArgsConstructor
public class MybatisPersonalMemoryStore implements PersonalMemoryStore {
  /**
   * 跨模块账号串行化咨询锁作用域。
   */
  private static final String LOCK_SCOPE = "agent.memory";

  /**
   * 当前功能的持久化访问入口，参与调用方事务。
   */
  private final PersonalMemoryMapper mapper;

  /**
   * 校验来源会话归属的会话 Mapper。
   */
  private final ConversationMapper conversations;

  /**
   * 账号存在性与事务级咨询锁契约。
   */
  private final OwnerLockApi ownerLocks;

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
    String fingerprint = hash(JsonUtils.toJson(List.of("correct", target, revision, text)));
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
    String op = uuid(operation), target = uuid(id);
    lock(owner);
    // 先核对撤销操作幂等记录，再按修订撤销，避免覆盖其他会话的更正。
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
    // 同时清除旧操作回执中的原文，重复请求也不能重新取得已撤销内容。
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
    // 在账号锁内撤销全部当前记忆并脱敏旧回执，任一 CAS 失败整体回滚。
    invalidateAllEvidence(owner, null);
    List<PersonalMemory> entries = list(owner);
    for (PersonalMemory m : entries) {
      if (mapper.revoke(owner, m.id(), m.revision(), null) != 1) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
      PersonalMemory revoked = mapper.get(owner, m.id());
      String revokedJson = JsonUtils.toJson(revoked);
      mapper.redact(owner, m.id(), revokedJson);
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
    // 设置变更同样记录幂等指纹并使用修订 CAS，禁止旧设置请求覆盖新决定。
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
  public String recall(RunLease lease, String frozenPreviousGoal) {
    MemoryEvidenceSource source = lockRun(lease);
    String owner = lease.ownerId();
    if (!settings(owner).enabled()) {
      return "";
    }
    List<PersonalMemory> active =
        list(owner).stream()
            .filter(
                memory ->
                    PreferenceRecallScope.matches(
                        source.recallText(), frozenPreviousGoal, memory.scope(), memory.id()))
            .sorted(
                Comparator.<PersonalMemory, Boolean>comparing(memory -> memory.scope() == null)
                    .thenComparing(PersonalMemory::updatedAt, Comparator.reverseOrder())
                    .thenComparing(PersonalMemory::id))
            .toList();
    StringBuilder context = new StringBuilder();
    int entries = 0;
    for (PersonalMemory memory : active) {
      String scope = memory.scope() == null ? "" : " (" + memory.scope() + ")";
      String line =
          "[" + memory.id() + " r" + memory.revision() + "]" + scope + " " + memory.content();
      if (context.length() + line.length() + 1 <= 4000) {
        if (++entries > 12) {
          break;
        }
        context.append(line).append('\n');
      }
    }
    return context.toString().stripTrailing();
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

  PreferenceOutcome observe(MemoryEvidenceSource source, PreferenceEvidence evidence) {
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
    PreferenceEvidencePolicy.Observation kind =
        PreferenceEvidencePolicy.observation(preference.quote(), preference.scope());
    if (kind == PreferenceEvidencePolicy.Observation.INELIGIBLE) {
      return PreferenceReceipt.rejected(
          "当前原话属于一次性请求、疑问句、假设句或未表达长期偏好，不适合写入长期记忆。", "仅当用户明确要求长期记住，或直接表达稳定偏好/写作忌讳时再调用 save。");
    }
    String key = preferenceKey(preference.normalizedTopic(), preference.normalizedScope());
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
        PreferenceEvidencePolicy.normalizedSentence(preference.assertion()))) {
      return PreferenceReceipt.unchanged(null, null, "已存在相同内容的生效记忆，无需重复写入。", null);
    }
    if (!fresh(source, mapper.lastPreferenceChange(owner, key))) {
      return PreferenceReceipt.rejected("该主题存在更新的记忆变更记录，当前旧消息不能覆盖。", "请结合用户最新消息操作。");
    }
    if (kind == PreferenceEvidencePolicy.Observation.REPEATED) {
      return recordRepeatedObservation(source, owner, key, preference);
    }
    return save(source, key, preference.topic(), preference.scope(), preference.assertion());
  }

  private PreferenceReceipt recordRepeatedObservation(
      MemoryEvidenceSource source, String owner, String key, PreparedPreference preference) {
    if (!source.independent()) {
      return PreferenceReceipt.rejected("当前非独立任务（子任务或返工任务），仅显式记住指令可直接写入长期记忆。", null);
    }
    mapper.pruneEvidence(owner);
    String assertionHash =
        hash(
            PreferenceEvidencePolicy.negated(preference.quote())
                + ":"
                + preference.normalizedAssertion());
    PendingPreference prior = mapper.pendingPreference(owner, key);
    if (prior != null
        && (source.taskId().equals(prior.taskId()) || !fresh(source, prior.observedAt()))) {
      return PreferenceReceipt.observed("本任务已记录该偏好观察；用户再次确认或在其他任务重复表达后将自动生效。");
    }
    if (prior == null || !prior.assertionHash().equals(assertionHash)) {
      if (prior == null && mapper.evidenceCount(owner) >= 100) {
        return PreferenceReceipt.rejected("待复核偏好观察已达上限（100 条），暂无法新增观察。", null);
      }
      mapper.recordEvidence(
          source, key, assertionHash, preference.topic(), preference.scope(), preference.quote());
      return PreferenceReceipt.observed("已记录一次偏好观察；当用户明确要求记住或在独立任务中再次确认时将正式生效。");
    }
    return save(source, key, preference.topic(), preference.scope(), preference.assertion());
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
        || !Objects.equals(earlier.scope(), preference.scope())
        || PreferenceEvidencePolicy.observation(preference.quote(), preference.scope())
            == PreferenceEvidencePolicy.Observation.INELIGIBLE
        || PreferenceEvidencePolicy.negated(earlier.quote())
            != PreferenceEvidencePolicy.negated(preference.quote())) {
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
            PreferenceEvidencePolicy.normalizedSentence(preference.assertion()))) {
      return;
    }
    PreferenceReceipt saved =
        save(source, earlier.key(), earlier.topic(), earlier.scope(), preference.assertion());
    if (saved.outcome() == PreferenceOutcome.SAVED) {
      String current = preferenceKey(preference.normalizedTopic(), preference.normalizedScope());
      // 本轮前台工具可能已把同一句原话记入新主题，只清除本任务自己的候选。
      if (!current.equals(earlier.key())) {
        mapper.clearTaskEvidence(owner, current, source.taskId());
      }
    }
  }

  private PreferenceReceipt save(
      MemoryEvidenceSource source, String key, String topic, String scope, String content) {
    if (list(source.ownerId()).size() >= 50) {
      return PreferenceReceipt.rejected(
          "个人长期记忆已达上限（50 条），无法继续新增。", "请先使用 action=forget 清理过时记忆，或用 action=correct 合并更新已有条目。");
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
    String normalizedTopic = topic == null ? null : PreferenceEvidencePolicy.normalize(topic);
    String normalizedScope =
        memory.scope() == null ? null : PreferenceEvidencePolicy.normalize(memory.scope());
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
    PreferenceValidator.QuoteCheck quoteCheck =
        PreferenceValidator.verifyQuote(source, evidence == null ? null : evidence.quote());
    if (quoteCheck.rejection() != null) {
      return quoteCheck.rejection();
    }
    String quote = quoteCheck.quote();
    if (!PreferenceEvidencePolicy.correction(quote)
        && PreferenceEvidencePolicy.observation(quote, null)
            != PreferenceEvidencePolicy.Observation.EXPLICIT) {
      return PreferenceReceipt.rejected(
          "当前原话未表达明确更正或长期变更意图，无法修改已有记忆。", "仅在用户明确要求修改或更新长期规则时调用 correct。");
    }
    String assertion =
        PreferenceValidator.safeText(
            evidence == null ? null : evidence.assertion(), PreferenceValidator.ASSERTION_LIMIT);
    if (assertion == null) {
      return PreferenceReceipt.rejected(
          "更新后的 assertion 缺失、超出 500 字符或包含敏感凭据。", "请提供 1–500 字符的清晰规则正文作为 assertion。");
    }
    String target = uuid(id);
    String op = taskOperation(source, "correct", target);
    String fingerprint = hash(JsonUtils.toJson(List.of(revision, quote, assertion)));
    PreferenceOutcome previous = result(owner, op, fingerprint, PreferenceOutcome.class);
    if (previous != null) {
      return PreferenceReceipt.saved(target, revision + 1, "已更正指定个人记忆。");
    }
    PersonalMemory memory = mapper.get(owner, target);
    if (!mutable(source, owner, memory, revision)) {
      return PreferenceReceipt.rejected(
          "目标记忆不存在、已撤回或修订号已过期（当前需使用最新 revision）。", "请对照已注入的记忆列表核实最新的 id 与 revision。");
    }
    String topic = mapper.preferenceTopic(owner, target);
    if (topic == null || !PreferenceValidator.addresses(quote, memory, topic)) {
      return PreferenceReceipt.rejected("本轮用户原话未指向该目标记忆，拒绝跨主题误改。", "请确认目标 id 与用户要求修改的偏好一致。");
    }
    String key =
        preferenceKey(
            PreferenceEvidencePolicy.normalize(topic),
            memory.scope() == null ? null : PreferenceEvidencePolicy.normalize(memory.scope()));
    if (mapper.updatePreference(source, target, revision, assertion, key, topic, memory.scope())
        != 1) {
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
  public PreferenceOutcome forget(RunLease lease, String id, long revision, String quote) {
    return forgetReceipt(lockRun(lease), id, revision, quote).outcome();
  }

  @Override
  @Transactional
  public PreferenceReceipt forgetReceipt(RunLease lease, String id, long revision, String quote) {
    return forgetReceipt(lockRun(lease), id, revision, quote);
  }

  PreferenceOutcome forget(MemoryEvidenceSource source, String id, long revision, String quote) {
    return forgetReceipt(source, id, revision, quote).outcome();
  }

  PreferenceReceipt forgetReceipt(
      MemoryEvidenceSource source, String id, long revision, String quote) {
    String owner = source.ownerId();
    if (!settings(owner).enabled()) {
      return PreferenceReceipt.disabled();
    }
    PreferenceValidator.QuoteCheck quoteCheck = PreferenceValidator.verifyQuote(source, quote);
    if (quoteCheck.rejection() != null) {
      return quoteCheck.rejection();
    }
    String text = quoteCheck.quote();
    if (!PreferenceEvidencePolicy.forget(text)) {
      return PreferenceReceipt.rejected(
          "当前原话未表达明确撤回或遗忘意图，不能删除已有记忆。", "仅在用户明确要求忘记、删除或撤销某条记忆时调用 forget。");
    }
    String target = uuid(id);
    String op = taskOperation(source, "forget", target);
    String fingerprint = hash(JsonUtils.toJson(List.of(revision, text)));
    PreferenceOutcome previous = result(owner, op, fingerprint, PreferenceOutcome.class);
    if (previous != null) {
      return PreferenceReceipt.forgotten(target, revision + 1);
    }
    PersonalMemory memory = mapper.get(owner, target);
    if (!mutable(source, owner, memory, revision)) {
      return PreferenceReceipt.rejected("目标记忆不存在、已撤回或修订号已过期。", "请核实已注入记忆列表中的最新 id 与 revision。");
    }
    String topic = mapper.preferenceTopic(owner, target);
    if (!PreferenceValidator.addresses(text, memory, topic)) {
      return PreferenceReceipt.rejected("本轮用户原话未指向该目标记忆，拒绝误删其他记忆。", "请确认目标 id 与用户要忘记的记忆一致。");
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
    // 前台对同一原话已经完成更正或撤回；模型此次看到的是执行后的修订。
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
