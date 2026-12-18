import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { HealthResolver } from './health.resolver';
import { MeResolver } from "./me/me.resolver";
import { ReportsResolver } from "./reports/reports.resolver";
import { FlagsResolver } from "./flags/flags.resolver";
import { FlagsService } from "./flags/flags.service";
import { PropertiesResolver } from "./properties/properties.resolver";
import { PropertiesService } from "./properties/properties.service";
import { PrismaModule } from './prisma/prisma.module'
import { ConfigModule } from '@nestjs/config';
import { LeasesResolver } from './leases/leases.resolver';
import { LeasesService } from './leases/leases.service';
import { StaysResolver } from './stays/stays.resolver';
import { StaysService } from './stays/stays.service';
import { StatementsResolver } from './statements/statements.resolver'
import { StatementsService } from './statements/statements.service'
import { OrganizationsResolver } from './organizations/organizations.resolver';
import { OrganizationsService } from './organizations/organizations.service';
import { KeycloakAdminService } from './auth/services/keycloak-admin.service'
import { AccountsResolver } from './accounts/accounts.resolver';
import { AccountsService } from './accounts/accounts.service';
import { ServiceTasksService } from './service-tasks/service-tasks.service'
import { ServiceTasksResolver } from './service-tasks/service-tasks.resolver'

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: (env: Record<string, unknown>) => {
        const missing = [
          'DATABASE_URL',
          'IMAGE_BASE_URL',
          'KEYCLOAK_ADMIN_URL',
          'KEYCLOAK_REALM',
          'KEYCLOAK_ADMIN_CLIENT_ID',
          'KEYCLOAK_ADMIN_CLIENT_SECRET',
        ].filter((key) => !env[key]);
        if (missing.length) {
          throw new Error(`Missing env vars: ${missing.join(', ')}`);
        }
        return env;
      },
    }),
    PrismaModule,
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      autoSchemaFile: true,
      context: ({ req }) => ({ req }),
      subscriptions: {
        'graphql-ws': true,
      },
    }),
  ],
  providers: [HealthResolver,MeResolver,ReportsResolver,FlagsResolver,FlagsService,PropertiesResolver,PropertiesService,LeasesResolver,LeasesService,StaysResolver,StaysService,StatementsResolver,StatementsService,OrganizationsResolver,OrganizationsService,KeycloakAdminService,AccountsResolver,AccountsService,ServiceTasksService,ServiceTasksResolver],
})
export class AppModule {}
