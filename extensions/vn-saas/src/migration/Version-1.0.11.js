export default async connection => {
  // What customers read instead of the key, for example "Nhân viên" for nhan_vien.
  await connection.query('ALTER TABLE saas_plan_feature ADD COLUMN IF NOT EXISTS label VARCHAR(100)');
};
