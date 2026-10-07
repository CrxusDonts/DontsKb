-- Retire unused legacy execution checkpoints; current Task, message, proposal and Pi data remain.
DROP TABLE "agent_checkpoints";--> statement-breakpoint
DROP TABLE "agent_checkpoint_entries";
