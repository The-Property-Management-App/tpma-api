import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import {
  GraphQLModule,
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import type { GraphQLSchema } from 'graphql';
import { HealthResolver } from './health.resolver';

describe('HealthResolver', () => {
  describe('unit', () => {
    it('returns "ok"', () => {
      expect(new HealthResolver().health()).toBe('ok');
    });

    it('is stable across calls and instances', () => {
      const resolver = new HealthResolver();
      expect(resolver.health()).toBe(resolver.health());
      expect(new HealthResolver().health()).toBe(resolver.health());
    });
  });

  describe('schema', () => {
    let schema: GraphQLSchema;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [GraphQLSchemaBuilderModule],
      }).compile();
      schema = await moduleRef.get(GraphQLSchemaFactory).create([HealthResolver]);
    });

    it('exposes a non-null String `health` query with no arguments', () => {
      const field = schema.getQueryType()?.getFields()['health'];
      expect(field).toBeDefined();
      // Compare via string form: vitest loads graphql's ESM build while Nest uses
      // the CJS build, so instanceof / printSchema across the two would fail.
      expect(String(field?.type)).toBe('String!');
      expect(field?.args).toHaveLength(0);
    });

    it('contributes only the health query', () => {
      expect(schema.getMutationType()).toBeFalsy();
      expect(schema.getSubscriptionType()).toBeFalsy();
      expect(Object.keys(schema.getQueryType()?.getFields() ?? {})).toEqual(['health']);
    });
  });

  describe('GraphQL endpoint', () => {
    let app: INestApplication;
    let url: string;

    const post = (body: unknown) =>
      fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [
          GraphQLModule.forRoot<ApolloDriverConfig>({
            driver: ApolloDriver,
            autoSchemaFile: true,
          }),
        ],
        providers: [HealthResolver],
      }).compile();
      app = moduleRef.createNestApplication({ logger: false });
      await app.listen(0, '127.0.0.1');
      url = `${await app.getUrl()}/graphql`.replace('[::1]', '127.0.0.1');
    });

    afterAll(async () => {
      await app?.close();
    });

    it('answers `{ health }` with "ok"', async () => {
      const res = await post({ query: '{ health }' });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ data: { health: 'ok' } });
    });

    it('works as a named operation with an alias', async () => {
      const res = await post({
        query: 'query Ping { status: health }',
        operationName: 'Ping',
      });
      expect(await res.json()).toEqual({ data: { status: 'ok' } });
    });

    it('rejects sub-selections on the scalar field', async () => {
      const res = await post({ query: '{ health { value } }' });
      const body = await res.json();
      expect(body.data).toBeUndefined();
      expect(body.errors?.[0]?.message).toMatch(/must not have a selection/i);
    });

    it('rejects arguments the field does not declare', async () => {
      const res = await post({ query: '{ health(verbose: true) }' });
      const body = await res.json();
      expect(body.errors?.[0]?.message).toMatch(/Unknown argument "verbose"/);
    });
  });
});
