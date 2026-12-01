package com.donts.backend.agent.infrastructure.persistence.capture;

import com.donts.backend.agent.application.capture.dto.CaptureGrantView;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface CaptureGrantMapper {
  @Select(
      "SELECT id,conversation_id,action,resource_scope,created_at,expires_at,revoked_at,session_digest=#{session} AS current_device FROM agent_capture_grants WHERE owner_id=#{owner} AND conversation_id=#{conversation} ORDER BY created_at DESC LIMIT 100")
  List<CaptureGrantView> list(String owner, String conversation, String session);

  @Insert(
      "INSERT INTO agent_capture_grants(id,owner_id,conversation_id,session_digest,action,resource_scope,expires_at) VALUES(#{id},#{owner},#{conversation},#{session},'create_capture_note','new-inbox-text',now()+#{seconds}*interval '1 second') ON CONFLICT(id) DO NOTHING")
  int insert(String id, String owner, String conversation, String session, int seconds);

  @Select("SELECT conversation_id FROM agent_capture_grants WHERE owner_id=#{owner} AND id=#{id}")
  String conversation(String owner, String id);

  @Update(
      "UPDATE agent_capture_grants SET revoked_at=COALESCE(revoked_at,clock_timestamp()) WHERE owner_id=#{owner} AND id=#{id}")
  void revoke(String owner, String id);

  @Select(
      "SELECT g.id FROM agent_capture_grants g JOIN agent_tasks t ON t.id=#{task} WHERE g.owner_id=#{owner} AND g.conversation_id=t.conversation_id AND g.session_digest=#{session} AND g.created_at<=t.created_at AND NOT EXISTS (SELECT 1 FROM agent_schedule_occurrences o WHERE o.task_id=t.id) AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp() ORDER BY g.created_at DESC LIMIT 1 FOR UPDATE OF g")
  String active(String owner, String task, String session);
}
