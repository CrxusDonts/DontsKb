package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import java.util.List;
import org.apache.ibatis.annotations.*;

/** 会话工作集和事实只持久化非秘密业务引用。 */
@Mapper
public interface ConversationWorkingSetMapper {
  @Select(
      "SELECT jsonb_build_object('kind','proposal','objectId',p.id,'proposalKind',p.kind,'targetId',p.target_id,'title',p.summary,'status',p.status,'receiptId',p.receipt->>'operationId','taskId',p.task_id,'goalRevision',p.goal_revision,'touchedAt',p.updated_at)::text FROM agent_proposals p JOIN agent_tasks t ON t.id=p.task_id AND t.owner_id=p.owner_id WHERE p.owner_id=#{owner} AND t.conversation_id=#{conversation} AND p.status IN ('applied','rejected','conflicted','expired','cancelled') UNION ALL SELECT jsonb_build_object('kind','code_artifact','objectId',v.artifact_id,'title',v.payload->'manifest'->>'title','revision',v.version,'taskId',v.task_id,'goalRevision',v.goal_revision,'touchedAt',v.created_at)::text FROM agent_code_versions v JOIN agent_tasks t ON t.id=v.task_id AND t.owner_id=v.owner_id WHERE v.owner_id=#{owner} AND t.conversation_id=#{conversation} AND v.state='published'")
  List<String> products(String owner, String conversation);

  @Select(
      "SELECT jsonb_build_object('kind',CASE WHEN m.document_id IS NOT NULL THEN 'document' WHEN m.capture_id IS NOT NULL THEN 'capture' ELSE 'material' END,'objectId',COALESCE(m.document_id,m.capture_id,m.id),'title',m.title,'revision',m.revision,'taskId',m.task_id,'goalRevision',0,'materialId',m.id,'touchedAt',m.last_touched_at)::text FROM agent_task_materials m JOIN agent_tasks t ON t.id=m.task_id AND t.owner_id=m.owner_id WHERE m.owner_id=#{owner} AND t.conversation_id=#{conversation} ORDER BY m.last_touched_at,m.id")
  List<String> materials(String owner, String conversation);

  @Select(
      "SELECT jsonb_build_object('kind','document','objectId',document_id,'title',title,'revision',revision,'taskId',task_id,'goalRevision',goal_revision,'touchedAt',touched_at)::text FROM agent_conversation_document_reads WHERE owner_id=#{owner} AND conversation_id=#{conversation} ORDER BY touched_at,task_id,document_id")
  List<String> reads(String owner, String conversation);

  @Insert(
      "INSERT INTO agent_conversation_document_reads(owner_id,conversation_id,task_id,goal_revision,document_id,title,revision) VALUES(#{l.ownerId},#{l.conversationId},#{l.taskId},#{l.goalRevision},#{id},#{title},#{revision}) ON CONFLICT(owner_id,task_id,goal_revision,document_id) DO UPDATE SET title=excluded.title,revision=excluded.revision,touched_at=clock_timestamp()")
  void record(
      @Param("l") ExecutionLease lease,
      @Param("id") String document,
      @Param("title") String title,
      @Param("revision") long revision);

  @Select(
      "SELECT snapshot::text FROM agent_task_context_snapshots WHERE owner_id=#{owner} AND task_id=#{task} AND goal_revision=#{goal}")
  String frozen(String owner, String task, long goal);

  @Insert(
      "INSERT INTO agent_task_context_snapshots(owner_id,task_id,goal_revision,snapshot) VALUES(#{owner},#{task},#{goal},CAST(#{json} AS jsonb)) ON CONFLICT(owner_id,task_id,goal_revision) DO NOTHING")
  void freeze(String owner, String task, long goal, String json);
}
