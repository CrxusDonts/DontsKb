ALTER TABLE knowledge_documents ADD COLUMN trashed_at timestamptz;

CREATE INDEX knowledge_documents_owner_trashed_idx
    ON knowledge_documents(owner_id, trashed_at DESC, id)
    WHERE trashed_at IS NOT NULL;
