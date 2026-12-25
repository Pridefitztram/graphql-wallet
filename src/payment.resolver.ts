import { Args, Mutation, Resolver } from '@nestjs/graphql';
import { GraphQLError } from 'graphql';
import { PrismaService } from './prisma/prisma.service.js';

type Payment = { amount: string; requestId?: string | null };
type Adjustment = Payment & { accountId: number };
type Transfer = Payment & { fromAccountId: number; toAccountId: number };

type PaymentResult =
  | { rejection: string }
  | {
      rejection: null;
      id: number;
      amount: string;
      createdAt: Date;
      fromAccountId: number | null;
      toAccountId: number | null;
    };

function invalidPayment(message: string): never {
  throw new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });
}

@Resolver()
export class PaymentResolver {
  constructor(private readonly db: PrismaService) {}

  @Mutation('deposit')
  deposit(@Args() input: Adjustment) {
    return this.post(null, input.accountId, input);
  }

  @Mutation('withdraw')
  withdraw(@Args() input: Adjustment) {
    return this.post(input.accountId, null, input);
  }

  @Mutation('transfer')
  transfer(@Args() input: Transfer) {
    return this.post(input.fromAccountId, input.toAccountId, input);
  }

  private async post(
    from: number | null,
    to: number | null,
    { amount, requestId }: Payment,
  ) {
    if (!/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/.test(amount)) {
      invalidPayment(
        'Expected a decimal amount with at most two fractional digits',
      );
    }

    const [result] = await this.db.$queryRaw<PaymentResult[]>`
      SELECT rejection, (receipt).id, (receipt).amount::text,
             (receipt).created_at AS "createdAt",
             (receipt).account_from AS "fromAccountId",
             (receipt).account_to AS "toAccountId"
      FROM post_payment(${from}::int, ${to}::int, ${amount}::numeric, ${requestId ?? null}::text)
    `;
    if (result.rejection !== null) invalidPayment(result.rejection);
    return { ...result, createdAt: result.createdAt.toISOString() };
  }
}
