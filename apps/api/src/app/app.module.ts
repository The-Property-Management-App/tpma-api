import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { HealthResolver } from './health.resolver';
import { MeResolver } from "./me/me.resolver";
import { ReportsResolver } from "./reports/reports.resolver";
import { FlagsResolver } from "./flags/flags.resolver";
import { FlagsService } from "./flags/flags.service";

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      autoSchemaFile: true,
      context: ({ req }) => ({ req }),
      subscriptions: {
        'graphql-ws': true,
      },
    }),
  ],
  providers: [HealthResolver,MeResolver,ReportsResolver,FlagsResolver,FlagsService],
})
export class AppModule {}
