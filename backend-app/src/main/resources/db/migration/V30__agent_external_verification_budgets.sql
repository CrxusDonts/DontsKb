-- Explicit receipt verification authorizes one separately bounded read; original task usage is retained.
ALTER TABLE agent_external_operations ADD COLUMN verification_requests integer NOT NULL DEFAULT 0 CHECK(verification_requests BETWEEN 0 AND 20);
ALTER TABLE agent_external_operations ADD COLUMN verification_millis bigint NOT NULL DEFAULT 0 CHECK(verification_millis=verification_requests::bigint*60000);
