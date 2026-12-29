import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ServiceTaskPriority, ServiceTaskStatus, ServiceTaskType } from '@tpma-api/prisma';
import { KeycloakToken } from '../auth/entitlements';
import { KeycloakAdminService, OrgEmployee } from '../auth/services/keycloak-admin.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateServiceTaskInput } from './service-task.model';
import { ServiceTasksService } from './service-tasks.service';

const token = (sub: string, roles: string[], orgs?: string[]): KeycloakToken => ({
  sub,
  realm_access: { roles },
  ...(orgs ? { orgs } : {}),
});

const CREATED = new Date('2026-12-01T10:00:00Z');
const UPDATED = new Date('2026-12-02T10:00:00Z');

const row = (overrides: Record<string, unknown> = {}) => ({
  id: 't1',
  propertyId: 'hw-1',
  type: ServiceTaskType.MAINTENANCE,
  title: 'Fix sink',
  notes: null,
  priority: ServiceTaskPriority.NORMAL,
  status: ServiceTaskStatus.OPEN,
  assignedTo: 'e1',
  createdAt: CREATED,
  updatedAt: UPDATED,
  property: { org: 'havenwood', name: '412 Oakridge Trail' },
  ...overrides,
});

const EMPLOYEES: OrgEmployee[] = [
  { sub: 'e1', name: 'Al Employee', email: 'al@x.test' },
  { sub: 'e2', name: 'Bea Employee', email: 'bea@x.test' },
];

const INCLUDE = { property: { select: { org: true, name: true } } };
const ORDER = [{ status: 'asc' }, { updatedAt: 'desc' }];
const ACTIVE_CLEANING = new ConflictException('This property already has an active cleaning assignment.');

