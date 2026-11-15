package com.donts.backend.agent.infrastructure.persistence.mcp;

import com.donts.backend.agent.application.mcp.dto.ExternalActionLease;
import java.util.List;
import org.apache.ibatis.annotations.*;

@Mapper
public interface ExternalActionMapper {
  @Insert(
      "INSERT INTO agent_external_operations(proposal_id,owner_id,task_id,connection_id,session_digest,status) VALUES(#{proposal},#{owner},#{task},#{connection},#{session},'queued')")
  void enqueue(String proposal, String owner, String task, String connection, String session);

  @Select(
      "SELECT proposal_id,owner_id,task_id,connection_id,session_digest,fencing,mode FROM agent_external_operations WHERE status IN ('queued','checking') ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1")
  ExternalActionLease candidate();

  @Update(
      "UPDATE agent_external_operations SET status='dispatching',fencing=fencing+1,lease_until=clock_timestamp()+interval '60 seconds',attempts=attempts+1,updated_at=clock_timestamp() WHERE proposal_id=#{id} AND attempts<20")
  int claim(String id);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      "SELECT proposal_id,owner_id,task_id,connection_id,session_digest,fencing,mode FROM agent_external_operations WHERE owner_id=#{l.ownerId} AND proposal_id=#{l.proposalId} AND fencing=#{l.fencing} AND status='dispatching' AND lease_until>clock_timestamp()")
  ExternalActionLease live(@Param("l") ExternalActionLease l);

  @Update(
      "UPDATE agent_external_operations SET status='checking',mode='lookup',session_digest=#{session},updated_at=clock_timestamp() WHERE owner_id=#{owner} AND proposal_id=#{id} AND status='unknown' AND attempts<20")
  int reconcile(String owner, String id, String session);

  @Select(
      "SELECT proposal_id,owner_id,task_id,connection_id,session_digest,fencing,mode FROM agent_external_operations WHERE status='dispatching' AND lease_until<=clock_timestamp() LIMIT 50")
  List<ExternalActionLease> expiring();

  @Update(
      "UPDATE agent_external_operations SET status='unknown',lease_until=NULL,updated_at=clock_timestamp() WHERE status='dispatching' AND lease_until<=clock_timestamp()")
  int expire();

  @Update(
      "UPDATE agent_external_operations SET status='rejected',receipt=CAST(#{reason} AS jsonb),lease_until=NULL,updated_at=clock_timestamp() WHERE proposal_id=#{l.proposalId} AND owner_id=#{l.ownerId} AND fencing=#{l.fencing} AND mode='write' AND status IN ('dispatching','unknown')")
  int rejectBeforeDispatch(ExternalActionLease l, String reason);

  @Update(
      "UPDATE agent_proposals SET status='unknown',updated_at=clock_timestamp() WHERE status='executing' AND id IN (SELECT proposal_id FROM agent_external_operations WHERE status='unknown')")
  void expiredProposals();

  @Update(
      "UPDATE agent_external_operations SET status=#{state},receipt=CAST(#{receipt} AS jsonb),lease_until=NULL,updated_at=clock_timestamp() WHERE proposal_id=#{l.proposalId} AND owner_id=#{l.ownerId} AND fencing=#{l.fencing} AND status='dispatching' AND lease_until>clock_timestamp()")
  int finish(ExternalActionLease l, String state, String receipt);

  @Update(
      "UPDATE agent_proposals SET status=#{state},receipt=CAST(#{receipt} AS jsonb),updated_at=clock_timestamp() WHERE id=#{id} AND status IN ('pending','executing','unknown')")
  void proposal(String id, String state, String receipt);

  @Select(
      "SELECT EXISTS(SELECT 1 FROM agent_proposals WHERE task_id=#{task} AND status IN ('executing','unknown'))")
  boolean unresolved(String task);

  @Update(
      "UPDATE agent_runs SET tool_calls=tool_calls+1,active_millis=active_millis+60000 WHERE id=#{run} AND (SELECT COALESCE(sum(tool_calls),0) FROM agent_runs r WHERE r.task_id=agent_runs.task_id AND r.budget_epoch=agent_runs.budget_epoch)<agent_budget_limit(agent_runs.task_id,'tools') AND (SELECT COALESCE(sum(active_millis),0) FROM agent_runs r WHERE r.task_id=agent_runs.task_id AND r.budget_epoch=agent_runs.budget_epoch)<=agent_budget_limit(agent_runs.task_id,'millis')-60000")
  int reserve(String run);

  @Update(
      "UPDATE agent_external_operations SET write_started_at=clock_timestamp(),write_reserved_millis=60000,write_settled=false WHERE proposal_id=#{l.proposalId} AND owner_id=#{l.ownerId} AND fencing=#{l.fencing} AND status='dispatching' AND mode='write' AND write_reserved_millis=0")
  int beginWriteReservation(@Param("l") ExternalActionLease lease);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      "UPDATE agent_external_operations SET write_settled=true WHERE proposal_id=#{l.proposalId} AND owner_id=#{l.ownerId} AND fencing=#{l.fencing} AND write_started_at IS NOT NULL AND write_reserved_millis>0 AND NOT write_settled RETURNING CASE WHEN #{beforeDispatch} THEN write_reserved_millis ELSE GREATEST(0,write_reserved_millis-LEAST(write_reserved_millis,GREATEST(0,EXTRACT(EPOCH FROM(clock_timestamp()-write_started_at))*1000)::bigint)) END")
  Long settleWriteReservation(
      @Param("l") ExternalActionLease lease, @Param("beforeDispatch") boolean beforeDispatch);

  @Update(
      "UPDATE agent_runs SET active_millis=active_millis-#{refund} WHERE id=#{run} AND active_millis>=#{refund}")
  int refundWriteReservation(@Param("run") String run, @Param("refund") long refund);

  @Update(
      "UPDATE agent_external_operations SET verification_requests=verification_requests+1,verification_millis=verification_millis+60000 WHERE proposal_id=#{l.proposalId} AND owner_id=#{l.ownerId} AND fencing=#{l.fencing} AND status='dispatching' AND lease_until>clock_timestamp() AND verification_requests<20")
  int reserveVerification(@Param("l") ExternalActionLease lease);
}
