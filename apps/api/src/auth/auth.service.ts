import { Injectable } from '@nestjs/common';
import type { User } from '@prisma/client';
import type { LoginInput, RegisterInput, UserDto } from '@spectrace/shared';
import { DomainError } from '../core/errors/domain-error';
import { PrismaService } from '../core/prisma/prisma.service';
import { PasswordService } from './password.service';

export const toUserDto = (user: User): UserDto => ({
  id: user.id,
  email: user.email,
  displayName: user.displayName,
  createdAt: user.createdAt.toISOString(),
});

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
  ) {}

  /** A duplicate email raises a unique violation, which the global filter maps to 409 EMAIL_TAKEN. */
  async register(input: RegisterInput): Promise<User> {
    const passwordHash = await this.passwords.hash(input.password);
    return this.prisma.user.create({ data: { email: input.email, passwordHash, displayName: input.displayName } });
  }

  /** Unknown email and wrong password are indistinguishable in response and in time. */
  async login(input: LoginInput): Promise<User> {
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    if (!user) {
      await this.passwords.verifyDummy(input.password);
      throw new DomainError('BAD_CREDENTIALS');
    }
    if (!(await this.passwords.verify(user.passwordHash, input.password))) throw new DomainError('BAD_CREDENTIALS');
    return user;
  }

  async me(userId: string): Promise<User> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new DomainError('UNAUTHENTICATED');
    return user;
  }
}
