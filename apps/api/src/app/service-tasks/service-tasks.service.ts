import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ConflictException
} from '@nestjs/common';
import { ServiceTaskPriority, ServiceTaskStatus, ServiceTaskType } from '@tpma-api/prisma';
import { PrismaService } from '../prisma/prisma.service';
import { KeycloakToken, hasOrgAccess } from '../auth/entitlements';
import { KeycloakAdminService } from '../auth/services/keycloak-admin.service';
import {
  CreateServiceTaskInput,
  OrgEmployeeModel,
  ServiceTask,
  UpdateServiceTaskInput,
} from './service-task.model';

@Injectable()
export class ServiceTasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly keycloakAdmin: KeycloakAdminService,
  ) {}

  listOrgEmployees(org: string): Promise<OrgEmployeeModel[]> {
    return this.keycloakAdmin.listOrgEmployees(org);
  }

  async findByOrg(org: string): Promise<ServiceTask[]> {
    const [rows, employees] = await Promise.all([
      this.prisma.serviceTask.findMany({
        where: { property: { org } },
        include: { property: { select: { org: true, name: true } } },
        orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
      }),
      this.keycloakAdmin.listOrgEmployees(org),
    ]);

    const nameBySub = new Map(employees.map((e) => [e.sub, e.name]));
    return rows.map((row) => this.toModel(row, nameBySub));
  }

  async findForEmployee(employeeSub: string, org?: string): Promise<ServiceTask[]> {
    const rows = await this.prisma.serviceTask.findMany({
      where: {
        assignedTo: employeeSub,
        ...(org ? { property: { org } } : {}),
      },
      include: { property: { select: { org: true, name: true } } },
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
    });

    return rows.map((row) => this.toModel(row));
  }

  async create(token: KeycloakToken, input: CreateServiceTaskInput): Promise<ServiceTask> {
    const title = input.title.trim();
    if (!title) {
      throw new BadRequestException('Title is required.');
    }

    const property = await this.prisma.property.findUnique({
      where: { id: input.propertyId },
      select: { id: true, org: true, name: true },
    });
    if (!property) {
      throw new NotFoundException(`Property "${input.propertyId}" not found.`);
    }
    if (!hasOrgAccess(token, property.org)) {
      await this.assertNoActiveCleaning(property.id, input.type);
      throw new ForbiddenException('You do not have access to this organization.');
    }

    const assignedTo = input.assignedTo?.trim() || null;
    const nameBySub = await this.resolveAssignee(property.org, assignedTo);

    const created = await this.prisma.serviceTask.create({
      data: {
        propertyId: property.id,
        type: input.type,
        title,
        notes: input.notes?.trim() || null,
        priority: input.priority ?? ServiceTaskPriority.NORMAL,
        assignedTo,
      },
      include: { property: { select: { org: true, name: true } } },
    });

    return this.toModel(created, nameBySub);
  }

  async update(
    token: KeycloakToken,
    input: UpdateServiceTaskInput,
    canManage: boolean,
  ): Promise<ServiceTask> {
    const existing = await this.prisma.serviceTask.findUnique({
      where: { id: input.id },
      include: { property: { select: { org: true, name: true } } },
    });
    if (!existing) {
      throw new NotFoundException(`Service task "${input.id}" not found.`);
    }

    this.assertCanUpdate(token, existing.property.org, existing.assignedTo, input, canManage);
    if (existing.status === ServiceTaskStatus.COMPLETED && input.status && input.status !== ServiceTaskStatus.COMPLETED) {
      await this.assertNoActiveCleaning(existing.propertyId, existing.type, existing.id);
    }

    const data: {
      status?: UpdateServiceTaskInput['status'];
      notes?: string | null;
      assignedTo?: string | null;
    } = {};

    if (input.status !== undefined) data.status = input.status;
    if (input.notes !== undefined) data.notes = input.notes?.trim() || null;

    let nameBySub: Map<string, string>;
    if (canManage && input.assignedTo !== undefined) {
      const nextAssignee = input.assignedTo?.trim() || null;
      nameBySub = await this.resolveAssignee(existing.property.org, nextAssignee);
      data.assignedTo = nextAssignee;
    } else {
      nameBySub = await this.lookupEmployeeNames(existing.property.org, existing.assignedTo);
    }

    const updated = await this.prisma.serviceTask.update({
      where: { id: existing.id },
      data,
      include: { property: { select: { org: true, name: true } } },
    });

    return this.toModel(updated, nameBySub);
  }

  async delete(token: KeycloakToken, id: string): Promise<boolean> {
    const existing = await this.prisma.serviceTask.findUnique({
      where: { id },
      select: { id: true, property: { select: { org: true } } },
    });
    if (!existing) {
      throw new NotFoundException(`Service task "${id}" not found.`);
    }
    if (!hasOrgAccess(token, existing.property.org)) {
      throw new ForbiddenException('You do not have access to this organization.');
    }
    await this.prisma.serviceTask.delete({ where: { id: existing.id } });
    return true;
  }

  private assertCanUpdate(
    token: KeycloakToken,
    org: string,
    currentAssignee: string | null,
    input: UpdateServiceTaskInput,
    canManage: boolean,
  ): void {
    if (!hasOrgAccess(token, org)) {
      throw new ForbiddenException('You do not have access to this organization.');
    }
    if (canManage) return;
    if (currentAssignee !== token.sub) {
      throw new ForbiddenException('Employees can only update tasks assigned to them.');
    }
    if (input.assignedTo !== undefined) {
      throw new ForbiddenException('Only managers can reassign service tasks.');
    }
  }

  private async resolveAssignee(org: string, sub: string | null): Promise<Map<string, string>> {
    const nameBySub = new Map<string, string>();
    if (!sub) return nameBySub;

    const employees = await this.keycloakAdmin.listOrgEmployees(org);
    const match = employees.find((e) => e.sub === sub);
    if (!match) {
      throw new BadRequestException('Assignee must be an employee in this organization.');
    }
    nameBySub.set(match.sub, match.name);
    return nameBySub;
  }

  private async lookupEmployeeNames(
    org: string,
    assignedTo: string | null,
  ): Promise<Map<string, string>> {
    if (!assignedTo) return new Map();
    const employees = await this.keycloakAdmin.listOrgEmployees(org);
    return new Map(employees.map((e) => [e.sub, e.name]));
  }

  private toModel(
    row: {
      id: string;
      propertyId: string;
      type: ServiceTask['type'];
      title: string;
      notes: string | null;
      priority: ServiceTask['priority'];
      status: ServiceTask['status'];
      assignedTo: string | null;
      createdAt: Date;
      updatedAt: Date;
      property: { org: string; name: string };
    },
    nameBySub?: Map<string, string>,
  ): ServiceTask {
    return {
      id: row.id,
      org: row.property.org,
      propertyId: row.propertyId,
      propertyName: row.property.name,
      type: row.type,
      title: row.title,
      notes: row.notes,
      priority: row.priority,
      status: row.status,
      assignedTo: row.assignedTo,
      assignedToName: row.assignedTo ? (nameBySub?.get(row.assignedTo) ?? null) : null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private async assertNoActiveCleaning(
    propertyId: string,
    type: ServiceTaskType,
    excludeId?: string,
  ): Promise<void> {
    if (type !== ServiceTaskType.CLEANING) return;
    const active = await this.prisma.serviceTask.findFirst({
      where: {
        propertyId,
        type: ServiceTaskType.CLEANING,
        status: { not: ServiceTaskStatus.COMPLETED },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    if (active) {
      throw new ConflictException('This property already has an active cleaning assignment.');
    }
  }
}
