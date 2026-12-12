import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { HealthResolver } from './health.resolver';
import { MeResolver } from "./me/me.resolver";
import { ReportsResolver } from "./reports/reports.resolver";

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      autoSchemaFile: true,
      context: ({ req }) => ({ req })
    }),
  ],
  providers: [HealthResolver,MeResolver,ReportsResolver],
})
export class AppModule {}
