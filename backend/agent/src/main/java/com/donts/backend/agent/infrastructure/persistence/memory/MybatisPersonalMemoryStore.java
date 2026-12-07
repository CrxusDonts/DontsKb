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
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.OwnerLockApi;
import java.util.List;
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

  /** 当前功能的持久化访问入口，参与调用方事务。 */
  private final PersonalMemoryMapper mapper;

  /** 校验来源会话归属的会话 Mapper。 */
  private final ConversationMapper conversations;

  /** 账号存在性与事务级咨询锁契约。 */
  private final OwnerLockApi ownerLocks;

  /** 可选超额个人记忆混合检索器。 */
  private final PersonalMemoryHybridSearch hybridSearch;

  /** 可选会话记忆变更回执事件发布器。 */
  private final PersonalMemoryEventPublisher eventPublisher;

  /** 任务与后台回顾的个人记忆写入引擎。 */
  private final PersonalMemoryMutations mutations;

  /** Spring 自动装配构造器。 */
  @Autowired
  public MybatisPersonalMemoryStore(
      PersonalMemoryMapper mapper,
      ConversationMapper conversations,
      OwnerLockApi ownerLocks,
      ObjectProvider<PersonalMemoryHybridSearch> hybridSearchProvider,
      ObjectProvider<PersonalMemoryEventPublisher> eventPublisherProvider) {
    this(
        mapper,
        conversations,
        ownerLocks,
        hybridSearchProvider == null ? null : hybridSearchProvider.getIfAvailable(),
        eventPublisherProvider == null ? null : eventPublisherProvider.getIfAvailable());
  }

  /** 向后兼容的三参数构造器，供单元测试直接实例化。 */
  public MybatisPersonalMemoryStore(
      PersonalMemoryMapper mapper, ConversationMapper conversations, OwnerLockApi ownerLocks) {
    this(mapper, conversations, ownerLocks, (PersonalMemoryHybridSearch) null, null);
  }

  MybatisPersonalMemoryStore(
      PersonalMemoryMapper mapper,
      ConversationMapper conversations,
      OwnerLockApi ownerLocks,
      PersonalMemoryHybridSearch hybridSearch,
      PersonalMemoryEventPublisher eventPublisher) {
    this.mapper = mapper;
    this.conversations = conversations;
    this.ownerLocks = ownerLocks;
    this.hybridSearch = hybridSearch;
    this.eventPublisher = eventPublisher;
    this.mutations = new PersonalMemoryMutations(mapper);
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
    PersonalMemory previous = mutations.result(owner, op, fingerprint, PersonalMemory.class);
    if (previous != null) {
      return previous;
    }
    if (mapper.update(owner, target, revision, text) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    mutations.invalidateAllEvidence(owner, null);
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
    PersonalMemory previous = mutations.result(owner, op, hash, PersonalMemory.class);
    if (previous != null) {
      return previous;
    }
    mutations.invalidateAllEvidence(owner, null);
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
    Integer previous = mutations.result(owner, op, hash, Integer.class);
    if (previous != null) {
      return previous;
    }
    mutations.invalidateAllEvidence(owner, null);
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
    return mutations.settings(owner);
  }

  @Override
  @Transactional
  public MemorySettings settings(String owner, String operation, long revision, boolean enabled) {
    String op = uuid(operation);
    lock(owner);
    String hash = hash("settings:" + revision + ":" + enabled);
    MemorySettings previous = mutations.result(owner, op, hash, MemorySettings.class);
    if (previous != null) {
      return previous;
    }
    mapper.initialize(owner);
    if (mapper.updateSettings(owner, revision, enabled) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    mutations.invalidateAllEvidence(owner, null);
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
    return observeReceipt(lease, evidence).outcome();
  }

  @Override
  @Transactional
  public PreferenceReceipt observeReceipt(RunLease lease, PreferenceEvidence evidence) {
    MemoryEvidenceSource source = lockRun(lease);
    MemoryMutationResult result = mutations.observe(source, evidence);
    publishToolEvent(source, result);
    return result.receipt();
  }

  PreferenceOutcome saveFromReview(MemoryEvidenceSource source, PreferenceEvidence evidence) {
    return mutations.observe(source, evidence).receipt().outcome();
  }

  MemoryMutationResult saveFromReviewMutation(
      MemoryEvidenceSource source, PreferenceEvidence evidence) {
    return mutations.observe(source, evidence);
  }

  PreferenceOutcome observePending(MemoryEvidenceSource source, PreferenceEvidence evidence) {
    return mutations.observePending(source, evidence).receipt().outcome();
  }

  MemoryMutationResult observePendingMutation(
      MemoryEvidenceSource source, PreferenceEvidence evidence) {
    return mutations.observePending(source, evidence);
  }

  void confirm(
      MemoryEvidenceSource source,
      PreferenceEvidence evidence,
      PendingPreferenceCandidate earlier) {
    mutations.confirm(source, evidence, earlier);
  }

  MemoryMutationResult confirmMutation(
      MemoryEvidenceSource source,
      PreferenceEvidence evidence,
      PendingPreferenceCandidate earlier) {
    return mutations.confirm(source, evidence, earlier);
  }

  void retireDuplicate(String owner, PersonalMemory memory) {
    mutations.retireDuplicate(owner, memory);
  }

  @Override
  @Transactional
  public PreferenceOutcome correct(
      RunLease lease, String id, long revision, PreferenceEvidence evidence) {
    return correctReceipt(lease, id, revision, evidence).outcome();
  }

  @Override
  @Transactional
  public PreferenceReceipt correctReceipt(
      RunLease lease, String id, long revision, PreferenceEvidence evidence) {
    MemoryEvidenceSource source = lockRun(lease);
    MemoryMutationResult result = mutations.correct(source, id, revision, evidence);
    publishToolEvent(source, result);
    return result.receipt();
  }

  PreferenceOutcome correct(
      MemoryEvidenceSource source, String id, long revision, PreferenceEvidence evidence) {
    return mutations.correct(source, id, revision, evidence).receipt().outcome();
  }

  MemoryMutationResult correctMutation(
      MemoryEvidenceSource source, String id, long revision, PreferenceEvidence evidence) {
    return mutations.correct(source, id, revision, evidence);
  }

  @Override
  @Transactional
  public PreferenceOutcome forget(RunLease lease, String id, long revision) {
    return forgetReceipt(lease, id, revision).outcome();
  }

  @Override
  @Transactional
  public PreferenceReceipt forgetReceipt(RunLease lease, String id, long revision) {
    MemoryEvidenceSource source = lockRun(lease);
    MemoryMutationResult result = mutations.forget(source, id, revision);
    publishToolEvent(source, result);
    return result.receipt();
  }

  PreferenceOutcome forget(MemoryEvidenceSource source, String id, long revision) {
    return mutations.forget(source, id, revision).receipt().outcome();
  }

  MemoryMutationResult forgetMutation(MemoryEvidenceSource source, String id, long revision) {
    return mutations.forget(source, id, revision);
  }

  boolean alreadyHandled(MemoryEvidenceSource source, String action, String target) {
    return mutations.alreadyHandled(source, action, target);
  }

  private void publishToolEvent(MemoryEvidenceSource source, MemoryMutationResult result) {
    if (eventPublisher != null && result.eventItem() != null) {
      eventPublisher.publishToolMutation(
          source.conversationId(), source.taskId(), result.eventItem());
    }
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

  private void lock(String owner) {
    if (!ownerLocks.lockOwner(LOCK_SCOPE, owner)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }
}
