ALTER TABLE identity_accounts DROP CONSTRAINT account_username_format;
ALTER TABLE identity_accounts ADD CONSTRAINT account_username_format
    CHECK (username ~ '^[a-z][a-z0-9_.@-]{2,63}$');
