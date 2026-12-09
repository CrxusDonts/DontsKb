package com.donts.backend.agent.infrastructure.persistence.approval;

import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * 审批与用户交互提案及其决策幂等记录的 MyBatis Mapper。
 */
@Mapper
public interface ApprovalMapper {
  /** {@code agent_proposals} 完整业务字段显式投影，禁止 {@code SELECT *}。 */
  String PROPOSAL_COLUMNS =
      "id,task_id,owner_id,run_id,goal_revision,call_id,kind,target_id,base_revision,summary,digest,status,body,asset_id,receipt,response,expires_at,delivery_id,auto_approved,updated_at";

  /** 带表别名 {@code p} 的 {@code agent_proposals} 完整业务字段显式投影。 */
  String ALIASED_PROPOSAL_COLUMNS =
      "p.id,p.task_id,p.owner_id,p.run_id,p.goal_revision,p.call_id,p.kind,p.target_id,p.base_revision,p.summary,p.digest,p.status,p.body,p.asset_id,p.receipt,p.response,p.expires_at,p.delivery_id,p.auto_approved,p.updated_at";

  @Select(
      "SELECT DISTINCT p.task_id FROM agent_proposals p JOIN agent_tasks t ON t.id=p.task_id WHERE p.status='pending' AND p.expires_at<=clock_timestamp() AND t.status='waiting_confirmation' LIMIT 50")
  List<String> expiredTasks();

  @Select(
      "SELECT " + PROPOSAL_COLUMNS + " FROM agent_proposals WHERE owner_id=#{owner} AND id=#{id}")
  ProposalRow get(String owner, String id);

  @Select(
      "SELECT "
          + PROPOSAL_COLUMNS
          + " FROM agent_proposals WHERE task_id=#{task} AND goal_revision=#{revision} AND call_id=#{call}")
  ProposalRow byCall(String task, long revision, String call);

  @Insert(
      "INSERT INTO agent_proposals(id,task_id,owner_id,run_id,goal_revision,call_id,kind,target_id,base_revision,summary,digest,status,body,delivery_id) VALUES(#{id},#{taskId},#{ownerId},#{runId},#{goalRevision},#{callId},#{kind},#{targetId},#{baseRevision},#{summary},#{digest},'pending',#{body},#{deliveryId})")
  void insert(ProposalRow row);

  @Insert(
      "INSERT INTO agent_proposals(id,task_id,owner_id,run_id,goal_revision,call_id,kind,target_id,base_revision,summary,digest,status,body,delivery_id,expires_at) VALUES(#{id},#{taskId},#{ownerId},#{runId},#{goalRevision},#{callId},#{kind},#{targetId},#{baseRevision},#{summary},#{digest},'pending',#{body},#{deliveryId},now() + interval '24 hours')")
  void insertUserInput(ProposalRow row);

  @Update("UPDATE agent_proposals SET grant_id=#{grant} WHERE id=#{id} AND status='applied'")
  void usedGrant(String id, String grant);

  @Update(
      "UPDATE agent_proposals SET body=NULL,asset_id=#{asset} WHERE id=#{id} AND body IS NOT NULL")
  void offload(String id, String asset);

  @Update(
      "UPDATE agent_proposals SET status=#{status},receipt=CAST(#{receipt} AS jsonb),updated_at=now() WHERE id=#{id} AND status='pending'")
  void resolve(String id, String status, String receipt);

  @Update(
      "UPDATE agent_proposals SET status=#{status},receipt=CAST(#{receipt} AS jsonb),auto_approved=true,updated_at=now() WHERE id=#{id} AND status='pending'")
  void resolveAutoApproved(String id, String status, String receipt);

  @Update(
      "UPDATE agent_proposals SET auto_approved=true,updated_at=now() WHERE id=#{id} AND status='pending'")
  void markAutoApproved(String id);

