import 'reflect-metadata';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { GqlExecutionContext, GraphQLSchemaBuilderModule, GraphQLSchemaFactory } from '@nestjs/graphql';
import { Test } from '@nestjs/testing';
import type { GraphQLEnumType, GraphQLInputObjectType, GraphQLObjectType, GraphQLSchema } from 'graphql';
import { ServiceTaskStatus, ServiceTaskType } from '@tpma-api/prisma';
import { KeycloakToken } from '../auth/entitlements';
import { EntitlementsGuard } from '../auth/guards/entitlements.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ENTITLEMENTS_KEY } from '../auth/decorators/require-entitlement.decorator';
import { ServiceTasksResolver } from './service-tasks.resolver';
import { ServiceTasksService } from './service-tasks.service';

/** Runs the real EntitlementsGuard against a resolver method's metadata. */
function passesEntitlementsGuard(handler: (...args: never[]) => unknown, user: KeycloakToken): boolean {
  vi.spyOn(GqlExecutionContext, 'create').mockReturnValue({
    getContext: () => ({ req: { user } }),
  } as unknown as GqlExecutionContext);
  const ctx = { getHandler: () => handler, getClass: () => ServiceTasksResolver } as unknown as ExecutionContext;
  try {
    return new EntitlementsGuard(new Reflector()).canActivate(ctx);
  } catch {
    return false;
  }
}

const token = (roles: string[], orgs?: string[]): KeycloakToken => ({
  sub: 'u1',
  realm_access: { roles },
  ...(orgs ? { orgs } : {}),
});

// Types are compared as strings: vitest loads graphql's ESM build while Nest
// uses the CJS build, so instanceof across the two would fail.
const describeField = (type: GraphQLObjectType | null | undefined, name: string) => {
  const field = type?.getFields()[name];
  return {
    type: String(field?.type),
    args: Object.fromEntries((field?.args ?? []).map((a) => [a.name, String(a.type)])),
  };
};
const fieldTypes = (type: GraphQLObjectType | GraphQLInputObjectType | undefined) =>
  Object.fromEntries(Object.entries(type?.getFields() ?? {}).map(([k, f]) => [k, String(f.type)]));

