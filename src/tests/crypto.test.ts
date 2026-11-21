import { beforeEach, describe, expect, it } from 'vitest';
import { dbClear } from '../data/db';
import { decryptJson, encryptJson, lockVault, recoverVault, setupVault, unlockVault, vault, VaultLockedError } from '../data/crypto';

const ITER = 1000; // fast for tests; production uses 600k

describe('vault encryption', () => {
  beforeEach(async () => {
    lockVault();
    await dbClear('meta');
  });

  it('encrypts and decrypts with AES-GCM bound to the record id', async () => {
    await setupVault('correct horse battery', ITER);
    const box = await encryptJson({ secret: 'passport 123' }, 'rec_1');
    expect(atob(box.ct)).not.toContain('passport');
    expect(await decryptJson(box, 'rec_1')).toEqual({ secret: 'passport 123' });
    await expect(decryptJson(box, 'rec_2')).rejects.toThrow(); // AAD mismatch: boxes cannot be swapped between records
  });

  it('uses a fresh IV for every encryption', async () => {
    await setupVault('correct horse battery', ITER);
    const a = await encryptJson('x', 'id');
    const b = await encryptJson('x', 'id');
    expect(a.iv).not.toBe(b.iv);
    expect(a.ct).not.toBe(b.ct);
  });

  it('refuses to operate while locked and rejects wrong passphrases', async () => {
    await setupVault('correct horse battery', ITER);
    const box = await encryptJson({ a: 1 }, 'id');
    lockVault();
    expect(vault.isUnlocked()).toBe(false);
    await expect(encryptJson({}, 'id')).rejects.toBeInstanceOf(VaultLockedError);
    await expect(unlockVault('wrong passphrase!')).rejects.toThrow('Incorrect passphrase');
    await unlockVault('correct horse battery');
    expect(await decryptJson(box, 'id')).toEqual({ a: 1 });
  });

  it('recovers with the recovery code without changing the data key', async () => {
    const { recoveryCode } = await setupVault('correct horse battery', ITER);
    const box = await encryptJson({ keep: true }, 'id');
    lockVault();
    await expect(recoverVault('00000000-'.repeat(8), 'new passphrase 123')).rejects.toThrow();
    await recoverVault(recoveryCode, 'new passphrase 123');
    expect(await decryptJson(box, 'id')).toEqual({ keep: true });
    lockVault();
    await unlockVault('new passphrase 123');
    lockVault();
    await expect(unlockVault('correct horse battery')).rejects.toThrow();
  });

  it('rejects weak passphrases', async () => {
    await expect(setupVault('short', ITER)).rejects.toThrow();
  });
});
