export default async connection => {
  await connection.query(`
  ALTER TABLE saas_payment DROP CONSTRAINT saas_payment_status_check;
  ALTER TABLE saas_payment ADD CONSTRAINT saas_payment_status_check CHECK (status IN ('applied','review','resolved'));
  -- Store the role name instead of its route list, so a role gains new screens when the extension is updated.
  UPDATE admin_user SET roles = CASE WHEN roles LIKE '%captureOrder%' THEN 'role:accountant'
    WHEN roles LIKE '%createShipment%' THEN 'role:support' ELSE 'role:viewer' END
    WHERE roles <> '*' AND roles NOT LIKE 'role:%';
  `);
};
