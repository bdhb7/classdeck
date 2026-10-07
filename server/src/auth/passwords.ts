import argon2 from 'argon2';

const OPTS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (pw: string) => argon2.hash(pw, OPTS);

export async function verifyPassword(hash: string, pw: string) {
  try {
    return await argon2.verify(hash, pw);
  } catch {
    return false;
  }
}

// Used when the email is unknown so response time doesn't reveal which accounts exist.
let dummyHash: Promise<string> | undefined;
export async function burnPasswordCheck(pw: string) {
  dummyHash ??= hashPassword('classdeck-dummy-password');
  await verifyPassword(await dummyHash, pw);
}
