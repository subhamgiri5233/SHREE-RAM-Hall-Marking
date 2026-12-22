/**
 * Secure Interactive CLI Script to create the first OWNER account.
 * No hardcoded credentials exist anywhere in source code.
 *
 * Usage: npm run create-owner
 */
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { ALL_PERMISSIONS, USER_ROLES } from '@shree-ram/shared';
import { connectDatabase, disconnectDatabase } from '../src/database/connection.js';
import { env } from '../src/config/env.js';
import { UserModel } from '../src/database/models/index.js';
import { hashPassword } from '../src/utils/crypto.js';

async function promptHidden(promptText: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input, output });
    output.write(promptText);
    const stdin = process.stdin;
    const onData = (char: Buffer) => {
      const s = char.toString('utf8');
      if (s === '\n' || s === '\r' || s === '\u0004') {
        stdin.off('data', onData);
      } else {
        output.write('\x1B[2K\x1B[200D' + promptText + '*'.repeat(rl.line.length));
      }
    };
    stdin.on('data', onData);
    rl.question('').then((ans) => {
      stdin.off('data', onData);
      rl.close();
      output.write('\n');
      resolve(ans);
    });
  });
}

async function main() {
  console.log('\n=== SHREE RAM HALL MARKING — Create Owner Account ===\n');
  const rl = readline.createInterface({ input, output });

  const name = (await rl.question('Full Name: ')).trim();
  const username = (await rl.question('Username (lowercase): ')).trim().toLowerCase();
  const email = (await rl.question('Email Address: ')).trim().toLowerCase();
  const phone = (await rl.question('Phone (optional): ')).trim();
  rl.close();

  const password = await promptHidden('Password (min 12 chars): ');
  const confirm = await promptHidden('Confirm Password: ');

  if (!name || !username || !email) {
    console.error('Error: Name, username, and email are required.');
    process.exit(1);
  }
  if (password.length < 12) {
    console.error('Error: Password must be at least 12 characters long.');
    process.exit(1);
  }
  if (password !== confirm) {
    console.error('Error: Passwords do not match.');
    process.exit(1);
  }

  await connectDatabase(env.MONGO_URI);
  try {
    const existing = await UserModel.findOne({ $or: [{ username }, { email }] });
    if (existing) {
      console.error(`Error: Account already exists with username "${username}" or email "${email}".`);
      process.exit(1);
    }
    const passwordHash = await hashPassword(password);
    const owner = await UserModel.create({
      name,
      username,
      email,
      phone,
      passwordHash,
      role: USER_ROLES.OWNER,
      permissions: ALL_PERMISSIONS,
      isActive: true,
      mustChangePassword: false,
    });
    console.log(`\nSuccess! Owner account created with ID: ${owner._id} (${owner.username})`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error('Failed to create owner:', err);
  process.exit(1);
});
