// Started by entrypoint.mjs in its own process, so its database connections close before the store starts.
import { installDatabase } from './extensions/vn-saas/scripts/install-database.mjs';

const result = await installDatabase({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
process.send(result, () => process.exit(0));
