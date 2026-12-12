// Usage: pnpm admin:hash "<password>"  -> prints ADMIN_PASSWORD_HASH for your .env
import { hashPassword } from "../src/shared/auth/crypto";

const password = process.argv[2];
if (!password || password.length < 12) {
  console.error("Provide a password of at least 12 characters: pnpm admin:hash \"<password>\"");
  process.exit(1);
}
console.log(`ADMIN_PASSWORD_HASH=${hashPassword(password)}`);
