-- 收集授权为有期限、可撤销、绑定发起设备的产品记录，不由框架权限状态替代。
ALTER TABLE captures DROP CONSTRAINT captures_source_check;
ALTER TABLE captures ADD CONSTRAINT captures_source_check CHECK(source IN ('web','cli','extension','agent'));
ALTER TABLE agent_tasks DROP CONSTRAINT agent_tasks_kind_check;
ALTER TABLE agent_tasks ADD CONSTRAINT agent_tasks_kind_check CHECK(kind IN ('answer','research','edit','collect'));
ALTER TABLE agent_proposals DROP CONSTRAINT agent_proposals_kind_check;
ALTER TABLE agent_proposals ADD CONSTRAINT agent_proposals_kind_check CHECK(kind IN ('document_edit','capture_note'));
CREATE TABLE agent_capture_grants (
 id varchar(36) PRIMARY KEY, owner_id varchar(36) NOT NULL,
 conversation_id varchar(36) NOT NULL, session_digest varchar(64) NOT NULL,
 action varchar(32) NOT NULL CHECK(action='create_capture_note'),
 resource_scope varchar(32) NOT NULL CHECK(resource_scope='new-inbox-text'),
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
 revoked_at timestamptz, UNIQUE(owner_id,id),
 FOREIGN KEY(conversation_id,owner_id) REFERENCES agent_conversations(id,owner_id),
 CHECK(expires_at>created_at AND expires_at<=created_at+interval '1 hour')
);
CREATE INDEX agent_capture_grants_active ON agent_capture_grants(owner_id,conversation_id,session_digest) WHERE revoked_at IS NULL;
ALTER TABLE agent_proposals ADD COLUMN grant_id varchar(36) REFERENCES agent_capture_grants(id);
ALTER TABLE agent_task_materials ALTER COLUMN document_id DROP NOT NULL;
ALTER TABLE agent_task_materials ADD COLUMN capture_id varchar(36);
ALTER TABLE agent_task_materials ADD CONSTRAINT agent_material_source CHECK((document_id IS NULL)<>(capture_id IS NULL));
CREATE UNIQUE INDEX agent_material_capture ON agent_task_materials(task_id,capture_id) WHERE capture_id IS NOT NULL;