  @Select(
      "SELECT "
          + PROPOSAL_COLUMNS
          + " FROM agent_proposals WHERE owner_id=#{owner} AND task_id=#{task} AND goal_revision=#{revision} AND kind='mcp_action' AND status='pending' AND auto_approved=true ORDER BY created_at,id LIMIT 100")
  List<ProposalRow> listAutoApprovedPendingMcpActions(String owner, String task, long revision);

  @Update(
      "UPDATE agent_proposals SET status=#{status},receipt=CAST(#{receipt} AS jsonb),response=CAST(#{response} AS jsonb),updated_at=now() WHERE id=#{id} AND status='pending'")
  void resolveWithResponse(String id, String status, String receipt, String response);

  @Update(
      "UPDATE agent_proposals SET status=#{status},updated_at=now() WHERE task_id=#{task} AND status='pending'")
  void invalidate(String task, String status);

  @Select(
      """
      SELECT id,task_id,kind,target_id,base_revision,goal_revision,summary,digest,status,expires_at,
             receipt,delivery_id,auto_approved,updated_at,call_id,response
        FROM agent_proposals WHERE task_id=#{task} ORDER BY created_at,id LIMIT 200
      """)
  List<ProposalRow> list(String task);

  @Select(
      """
      SELECT jsonb_build_object('connectionId', c.id, 'resource', g.resource)::text
      FROM agent_mcp_business_grants g
      JOIN agent_mcp_connections c ON c.id = g.connection_id AND c.owner_id = g.owner_id
      WHERE g.owner_id = #{owner} AND g.id = #{grant}
        AND g.revoked_at IS NULL AND c.revoked_at IS NULL
        AND c.tested_at IS NOT NULL AND c.error_code IS NULL
        AND g.catalog_hash = encode(sha256(convert_to(c.catalog::text, 'UTF8')), 'hex')
        AND EXISTS (
          SELECT 1 FROM agent_task_mcp_business_access s
          WHERE s.owner_id = g.owner_id AND s.grant_id = g.id AND s.task_id = #{task}
            AND s.goal_revision = #{revision} AND s.catalog_hash = g.catalog_hash
        )
      """)
  String mcpAccessResponse(String owner, String task, long revision, String grant);

  /** 已有正式写入回执的编辑段释放名额；未决、失败和其他类型的提案保留原任务限额。 */
  @Select(
      """
      SELECT count(*) >= 10 FROM agent_proposals
       WHERE task_id=#{task}
         AND (kind='document_edit' AND status='applied'
              AND receipt->>'action'=kind AND receipt->>'targetId'=target_id
              AND jsonb_typeof(receipt->'segment')='object') IS NOT TRUE
      """)
  boolean proposalQuotaReached(String task);

  @Select(
      "SELECT EXISTS(SELECT 1 FROM agent_proposals WHERE task_id=#{task} AND goal_revision=#{revision} AND status IN ('pending','executing','unknown'))")
  boolean pending(String task, long revision);

  @Select(
      "SELECT "
          + ALIASED_PROPOSAL_COLUMNS
          + " FROM agent_idempotency_operations o JOIN agent_proposals p ON p.id=o.receipt->>'proposalId' AND p.owner_id=o.owner_id WHERE o.owner_id=#{owner} AND o.scope='approval_action' AND o.scope_key='' AND o.operation_id=#{operation}")
  ProposalRow operation(String owner, String operation);

  @Select(
      "SELECT fingerprint FROM agent_idempotency_operations WHERE owner_id=#{owner} AND scope='approval_action' AND scope_key='' AND operation_id=#{operation}")
  String fingerprint(String owner, String operation);

  @Insert(
      "INSERT INTO agent_idempotency_operations(owner_id,scope,scope_key,operation_id,fingerprint,receipt) VALUES(#{owner},'approval_action','',#{operation},CAST(#{action} AS text) || ':' || CAST(#{digest} AS text),jsonb_build_object('proposalId',CAST(#{proposal} AS text)))")
  void record(String owner, String operation, String proposal, String action, String digest);
}
