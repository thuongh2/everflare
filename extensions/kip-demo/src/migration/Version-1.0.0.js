export default async connection => {
  await connection.query(`
    CREATE TABLE kip_setup (organization_id INT PRIMARY KEY REFERENCES saas_organization ON DELETE CASCADE, staff JSONB NOT NULL, stores JSONB NOT NULL);
    CREATE TABLE kip_week (organization_id INT NOT NULL REFERENCES saas_organization ON DELETE CASCADE, store VARCHAR(20) NOT NULL, week DATE NOT NULL, cells JSONB NOT NULL, saved_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (organization_id, store, week));`);
};