describe('ServiceTasksService', () => {
  let prisma: {
    serviceTask: {
      findMany: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
    property: { findUnique: ReturnType<typeof vi.fn> };
  };
  let keycloak: { listOrgEmployees: ReturnType<typeof vi.fn> };
  let service: ServiceTasksService;

  const manager = token('m1', ['MANAGER'], ['havenwood']);
  const employee = token('e1', ['EMPLOYEE'], ['havenwood']);

  beforeEach(() => {
    prisma = {
      serviceTask: {
        findMany: vi.fn(async () => []),
        findUnique: vi.fn(async () => row()),
        findFirst: vi.fn(async () => null),
        create: vi.fn(async ({ data }) => row({ ...data, id: 'new' })),
        update: vi.fn(async ({ data }) => row(data)),
        delete: vi.fn(async () => row()),
      },
      property: { findUnique: vi.fn(async () => ({ id: 'hw-1', org: 'havenwood', name: '412 Oakridge Trail' })) },
    };
    keycloak = { listOrgEmployees: vi.fn(async () => EMPLOYEES) };
    service = new ServiceTasksService(
      prisma as unknown as PrismaService,
      keycloak as unknown as KeycloakAdminService,
    );
  });

  describe('listOrgEmployees', () => {
    it('delegates to Keycloak', async () => {
      await expect(service.listOrgEmployees('havenwood')).resolves.toBe(EMPLOYEES);
      expect(keycloak.listOrgEmployees).toHaveBeenCalledWith('havenwood');
    });
  });

  describe('findByOrg', () => {
    it("queries the org's tasks with property org/name, open first then most recently updated", async () => {
      await service.findByOrg('havenwood');
      expect(prisma.serviceTask.findMany).toHaveBeenCalledWith({
        where: { property: { org: 'havenwood' } },
        include: INCLUDE,
        orderBy: ORDER,
      });
      expect(keycloak.listOrgEmployees).toHaveBeenCalledWith('havenwood');
    });

    it('maps rows and resolves assignee names from the org employees', async () => {
      prisma.serviceTask.findMany.mockResolvedValue([
        row(),
        row({ id: 't2', assignedTo: null }),
        row({ id: 't3', assignedTo: 'former-employee' }),
      ]);
      const [assigned, unassigned, unknown] = await service.findByOrg('havenwood');

      expect(assigned).toEqual({
        id: 't1',
        org: 'havenwood',
        propertyId: 'hw-1',
        propertyName: '412 Oakridge Trail',
        type: ServiceTaskType.MAINTENANCE,
        title: 'Fix sink',
        notes: null,
        priority: ServiceTaskPriority.NORMAL,
        status: ServiceTaskStatus.OPEN,
        assignedTo: 'e1',
        assignedToName: 'Al Employee',
        createdAt: CREATED,
        updatedAt: UPDATED,
      });
      expect([unassigned.assignedTo, unassigned.assignedToName]).toEqual([null, null]);
      expect([unknown.assignedTo, unknown.assignedToName]).toEqual(['former-employee', null]);
    });

    it('fails when the employee lookup fails', async () => {
      const err = new Error('keycloak down');
      keycloak.listOrgEmployees.mockRejectedValue(err);
      await expect(service.findByOrg('havenwood')).rejects.toBe(err);
    });
  });

  describe('findForEmployee', () => {
    it('queries tasks assigned to the employee across orgs when no org is given', async () => {
      await service.findForEmployee('e1');
      expect(prisma.serviceTask.findMany).toHaveBeenCalledWith({
        where: { assignedTo: 'e1' },
        include: INCLUDE,
        orderBy: ORDER,
      });
    });

    it('narrows to one org when given', async () => {
      await service.findForEmployee('e1', 'havenwood');
      expect(prisma.serviceTask.findMany.mock.calls[0][0].where).toEqual({
        assignedTo: 'e1',
        property: { org: 'havenwood' },
      });
    });

    it('does not call Keycloak, so assignee names are null', async () => {
      prisma.serviceTask.findMany.mockResolvedValue([row()]);
      const [task] = await service.findForEmployee('e1');
      expect(task.assignedTo).toBe('e1');
      expect(task.assignedToName).toBeNull();
      expect(keycloak.listOrgEmployees).not.toHaveBeenCalled();
    });
  });

  describe('create', () => {
    const input = (overrides: Partial<CreateServiceTaskInput> = {}): CreateServiceTaskInput => ({
      propertyId: 'hw-1',
      type: ServiceTaskType.CLEANING,
      title: '  Turnover clean  ',
      ...overrides,
    });

    it('creates a trimmed, unassigned task with NORMAL priority by default', async () => {
      const task = await service.create(manager, input());
      expect(prisma.property.findUnique).toHaveBeenCalledWith({
        where: { id: 'hw-1' },
        select: { id: true, org: true, name: true },
      });
      expect(prisma.serviceTask.create).toHaveBeenCalledWith({
        data: {
          propertyId: 'hw-1',
          type: ServiceTaskType.CLEANING,
          title: 'Turnover clean',
          notes: null,
          priority: ServiceTaskPriority.NORMAL,
          assignedTo: null,
        },
        include: INCLUDE,
      });
      expect(keycloak.listOrgEmployees).not.toHaveBeenCalled();
      expect(task).toMatchObject({ id: 'new', title: 'Turnover clean', assignedTo: null, assignedToName: null });
    });

    it('keeps an explicit priority and trimmed notes', async () => {
      await service.create(manager, input({ priority: ServiceTaskPriority.HIGH, notes: '  bring ladder ' }));
      expect(prisma.serviceTask.create.mock.calls[0][0].data).toMatchObject({
        priority: ServiceTaskPriority.HIGH,
        notes: 'bring ladder',
      });
    });

    it.each([null, '', '   '])('stores %j notes as null', async (notes) => {
      await service.create(manager, input({ notes }));
      expect(prisma.serviceTask.create.mock.calls[0][0].data.notes).toBeNull();
    });

    it('assigns an employee of the property org and returns their name', async () => {
      const task = await service.create(manager, input({ assignedTo: ' e2 ' }));
      expect(keycloak.listOrgEmployees).toHaveBeenCalledWith('havenwood');
      expect(prisma.serviceTask.create.mock.calls[0][0].data.assignedTo).toBe('e2');
      expect(task.assignedToName).toBe('Bea Employee');
    });

    it.each([null, '', '  '])('treats an assignee of %j as unassigned', async (assignedTo) => {
      await service.create(manager, input({ assignedTo }));
      expect(prisma.serviceTask.create.mock.calls[0][0].data.assignedTo).toBeNull();
      expect(keycloak.listOrgEmployees).not.toHaveBeenCalled();
    });

    it('rejects an assignee who is not an employee of the org, without creating', async () => {
      await expect(service.create(manager, input({ assignedTo: 'stranger' }))).rejects.toThrow(
        new BadRequestException('Assignee must be an employee in this organization.'),
      );
      expect(prisma.serviceTask.create).not.toHaveBeenCalled();
    });

    it.each(['', '   '])('rejects a blank title %j before any lookup', async (title) => {
      await expect(service.create(manager, input({ title }))).rejects.toThrow(
        new BadRequestException('Title is required.'),
      );
      expect(prisma.property.findUnique).not.toHaveBeenCalled();
    });

    it('rejects an unknown property', async () => {
      prisma.property.findUnique.mockResolvedValue(null);
      await expect(service.create(manager, input({ propertyId: 'nope' }))).rejects.toThrow(
        new NotFoundException('Property "nope" not found.'),
      );
      expect(prisma.serviceTask.create).not.toHaveBeenCalled();
    });

    it.each([
      ['in another org', token('m1', ['MANAGER'], ['palmetto-pearl'])],
      ['without orgs', token('m1', ['MANAGER'])],
    ])("forbids a manager %s from creating on the property's org", async (_label, actor) => {
      await expect(service.create(actor, input())).rejects.toThrow(
        new ForbiddenException('You do not have access to this organization.'),
      );
      expect(prisma.serviceTask.create).not.toHaveBeenCalled();
    });

    it('lets ADMIN create in any org', async () => {
      await expect(service.create(token('a1', ['ADMIN'], []), input())).resolves.toMatchObject({ id: 'new' });
    });

    describe('active cleaning guard', () => {
      it('creates a non-cleaning task without checking for an active cleaning', async () => {
        prisma.serviceTask.findFirst.mockResolvedValue({ id: 'other' });
        await expect(service.create(manager, input({ type: ServiceTaskType.MAINTENANCE }))).resolves.toMatchObject({
          id: 'new',
        });
        expect(prisma.serviceTask.findFirst).not.toHaveBeenCalled();
      });

      // Likely bug: the guard is called inside the `!hasOrgAccess` branch, so it only runs
      // for callers who are about to be forbidden anyway. An authorized manager can still
      // create a second active cleaning on the same property. Flip to `it` once the guard
      // runs after the org-access check.
      it.fails('rejects a second active cleaning on the same property, without creating', async () => {
        prisma.serviceTask.findFirst.mockResolvedValue({ id: 'other' });
        await expect(service.create(manager, input())).rejects.toThrow(ACTIVE_CLEANING);
        expect(prisma.serviceTask.findFirst).toHaveBeenCalledWith({
          where: {
            propertyId: 'hw-1',
            type: ServiceTaskType.CLEANING,
            status: { not: ServiceTaskStatus.COMPLETED },
          },
          select: { id: true },
        });
        expect(prisma.serviceTask.create).not.toHaveBeenCalled();
      });

      // Same misplacement: a caller outside the org gets a 409 instead of a 403 when the
      // property has an active cleaning, which reveals task state in an org they cannot
      // see. Flip to `it` once the org-access check runs first.
      it.fails('forbids a manager in another org even when an active cleaning exists', async () => {
        prisma.serviceTask.findFirst.mockResolvedValue({ id: 'other' });
        await expect(service.create(token('m1', ['MANAGER'], ['palmetto-pearl']), input())).rejects.toThrow(
          new ForbiddenException('You do not have access to this organization.'),
        );
        expect(prisma.serviceTask.findFirst).not.toHaveBeenCalled();
      });
    });
  });

  describe('update', () => {
    const lookup = { where: { id: 't1' }, include: INCLUDE };

    it('rejects an unknown task', async () => {
      prisma.serviceTask.findUnique.mockResolvedValue(null);
      await expect(service.update(manager, { id: 'nope' }, true)).rejects.toThrow(
        new NotFoundException('Service task "nope" not found.'),
      );
      expect(prisma.serviceTask.update).not.toHaveBeenCalled();
    });

    it('looks up the task with its property', async () => {
      await service.update(manager, { id: 't1' }, true);
      expect(prisma.serviceTask.findUnique).toHaveBeenCalledWith(lookup);
    });

    it.each([
      ['a manager', token('m1', ['MANAGER'], ['palmetto-pearl']), true],
      ['the assigned employee', token('e1', ['EMPLOYEE'], ['palmetto-pearl']), false],
    ])("forbids %s outside the task's org", async (_label, actor, canManage) => {
      await expect(service.update(actor, { id: 't1', status: ServiceTaskStatus.COMPLETED }, canManage)).rejects.toThrow(
        new ForbiddenException('You do not have access to this organization.'),
      );
      expect(prisma.serviceTask.update).not.toHaveBeenCalled();
    });

    describe('as a manager', () => {
      it('updates status and trimmed notes only for the fields given', async () => {
        await service.update(manager, { id: 't1', status: ServiceTaskStatus.IN_PROGRESS, notes: ' on it ' }, true);
        expect(prisma.serviceTask.update).toHaveBeenCalledWith({
          where: { id: 't1' },
          data: { status: ServiceTaskStatus.IN_PROGRESS, notes: 'on it' },
          include: INCLUDE,
        });
      });

      it('sends an empty update when nothing changes', async () => {
        await service.update(manager, { id: 't1' }, true);
        expect(prisma.serviceTask.update.mock.calls[0][0].data).toEqual({});
      });

      it.each([null, '', '  '])('clears notes given as %j', async (notes) => {
        await service.update(manager, { id: 't1', notes }, true);
        expect(prisma.serviceTask.update.mock.calls[0][0].data).toEqual({ notes: null });
      });

      it('reassigns to another org employee and returns their name', async () => {
        const task = await service.update(manager, { id: 't1', assignedTo: ' e2 ' }, true);
        expect(prisma.serviceTask.update.mock.calls[0][0].data).toEqual({ assignedTo: 'e2' });
        expect(task.assignedToName).toBe('Bea Employee');
      });

      it.each([null, '', '  '])('unassigns when assignedTo is %j', async (assignedTo) => {
        const task = await service.update(manager, { id: 't1', assignedTo }, true);
        expect(prisma.serviceTask.update.mock.calls[0][0].data).toEqual({ assignedTo: null });
        expect(task.assignedToName).toBeNull();
        expect(keycloak.listOrgEmployees).not.toHaveBeenCalled();
      });

      it('rejects reassigning to someone who is not an employee of the org', async () => {
        await expect(service.update(manager, { id: 't1', assignedTo: 'stranger' }, true)).rejects.toThrow(
          new BadRequestException('Assignee must be an employee in this organization.'),
        );
        expect(prisma.serviceTask.update).not.toHaveBeenCalled();
      });

      it("keeps the current assignee's name when not reassigning", async () => {
        const task = await service.update(manager, { id: 't1', status: ServiceTaskStatus.COMPLETED }, true);
        expect(prisma.serviceTask.update.mock.calls[0][0].data).not.toHaveProperty('assignedTo');
        expect(task.assignedToName).toBe('Al Employee');
      });

      it('skips the employee lookup for an unassigned task', async () => {
        prisma.serviceTask.findUnique.mockResolvedValue(row({ assignedTo: null }));
        await service.update(manager, { id: 't1', status: ServiceTaskStatus.COMPLETED }, true);
        expect(keycloak.listOrgEmployees).not.toHaveBeenCalled();
      });

      it('can update a task assigned to someone else', async () => {
        prisma.serviceTask.findUnique.mockResolvedValue(row({ assignedTo: 'e2' }));
        await service.update(manager, { id: 't1', status: ServiceTaskStatus.COMPLETED }, true);
        expect(prisma.serviceTask.update.mock.calls[0][0].data).toEqual({ status: ServiceTaskStatus.COMPLETED });
      });
    });

    describe('as an employee', () => {
      it('updates status and notes on their own task', async () => {
        await service.update(employee, { id: 't1', status: ServiceTaskStatus.COMPLETED, notes: 'done' }, false);
        expect(prisma.serviceTask.update.mock.calls[0][0].data).toEqual({
          status: ServiceTaskStatus.COMPLETED,
          notes: 'done',
        });
      });

      it.each([
        ['assigned to someone else', 'e2'],
        ['unassigned', null],
      ])('forbids updating a task %s', async (_label, assignedTo) => {
        prisma.serviceTask.findUnique.mockResolvedValue(row({ assignedTo }));
        await expect(service.update(employee, { id: 't1', status: ServiceTaskStatus.COMPLETED }, false)).rejects.toThrow(
          new ForbiddenException('Employees can only update tasks assigned to them.'),
        );
        expect(prisma.serviceTask.update).not.toHaveBeenCalled();
      });

      it.each(['e2', null])('forbids reassigning their own task (assignedTo: %j)', async (assignedTo) => {
        await expect(service.update(employee, { id: 't1', assignedTo }, false)).rejects.toThrow(
          new ForbiddenException('Only managers can reassign service tasks.'),
        );
        expect(prisma.serviceTask.update).not.toHaveBeenCalled();
      });

      it('checks org access before assignment', async () => {
        prisma.serviceTask.findUnique.mockResolvedValue(row({ property: { org: 'palmetto-pearl', name: 'x' } }));
        await expect(service.update(employee, { id: 't1' }, false)).rejects.toThrow(
          'You do not have access to this organization.',
        );
      });

      it('is also blocked from reopening their own completed cleaning while another is active', async () => {
        prisma.serviceTask.findUnique.mockResolvedValue(
          row({ type: ServiceTaskType.CLEANING, status: ServiceTaskStatus.COMPLETED }),
        );
        prisma.serviceTask.findFirst.mockResolvedValue({ id: 'other' });
        await expect(service.update(employee, { id: 't1', status: ServiceTaskStatus.OPEN }, false)).rejects.toThrow(
          ACTIVE_CLEANING,
        );
        expect(prisma.serviceTask.update).not.toHaveBeenCalled();
      });

      // Current behavior: the assignee name lookup runs before saving, so a Keycloak
      // outage stops an employee from even updating the status of their own task.
      it('does not save when the assignee name lookup fails', async () => {
        const err = new Error('keycloak down');
        keycloak.listOrgEmployees.mockRejectedValue(err);
        await expect(service.update(employee, { id: 't1', status: ServiceTaskStatus.COMPLETED }, false)).rejects.toBe(err);
        expect(prisma.serviceTask.update).not.toHaveBeenCalled();
      });
    });

    describe('reopening a completed cleaning', () => {
      const completedCleaning = (overrides: Record<string, unknown> = {}) =>
        row({ type: ServiceTaskType.CLEANING, status: ServiceTaskStatus.COMPLETED, ...overrides });

      beforeEach(() => {
        prisma.serviceTask.findUnique.mockResolvedValue(completedCleaning());
      });

      it.each([ServiceTaskStatus.OPEN, ServiceTaskStatus.IN_PROGRESS])(
        'checks for another active cleaning on the property, excluding this task, when moving to %s',
        async (status) => {
          await service.update(manager, { id: 't1', status }, true);
          expect(prisma.serviceTask.findFirst).toHaveBeenCalledWith({
            where: {
              propertyId: 'hw-1',
              type: ServiceTaskType.CLEANING,
              status: { not: ServiceTaskStatus.COMPLETED },
              id: { not: 't1' },
            },
            select: { id: true },
          });
          expect(prisma.serviceTask.update.mock.calls[0][0].data).toEqual({ status });
        },
      );

      it('rejects reopening when another cleaning is active, without saving', async () => {
        prisma.serviceTask.findFirst.mockResolvedValue({ id: 'other' });
        await expect(service.update(manager, { id: 't1', status: ServiceTaskStatus.OPEN }, true)).rejects.toThrow(
          ACTIVE_CLEANING,
        );
        expect(prisma.serviceTask.update).not.toHaveBeenCalled();
      });

      it.each([
        ['no status is given', {}, completedCleaning()],
        ['the status stays COMPLETED', { status: ServiceTaskStatus.COMPLETED }, completedCleaning()],
        ['the task is not completed', { status: ServiceTaskStatus.OPEN }, completedCleaning({ status: ServiceTaskStatus.IN_PROGRESS })],
        ['the task is not a cleaning', { status: ServiceTaskStatus.OPEN }, completedCleaning({ type: ServiceTaskType.MAINTENANCE })],
      ])('skips the check when %s', async (_label, change, existing) => {
        prisma.serviceTask.findUnique.mockResolvedValue(existing);
        prisma.serviceTask.findFirst.mockResolvedValue({ id: 'other' });
        await service.update(manager, { id: 't1', ...change }, true);
        expect(prisma.serviceTask.findFirst).not.toHaveBeenCalled();
        expect(prisma.serviceTask.update).toHaveBeenCalled();
      });

      it('checks org access before looking for an active cleaning', async () => {
        prisma.serviceTask.findFirst.mockResolvedValue({ id: 'other' });
        await expect(
          service.update(token('m1', ['MANAGER'], ['palmetto-pearl']), { id: 't1', status: ServiceTaskStatus.OPEN }, true),
        ).rejects.toThrow(new ForbiddenException('You do not have access to this organization.'));
        expect(prisma.serviceTask.findFirst).not.toHaveBeenCalled();
      });

      it('fails without saving when the active cleaning lookup fails', async () => {
        const err = new Error('db down');
        prisma.serviceTask.findFirst.mockRejectedValue(err);
        await expect(service.update(manager, { id: 't1', status: ServiceTaskStatus.OPEN }, true)).rejects.toBe(err);
        expect(prisma.serviceTask.update).not.toHaveBeenCalled();
      });
    });
  });

  describe('delete', () => {
    it('looks up the task with only its id and property org, deletes it and returns true', async () => {
      await expect(service.delete(manager, 't1')).resolves.toBe(true);
      expect(prisma.serviceTask.findUnique).toHaveBeenCalledWith({
        where: { id: 't1' },
        select: { id: true, property: { select: { org: true } } },
      });
      expect(prisma.serviceTask.delete).toHaveBeenCalledWith({ where: { id: 't1' } });
    });

    it('rejects an unknown task without deleting', async () => {
      prisma.serviceTask.findUnique.mockResolvedValue(null);
      await expect(service.delete(manager, 'nope')).rejects.toThrow(
        new NotFoundException('Service task "nope" not found.'),
      );
      expect(prisma.serviceTask.delete).not.toHaveBeenCalled();
    });

    it.each([
      ['in another org', token('m1', ['MANAGER'], ['palmetto-pearl'])],
      ['without orgs', token('m1', ['MANAGER'])],
    ])("forbids a manager %s from deleting in the task's org", async (_label, actor) => {
      await expect(service.delete(actor, 't1')).rejects.toThrow(
        new ForbiddenException('You do not have access to this organization.'),
      );
      expect(prisma.serviceTask.delete).not.toHaveBeenCalled();
    });

    it('lets ADMIN delete in any org', async () => {
      await expect(service.delete(token('a1', ['ADMIN'], []), 't1')).resolves.toBe(true);
      expect(prisma.serviceTask.delete).toHaveBeenCalledWith({ where: { id: 't1' } });
    });

    // The service does not check role or assignment; the resolver's
    // maintenance:manage entitlement is what keeps employees out.
    it('does not itself restrict deletion to managers', async () => {
      await expect(service.delete(employee, 't1')).resolves.toBe(true);
    });

    it('can delete an active cleaning without any guard check', async () => {
      prisma.serviceTask.findUnique.mockResolvedValue(row({ type: ServiceTaskType.CLEANING }));
      await service.delete(manager, 't1');
      expect(prisma.serviceTask.findFirst).not.toHaveBeenCalled();
      expect(prisma.serviceTask.delete).toHaveBeenCalled();
    });

    it('propagates a failed delete', async () => {
      const err = new Error('db down');
      prisma.serviceTask.delete.mockRejectedValue(err);
      await expect(service.delete(manager, 't1')).rejects.toBe(err);
    });
  });
});
