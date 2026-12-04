package com.donts.backend.agent.infrastructure.persistence.content;

import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.task.dto.RunLease;
import java.util.List;
import org.apache.ibatis.annotations.*;

/**
 * 候选头CAS、不可变版本与调用/修复账本，SQL不决定模型或授权策略。
 */
@Mapper
public interface DocumentCandidateMapper {
  @Select(
      "SELECT snapshot::text FROM agent_document_candidates WHERE id=#{id} AND owner_id=#{l.ownerId} AND task_id=#{l.taskId} AND goal_revision=#{l.goalRevision}")
  String find(@Param("l") RunLease lease, @Param("id") String id);

  @Select(
      "SELECT v.snapshot::text FROM agent_document_candidate_versions v JOIN agent_document_candidates c ON c.id=v.candidate_id WHERE c.owner_id=#{l.ownerId} AND c.task_id=#{l.taskId} AND c.goal_revision=#{l.goalRevision} AND c.id=#{id} AND v.version=#{version}")
  String findVersion(
      @Param("l") RunLease lease, @Param("id") String id, @Param("version") int version);

  @Select(
      "SELECT snapshot::text FROM agent_document_candidates WHERE owner_id=#{l.ownerId} AND task_id=#{l.taskId} AND goal_revision=#{l.goalRevision} AND target_key=#{target} AND state NOT IN ('SUBMITTED','ABANDONED')")
  String active(@Param("l") RunLease lease, @Param("target") String target);

  @Select(
      "SELECT snapshot::text FROM agent_document_candidates WHERE owner_id=#{ownerId} AND task_id=#{taskId} AND goal_revision=#{goalRevision} ORDER BY created_at,id")
  List<String> list(RunLease lease);

  @Select(
      """
      SELECT c.target_key AS document_id, (c.snapshot->'view'->>'baseRevision')::bigint AS base_revision,
             r.ref AS candidate_ref, c.snapshot->'view'->>'status' AS status,
             c.snapshot->'view'->'segment'->>'label' AS label
        FROM agent_document_candidates c JOIN agent_model_references r
          ON r.owner_id=c.owner_id AND r.task_id=c.task_id AND r.goal_revision=c.goal_revision
         AND r.kind='candidate' AND r.object_id=c.id AND r.version=c.version
       WHERE c.owner_id=#{ownerId} AND c.task_id=#{taskId} AND c.goal_revision=#{goalRevision}
         AND c.target_key!='new' AND c.state IN ('READY','INVALID')
       ORDER BY c.created_at, c.id
      """)
  List<ReviewableEdit> reviewableEdits(RunLease lease);

  @Insert(
      "INSERT INTO agent_document_candidates(id,owner_id,task_id,goal_revision,target_key,version,state,snapshot) VALUES(#{c.id},#{c.ownerId},#{c.taskId},#{c.goalRevision},#{c.targetKey},#{c.version},#{c.state},CAST(#{json} AS jsonb)) ON CONFLICT(id) DO UPDATE SET version=excluded.version,state=excluded.state,snapshot=excluded.snapshot,updated_at=now() WHERE agent_document_candidates.owner_id=excluded.owner_id AND agent_document_candidates.task_id=excluded.task_id AND agent_document_candidates.goal_revision=excluded.goal_revision AND ((agent_document_candidates.version=excluded.version-1 AND agent_document_candidates.state IN ('INVALID','READY')) OR (agent_document_candidates.version=excluded.version AND agent_document_candidates.state='READY' AND excluded.state='SUBMITTED') OR (agent_document_candidates.version=excluded.version AND agent_document_candidates.state='INVALID' AND excluded.state='STOPPED') OR (agent_document_candidates.version=excluded.version AND agent_document_candidates.state IN ('INVALID','READY','STOPPED') AND excluded.state='ABANDONED'))")
  int save(@Param("c") DocumentCandidate candidate, @Param("json") String json);

