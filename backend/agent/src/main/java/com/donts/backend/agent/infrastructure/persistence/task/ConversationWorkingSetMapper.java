package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.RunLease;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 会话工作集和可引用事实只持久化非秘密业务引用（输出强类型 WorkRefSummary JSON）。
 */
@Mapper
public interface ConversationWorkingSetMapper {
  @Select(
      "SELECT jsonb_build_object("
          + "'ref',jsonb_build_object('refType','proposal','proposalId',p.id,'proposalKind',p.kind,'targetId',p.target_id),"
          + "'title',p.summary,'status',p.status,'sourceTaskId',p.task_id,'goalRevision',p.goal_revision,'touchedAt',p.updated_at"
          + ")::text "
          + "FROM agent_proposals p JOIN agent_tasks t ON t.id=p.task_id AND t.owner_id=p.owner_id "
          + "WHERE p.owner_id=#{owner} AND t.conversation_id=#{conversation} "
          + "AND t.superseded_by_task_id IS NULL "
          + "AND p.status IN ('applied','rejected','conflicted','expired','cancelled') "
          + "ORDER BY p.updated_at,p.id")
  List<String> products(String owner, String conversation);

  @Select(
      "SELECT jsonb_build_object("
          + "'ref',jsonb_build_object('refType','material','sourceTaskId',m.task_id,'materialId',m.id,'sha256',m.sha256),"
          + "'title',m.title,'versionLabel','r'||m.revision,'sourceTaskId',m.task_id,'goalRevision',0,'touchedAt',m.last_touched_at,"
          + "'sourceUrl',m.card_json->>'url'"
          + ")::text "
          + "FROM agent_task_materials m JOIN agent_tasks t ON t.id=m.task_id AND t.owner_id=m.owner_id "
          + "WHERE m.owner_id=#{owner} AND t.conversation_id=#{conversation} "
          + "AND t.superseded_by_task_id IS NULL "
          + "ORDER BY m.last_touched_at,m.id")
  List<String> materials(String owner, String conversation);

  @Select(
      "SELECT jsonb_build_object("
          + "'ref',jsonb_build_object('refType','document','documentId',r.document_id,'revision',r.revision),"
          + "'title',r.title,'versionLabel','r'||r.revision,'sourceTaskId',r.task_id,'goalRevision',r.goal_revision,'touchedAt',r.touched_at"
          + ")::text "
          + "FROM agent_conversation_document_reads r "
          + "JOIN agent_tasks t ON t.id=r.task_id AND t.owner_id=r.owner_id "
          + "WHERE r.owner_id=#{owner} AND r.conversation_id=#{conversation} "
          + "AND t.superseded_by_task_id IS NULL "
          + "ORDER BY r.touched_at,r.task_id,r.document_id")
  List<String> reads(String owner, String conversation);

  @Select(
      "SELECT jsonb_build_object("
          + "'ref',jsonb_build_object('refType','output','sourceTaskId',wo.task_id,'outputId',wo.id,'version',wo.version,'sha256',wo.sha256,'relativePath',wo.relative_path),"
          + "'title',wo.file_name,'versionLabel','v'||wo.version,'status',wo.role,'sourceTaskId',wo.task_id,'goalRevision',wo.goal_revision,'touchedAt',wo.updated_at"
          + ")::text "
          + "FROM agent_workspace_outputs wo "
          + "JOIN agent_tasks t ON t.id=wo.task_id AND t.owner_id=wo.owner_id "
          + "WHERE wo.owner_id=#{owner} AND wo.conversation_id=#{conversation} "
          + "AND t.superseded_by_task_id IS NULL "
          + "ORDER BY wo.updated_at,wo.id")
  List<String> outputs(String owner, String conversation);

  @Insert(
      "INSERT INTO agent_conversation_document_reads(owner_id,conversation_id,task_id,goal_revision,document_id,title,revision) VALUES(#{l.ownerId},#{l.conversationId},#{l.taskId},#{l.goalRevision},#{id},#{title},#{revision}) ON CONFLICT(owner_id,task_id,goal_revision,document_id) DO UPDATE SET title=excluded.title,revision=excluded.revision,touched_at=clock_timestamp()")
  void record(
      @Param("l") RunLease lease,
      @Param("id") String document,
      @Param("title") String title,
      @Param("revision") long revision);

  @Select(
      "SELECT context_snapshot::text FROM agent_task_revisions WHERE owner_id=#{owner} AND task_id=#{task} AND goal_revision=#{goal} AND context_snapshot IS NOT NULL")
  String frozen(String owner, String task, long goal);

  @Insert(
      "INSERT INTO agent_task_revisions(owner_id,task_id,goal_revision,context_snapshot) VALUES(#{owner},#{task},#{goal},CAST(#{json} AS jsonb)) ON CONFLICT(task_id,goal_revision) DO UPDATE SET context_snapshot=COALESCE(agent_task_revisions.context_snapshot,EXCLUDED.context_snapshot),updated_at=now() WHERE agent_task_revisions.owner_id=EXCLUDED.owner_id")
  void freeze(String owner, String task, long goal, String json);
}
