export default connection =>
  connection.query(`
  CREATE TABLE IF NOT EXISTS vn_role (
    key VARCHAR(20) PRIMARY KEY, name VARCHAR(60) NOT NULL, perms TEXT[] NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
  CREATE UNIQUE INDEX IF NOT EXISTS vn_role_name ON vn_role (lower(name));
  COMMENT ON TABLE vn_role IS 'Admin roles an owner made. The rights are listed in services/access.js.';
  CREATE TABLE IF NOT EXISTS vn_staff_link (
    admin_user_id INT PRIMARY KEY REFERENCES admin_user (admin_user_id) ON DELETE CASCADE, token_hash CHAR(64) NOT NULL UNIQUE, expires_at TIMESTAMPTZ NOT NULL);
  ALTER TABLE admin_user ADD COLUMN IF NOT EXISTS vn_waiting BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE admin_user ADD COLUMN IF NOT EXISTS vn_tokens_from TIMESTAMPTZ;
  COMMENT ON COLUMN admin_user.vn_tokens_from IS 'Tokens given before this moment are refused.';

  -- An account made without a role (EverShop's command line) used to be an owner. Now only the first one is.
  ALTER TABLE admin_user ALTER COLUMN roles SET DEFAULT 'role:viewer';
  CREATE OR REPLACE FUNCTION vn_first_owner() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM admin_user WHERE roles = '*') THEN NEW.roles := '*'; END IF;
    RETURN NEW;
  END $$;
  DROP TRIGGER IF EXISTS vn_first_owner ON admin_user;
  CREATE TRIGGER vn_first_owner BEFORE INSERT ON admin_user FOR EACH ROW EXECUTE FUNCTION vn_first_owner();
`);
