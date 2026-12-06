import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';

/** argon2id hashing (FR-AUTH-004). The library's defaults are argon2id, 19 MiB, 2 passes. */
@Injectable()
export class PasswordService {
  private dummyHash: Promise<string> | undefined;

  hash(plain: string): Promise<string> {
    return hash(plain);
  }

  async verify(stored: string, plain: string): Promise<boolean> {
    try {
      return await verify(stored, plain);
    } catch {
      return false; // a malformed stored hash never authenticates
    }
  }

  /**
   * Verifies against a throwaway hash so an unknown email costs the same time as a wrong
   * password, and does not reveal which emails are registered.
   */
  async verifyDummy(plain: string): Promise<void> {
    this.dummyHash ??= hash('spectrace-timing-parity-dummy');
    await verify(await this.dummyHash, plain).catch(() => false);
  }
}