  @Update(
      """
      UPDATE agent_document_candidates c
      SET snapshot=jsonb_set(c.snapshot, '{proposalId}', to_jsonb(CAST(#{replacement} AS text))),
          updated_at=now()
      WHERE c.id=#{id} AND c.owner_id=#{l.ownerId} AND c.task_id=#{l.taskId}
        AND c.goal_revision=#{l.goalRevision} AND c.state='SUBMITTED' AND c.version=#{version}
        AND c.snapshot->>'proposalId'=#{expired}
        AND EXISTS (
          SELECT 1 FROM agent_proposals p WHERE p.id=#{expired} AND p.status='expired'
            AND p.owner_id=c.owner_id AND p.task_id=c.task_id AND p.goal_revision=c.goal_revision
        )
      """)
  int renewExpiredProposal(
      @Param("l") RunLease lease,
      @Param("id") String id,
      @Param("version") int version,
      @Param("expired") String expired,
      @Param("replacement") String replacement);

  @Insert(
      "INSERT INTO agent_document_candidate_versions(candidate_id,version,snapshot) VALUES(#{id},#{version},CAST(#{json} AS jsonb)) ON CONFLICT(candidate_id,version) DO NOTHING")
  void version(String id, int version, String json);

  @Select(
      "SELECT input_hash,result FROM agent_document_candidate_calls WHERE owner_id=#{l.ownerId} AND task_id=#{l.taskId} AND goal_revision=#{l.goalRevision} AND call_id=#{call}")
  CandidateCall call(@Param("l") RunLease lease, @Param("call") String call);

  @Insert(
      "INSERT INTO agent_document_candidate_calls(owner_id,task_id,goal_revision,call_id,input_hash,result) VALUES(#{l.ownerId},#{l.taskId},#{l.goalRevision},#{call},#{c.inputHash},#{c.result}) ON CONFLICT(task_id,goal_revision,call_id) DO NOTHING")
  void record(
      @Param("l") RunLease lease, @Param("call") String call, @Param("c") CandidateCall result);

  @Select(
      "SELECT count(*) FROM agent_document_candidate_calls WHERE owner_id=#{l.ownerId} AND task_id=#{l.taskId} AND goal_revision=#{l.goalRevision} AND input_hash=#{hash}")
  int failures(@Param("l") RunLease lease, @Param("hash") String hash);

  @Select(
      "SELECT COALESCE((SELECT repairs FROM agent_document_repair_usage WHERE owner_id=#{ownerId} AND task_id=#{taskId} AND goal_revision=#{goalRevision}),0)")
  int repairs(RunLease lease);

  @Insert(
      "INSERT INTO agent_document_repair_usage(owner_id,task_id,goal_revision,repairs) VALUES(#{l.ownerId},#{l.taskId},#{l.goalRevision},1) ON CONFLICT(task_id,goal_revision) DO UPDATE SET repairs=agent_document_repair_usage.repairs+1 WHERE agent_document_repair_usage.owner_id=excluded.owner_id AND agent_document_repair_usage.repairs<#{maximum}")
  int reserveRepair(@Param("l") RunLease lease, @Param("maximum") int maximum);

  @Select(
      "SELECT call_id,input_hash,reason FROM agent_document_candidate_decisions WHERE owner_id=#{ownerId} AND task_id=#{taskId} AND goal_revision=#{goalRevision}")
  List<CandidateDecisionRow> decisions(RunLease lease);

  @Insert(
      "INSERT INTO agent_document_candidate_decisions(owner_id,task_id,goal_revision,call_id,reason,input_hash) VALUES(#{l.ownerId},#{l.taskId},#{l.goalRevision},#{call},#{reason},'system_validation') ON CONFLICT(task_id,goal_revision,call_id) DO NOTHING")
  void decision(
      @Param("l") RunLease lease, @Param("call") String call, @Param("reason") String reason);
}
