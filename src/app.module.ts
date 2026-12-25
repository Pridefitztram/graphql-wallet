import { readFileSync } from 'node:fs';
import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { Controller, Get, Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { AppResolver } from './app.resolver.js';
import { PaymentResolver } from './payment.resolver.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { PrismaService } from './prisma/prisma.service.js';

@Controller()
class HealthController {
  constructor(private readonly db: PrismaService) {}

  @Get('ready')
  async ready() {
    await this.db.$queryRaw`SELECT id FROM account_funds LIMIT 1`;
    return { ready: true };
  }
}

@Module({
  imports: [
    PrismaModule,
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      typeDefs: readFileSync(
        new URL('./wallet.graphql', import.meta.url),
        'utf8',
      ),
      playground: false,
      includeStacktraceInErrorResponses: false,
      formatError(error) {
        if (error.extensions?.code === 'INTERNAL_SERVER_ERROR') {
          return { message: 'Wallet temporarily unavailable' };
        }
        return error;
      },
    }),
  ],
  controllers: [HealthController],
  providers: [AppResolver, PaymentResolver],
})
export class AppModule {}
