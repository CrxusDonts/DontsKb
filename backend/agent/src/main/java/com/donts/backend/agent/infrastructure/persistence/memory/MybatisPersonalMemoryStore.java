package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.MemorySettings;
import com.donts.backend.agent.application.memory.dto.PendingPreferenceCandidate;
import com.donts.backend.agent.application.memory.dto.PersonalMemory;
import com.donts.backend.agent.application.memory.dto.PreferenceEvidence;
import com.donts.backend.agent.application.memory.dto.PreferenceOutcome;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.memory.service.PersonalMemoryPolicy;
import com.donts.backend.agent.domain.memory.service.PreferenceEvidencePolicy;
import com.donts.backend.agent.domain.memory.service.PreferenceRecallScope;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.OwnerLockApi;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HexFormat;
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
    try {
      return UUID.fromString(value).toString();
    } catch (RuntimeException e) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static String hash(String data) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(data.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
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
    return observe(lockRun(lease), evidence);
  }

  PreferenceOutcome observe(MemoryEvidenceSource source, PreferenceEvidence evidence) {
    String owner = source.ownerId();
    if (!settings(owner).enabled()) {
      return PreferenceOutcome.DISABLED;
    }
    PreparedPreference preference = prepare(source, evidence);
    if (preference == null || !freshForOwner(source, owner)) {
      return PreferenceOutcome.REJECTED;
    }
    PreferenceEvidencePolicy.Observation kind =
        PreferenceEvidencePolicy.observation(preference.quote(), preference.scope());
    if (kind == PreferenceEvidencePolicy.Observation.INELIGIBLE) {
      return PreferenceOutcome.REJECTED;
    }
    String key = preferenceKey(preference.topic(), preference.scope());
    if (mapper.activePreference(owner, key) != null
        || mapper.hasSameQuote(
            owner,
            preference.scope(),
            PreferenceEvidencePolicy.normalizedSentence(preference.quote()))) {
      return PreferenceOutcome.UNCHANGED;
    }
    if (!fresh(source, mapper.lastPreferenceChange(owner, key))) {
      return PreferenceOutcome.REJECTED;
    }
    if (kind == PreferenceEvidencePolicy.Observation.REPEATED) {
      if (!source.independent() || preference.assertion() == null) {
        return PreferenceOutcome.REJECTED;
      }
      mapper.pruneEvidence(owner);
      String assertion =
          hash(PreferenceEvidencePolicy.negated(preference.quote()) + ":" + preference.assertion());
      PendingPreference prior = mapper.pendingPreference(owner, key);
      if (prior != null
          && (source.taskId().equals(prior.taskId()) || !fresh(source, prior.observedAt()))) {
        return PreferenceOutcome.OBSERVED;
      }
      if (prior == null || !prior.assertionHash().equals(assertion)) {
        if (prior == null && mapper.evidenceCount(owner) >= 100) {
          return PreferenceOutcome.REJECTED;
        }
        mapper.recordEvidence(
            source,
            key,
            assertion,
            preference.topic(),
            preference.scope(),
            PreferenceEvidencePolicy.normalizedSentence(preference.quote()));
        return PreferenceOutcome.OBSERVED;
      }
    }
    return save(source, key, preference.topic(), preference.scope(), preference.quote());
  }

  void confirm(
      MemoryEvidenceSource source,
      PreferenceEvidence evidence,
      PendingPreferenceCandidate earlier) {
    String owner = source.ownerId();
    PreparedPreference preference = prepare(source, evidence);
    if (preference == null
        || !source.independent()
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
            PreferenceEvidencePolicy.normalizedSentence(preference.quote()))) {
      return;
    }
    if (save(source, earlier.key(), earlier.topic(), earlier.scope(), preference.quote())
        == PreferenceOutcome.SAVED) {
      String current = preferenceKey(preference.topic(), preference.scope());
      // 本轮前台工具可能已把同一句原话记入新主题，只清除本任务自己的候选。
      if (!current.equals(earlier.key())) {
        mapper.clearTaskEvidence(owner, current, source.taskId());
      }
    }
  }

  private PreferenceOutcome save(
      MemoryEvidenceSource source, String key, String topic, String scope, String quote) {
    if (list(source.ownerId()).size() >= 50) {
      return PreferenceOutcome.REJECTED;
    }
    mapper.insertPreference(source, UUID.randomUUID().toString(), quote, key, topic, scope);
    mapper.clearPreferenceEvidence(source.ownerId(), key);
    return PreferenceOutcome.SAVED;
  }

  void retireDuplicate(String owner, PersonalMemory memory) {
    String topic = mapper.preferenceTopic(owner, memory.id());
    if (mapper.revoke(owner, memory.id(), memory.revision(), null) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    mapper.redact(owner, memory.id(), JsonUtils.toJson(mapper.get(owner, memory.id())));
    mapper.clearPreferenceEvidence(owner, preferenceKey(topic, memory.scope()));
  }

  @Override
  @Transactional
  public PreferenceOutcome correct(
      RunLease lease, String id, long revision, PreferenceEvidence evidence) {
    return correct(lockRun(lease), id, revision, evidence);
  }

  PreferenceOutcome correct(
      MemoryEvidenceSource source, String id, long revision, PreferenceEvidence evidence) {
    String owner = source.ownerId();
    if (!settings(owner).enabled()) {
      return PreferenceOutcome.DISABLED;
    }
    String quote = evidence == null ? null : evidenceQuote(source, evidence.quote());
    if (quote == null
        || (!PreferenceEvidencePolicy.correction(quote)
            && PreferenceEvidencePolicy.observation(quote, null)
                != PreferenceEvidencePolicy.Observation.EXPLICIT)) {
      return PreferenceOutcome.REJECTED;
    }
    String target = uuid(id);
    String op = taskOperation(source, "correct", target);
    String fingerprint = hash(JsonUtils.toJson(List.of(revision, quote)));
    PreferenceOutcome previous = result(owner, op, fingerprint, PreferenceOutcome.class);
    if (previous != null) {
      return previous;
    }
    PersonalMemory memory = mapper.get(owner, target);
    if (!mutable(source, owner, memory, revision)) {
      return PreferenceOutcome.REJECTED;
    }
    String topic = mapper.preferenceTopic(owner, target);
    if (topic == null || !addresses(quote, memory, topic)) {
      return PreferenceOutcome.REJECTED;
    }
    String key = preferenceKey(topic, memory.scope());
    if (mapper.updatePreference(source, target, revision, quote, key, topic, memory.scope()) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    PersonalMemory saved = mapper.get(owner, target);
    mapper.redact(owner, target, JsonUtils.toJson(saved));
    invalidateAllEvidence(owner, source);
    mapper.record(owner, op, fingerprint, JsonUtils.toJson(PreferenceOutcome.SAVED));
    return PreferenceOutcome.SAVED;
  }

  @Override
  @Transactional
  public PreferenceOutcome forget(RunLease lease, String id, long revision, String quote) {
    return forget(lockRun(lease), id, revision, quote);
  }

  PreferenceOutcome forget(MemoryEvidenceSource source, String id, long revision, String quote) {
    String owner = source.ownerId();
    if (!settings(owner).enabled()) {
      return PreferenceOutcome.DISABLED;
    }
    String text = evidenceQuote(source, quote);
    if (text == null || !PreferenceEvidencePolicy.forget(text)) {
      return PreferenceOutcome.REJECTED;
    }
    String target = uuid(id);
    String op = taskOperation(source, "forget", target);
    String fingerprint = hash(JsonUtils.toJson(List.of(revision, text)));
    PreferenceOutcome previous = result(owner, op, fingerprint, PreferenceOutcome.class);
    if (previous != null) {
      return previous;
    }
    PersonalMemory memory = mapper.get(owner, target);
    if (!mutable(source, owner, memory, revision)) {
      return PreferenceOutcome.REJECTED;
    }
    String topic = mapper.preferenceTopic(owner, target);
    if (!addresses(text, memory, topic)) {
      return PreferenceOutcome.REJECTED;
    }
    invalidateAllEvidence(owner, source);
    if (mapper.revoke(owner, target, revision, source.createdAt()) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    mapper.redact(owner, target, JsonUtils.toJson(mapper.get(owner, target)));
    mapper.record(owner, op, fingerprint, JsonUtils.toJson(PreferenceOutcome.FORGOTTEN));
    return PreferenceOutcome.FORGOTTEN;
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

  private static PreparedPreference prepare(
      MemoryEvidenceSource source, PreferenceEvidence evidence) {
    if (evidence == null) {
      return null;
    }
    String quote = evidenceQuote(source, evidence.quote());
    String topic = evidenceLabel(evidence.topic(), 80);
    String scope = evidenceLabel(evidence.scope(), 100);
    String assertion = evidenceLabel(evidence.assertion(), 180);
    if (quote == null
        || topic == null
        || topic.codePointCount(0, topic.length()) < 2
        || !PreferenceEvidencePolicy.mentions(quote, topic)
        || (scope == null && PreferenceEvidencePolicy.needsScope(quote))
        || (evidence.scope() != null
            && (scope == null || !PreferenceEvidencePolicy.mentions(quote, scope)))) {
      return null;
    }
    return new PreparedPreference(topic, scope, assertion, quote);
  }

  private static String evidenceQuote(MemoryEvidenceSource source, String value) {
    if (!source.userAuthored()) {
      return null;
    }
    try {
      String quote = PersonalMemoryPolicy.content(value);
      return PreferenceEvidencePolicy.contains(source.content(), quote) ? quote : null;
    } catch (BusinessException ignored) {
      return null;
    }
  }

  private static String evidenceLabel(String value, int limit) {
    try {
      String label = PreferenceEvidencePolicy.normalize(PersonalMemoryPolicy.content(value));
      return label.length() <= limit ? label : null;
    } catch (BusinessException ignored) {
      return null;
    }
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

  private static boolean addresses(String quote, PersonalMemory memory, String topic) {
    String target = PreferenceEvidencePolicy.targetPhrase(quote);
    return PreferenceEvidencePolicy.mentions(target, memory.id())
        || topic != null
            && PreferenceEvidencePolicy.mentions(target, topic)
            && (memory.scope() == null
                ? !PreferenceEvidencePolicy.needsScope(target)
                : PreferenceEvidencePolicy.mentions(target, memory.scope()));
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