describe('ServiceTasksResolver', () => {
  const service = {
    findByOrg: vi.fn(),
    listOrgEmployees: vi.fn(),
    findForEmployee: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const resolver = new ServiceTasksResolver(service as unknown as ServiceTasksService);
  const meta = (key: string, method: keyof ServiceTasksResolver) =>
    Reflect.getMetadata(key, ServiceTasksResolver.prototype[method]);
  const FORBIDDEN = new ForbiddenException('You do not have access to this organization.');

  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  describe.each([
    ['orgServiceTasks', 'findByOrg'],
    ['orgEmployees', 'listOrgEmployees'],
  ] as const)('%s()', (method, serviceMethod) => {
    it('delegates for a member of the org', async () => {
      service[serviceMethod].mockResolvedValue(['row']);
      await expect(resolver[method](token(['MANAGER'], ['havenwood']), 'havenwood')).resolves.toEqual(['row']);
      expect(service[serviceMethod]).toHaveBeenCalledWith('havenwood');
    });

    it('lets ADMIN use any org', async () => {
      service[serviceMethod].mockResolvedValue([]);
      await resolver[method](token(['ADMIN'], []), 'palmetto-pearl');
      expect(service[serviceMethod]).toHaveBeenCalledWith('palmetto-pearl');
    });

    // Not async, so the org check throws synchronously.
    it.each([
      ['another org', token(['MANAGER'], ['palmetto-pearl'])],
      ['a token without orgs', token(['MANAGER'])],
    ])('throws ForbiddenException for %s without calling the service', (_label, user) => {
      expect(() => resolver[method](user, 'havenwood')).toThrow(FORBIDDEN);
      expect(service[serviceMethod]).not.toHaveBeenCalled();
    });
  });

  describe('myServiceTasks()', () => {
    it("returns the caller's tasks across orgs when no org is given", async () => {
      service.findForEmployee.mockResolvedValue(['task']);
      await expect(resolver.myServiceTasks(token(['EMPLOYEE']))).resolves.toEqual(['task']);
      expect(service.findForEmployee).toHaveBeenCalledWith('u1', undefined);
    });

    it('narrows to an org the caller belongs to', async () => {
      await resolver.myServiceTasks(token(['EMPLOYEE'], ['havenwood']), 'havenwood');
      expect(service.findForEmployee).toHaveBeenCalledWith('u1', 'havenwood');
    });

    it('passes an empty org through without an org check (the service then lists all orgs)', async () => {
      await resolver.myServiceTasks(token(['EMPLOYEE']), '');
      expect(service.findForEmployee).toHaveBeenCalledWith('u1', '');
    });

    it('forbids an org the caller does not belong to', () => {
      expect(() => resolver.myServiceTasks(token(['EMPLOYEE'], ['havenwood']), 'palmetto-pearl')).toThrow(FORBIDDEN);
      expect(service.findForEmployee).not.toHaveBeenCalled();
    });
  });

  describe('createServiceTask()', () => {
    it('delegates with the caller and input', async () => {
      const user = token(['MANAGER'], ['havenwood']);
      const input = { propertyId: 'hw-1', type: ServiceTaskType.CLEANING, title: 'Clean' };
      service.create.mockResolvedValue('created');
      await expect(resolver.createServiceTask(user, input)).resolves.toBe('created');
      expect(service.create).toHaveBeenCalledWith(user, input);
    });
  });

  describe('updateServiceTask()', () => {
    const input = { id: 't1', status: ServiceTaskStatus.COMPLETED };

    it.each([
      ['MANAGER', true],
      ['ADMIN', true],
      ['EMPLOYEE', false],
    ])('passes canManage for %s as %s', async (role, canManage) => {
      const user = token([role], ['havenwood']);
      service.update.mockResolvedValue('updated');
      await expect(resolver.updateServiceTask(user, input)).resolves.toBe('updated');
      expect(service.update).toHaveBeenCalledWith(user, input, canManage);
    });

    it('treats an EMPLOYEE who is also MANAGER as able to manage', async () => {
      await resolver.updateServiceTask(token(['EMPLOYEE', 'MANAGER']), input);
      expect(service.update.mock.calls[0][2]).toBe(true);
    });

    it('propagates service rejections', async () => {
      service.update.mockRejectedValue(new ForbiddenException('Employees can only update tasks assigned to them.'));
      await expect(resolver.updateServiceTask(token(['EMPLOYEE']), input)).rejects.toThrow(
        'Employees can only update tasks assigned to them.',
      );
    });
  });

  describe('deleteServiceTask()', () => {
    it('delegates with the caller and id', async () => {
      const user = token(['MANAGER'], ['havenwood']);
      service.delete.mockResolvedValue(true);
      await expect(resolver.deleteServiceTask(user, 't1')).resolves.toBe(true);
      expect(service.delete).toHaveBeenCalledWith(user, 't1');
    });

    it('propagates service rejections', async () => {
      service.delete.mockRejectedValue(FORBIDDEN);
      await expect(resolver.deleteServiceTask(token(['MANAGER'], ['palmetto-pearl']), 't1')).rejects.toBe(FORBIDDEN);
    });
  });

  describe('guards', () => {
    it.each([
      ['orgServiceTasks', 'maintenance:manage'],
      ['orgEmployees', 'maintenance:manage'],
      ['myServiceTasks', 'maintenance:read'],
      ['createServiceTask', 'maintenance:manage'],
      ['updateServiceTask', 'maintenance:update'],
      ['deleteServiceTask', 'maintenance:manage'],
    ] as const)('guards %s with JWT then %s', (method, ent) => {
      expect(meta(GUARDS_METADATA, method)).toEqual([JwtAuthGuard, EntitlementsGuard]);
      expect(meta(ENTITLEMENTS_KEY, method)).toEqual([ent]);
    });

    it('has no class-level guards or entitlements', () => {
      expect(Reflect.getMetadata(GUARDS_METADATA, ServiceTasksResolver)).toBeUndefined();
      expect(Reflect.getMetadata(ENTITLEMENTS_KEY, ServiceTasksResolver)).toBeUndefined();
    });

    const ROLES = ['MANAGER', 'ADMIN', 'EMPLOYEE', 'GUEST', 'RESIDENT', 'OWNER'];
    it.each([
      ['orgServiceTasks', ['MANAGER', 'ADMIN']],
      ['createServiceTask', ['MANAGER', 'ADMIN']],
      ['myServiceTasks', ['MANAGER', 'ADMIN', 'EMPLOYEE']],
      ['updateServiceTask', ['MANAGER', 'ADMIN', 'EMPLOYEE']],
      ['deleteServiceTask', ['MANAGER', 'ADMIN']],
    ] as const)('lets only %s callers holding the entitlement through: %j', (method, allowed) => {
      const passed = ROLES.filter((r) => passesEntitlementsGuard(ServiceTasksResolver.prototype[method], token([r])));
      expect(passed).toEqual(allowed);
    });
  });

  describe('schema', () => {
    let schema: GraphQLSchema;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [GraphQLSchemaBuilderModule] }).compile();
      schema = await moduleRef.get(GraphQLSchemaFactory).create([ServiceTasksResolver]);
    });

    it.each([
      ['orgServiceTasks', '[ServiceTask!]!', { org: 'String!' }],
      ['orgEmployees', '[OrgEmployee!]!', { org: 'String!' }],
      ['myServiceTasks', '[ServiceTask!]!', { org: 'String' }],
    ])('exposes query %s', (name, type, args) => {
      expect(describeField(schema.getQueryType(), name)).toEqual({ type, args });
    });

    it.each([
      ['createServiceTask', { input: 'CreateServiceTaskInput!' }],
      ['updateServiceTask', { input: 'UpdateServiceTaskInput!' }],
    ])('exposes mutation %s returning ServiceTask!', (name, args) => {
      expect(describeField(schema.getMutationType(), name)).toEqual({ type: 'ServiceTask!', args });
    });

    it('exposes mutation deleteServiceTask taking an ID and returning Boolean!', () => {
      expect(describeField(schema.getMutationType(), 'deleteServiceTask')).toEqual({
        type: 'Boolean!',
        args: { id: 'ID!' },
      });
    });

    it('defines ServiceTask with nullable notes and assignee fields', () => {
      expect(fieldTypes(schema.getType('ServiceTask') as GraphQLObjectType)).toEqual({
        id: 'ID!',
        org: 'String!',
        propertyId: 'ID!',
        propertyName: 'String!',
        type: 'ServiceTaskType!',
        title: 'String!',
        notes: 'String',
        priority: 'ServiceTaskPriority!',
        status: 'ServiceTaskStatus!',
        assignedTo: 'String',
        assignedToName: 'String',
        createdAt: 'DateTime!',
        updatedAt: 'DateTime!',
      });
    });

    it('defines OrgEmployee', () => {
      expect(fieldTypes(schema.getType('OrgEmployee') as GraphQLObjectType)).toEqual({
        sub: 'ID!',
        name: 'String!',
        email: 'String!',
      });
    });

    it('requires property, type and title on create; priority, notes and assignee are optional', () => {
      expect(fieldTypes(schema.getType('CreateServiceTaskInput') as GraphQLInputObjectType)).toEqual({
        propertyId: 'ID!',
        type: 'ServiceTaskType!',
        title: 'String!',
        notes: 'String',
        priority: 'ServiceTaskPriority',
        assignedTo: 'String',
      });
    });

    it('requires only the id on update', () => {
      expect(fieldTypes(schema.getType('UpdateServiceTaskInput') as GraphQLInputObjectType)).toEqual({
        id: 'ID!',
        status: 'ServiceTaskStatus',
        notes: 'String',
        assignedTo: 'String',
      });
    });

    it.each([
      ['ServiceTaskType', ['MAINTENANCE', 'CLEANING']],
      ['ServiceTaskStatus', ['OPEN', 'IN_PROGRESS', 'COMPLETED']],
      ['ServiceTaskPriority', ['NORMAL', 'HIGH']],
    ])('registers the %s enum', (name, values) => {
      expect((schema.getType(name) as GraphQLEnumType).getValues().map((v) => v.name)).toEqual(values);
    });
  });
});
