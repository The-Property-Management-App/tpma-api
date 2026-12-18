import { ForbiddenException, Injectable } from '@nestjs/common';
import { hasOrgAccess, KeycloakToken, rolesForToken } from '../auth/entitlements';
import { KeycloakAdminService } from '../auth/services/keycloak-admin.service';
import { LeasesService } from '../leases/leases.service';
import { PrismaService } from '../prisma/prisma.service';
import { StaysService } from '../stays/stays.service';
import { CustomerAccount } from './account.model';

@Injectable()
export class AccountsService {
  constructor(
    private readonly keycloakAdmin: KeycloakAdminService,
    private readonly stays: StaysService,
    private readonly leases: LeasesService,
    private readonly prisma: PrismaService,
  ) {}

  async listByOrg(org: string): Promise<CustomerAccount[]> {
    const [customers, orgStays, orgLeases] = await Promise.all([
      this.keycloakAdmin.listOrgCustomers(org),
      this.stays.findByOrg(org),
      this.leases.findByOrg(org),
    ]);

    return customers.map((c) => ({
      ...c,
      stays: orgStays.filter((s) => s.guestSub === c.sub),
      leases: orgLeases.filter((l) => l.residentSub === c.sub),
    }));
  }

  async deleteCustomer(org: string, userSub: string, actor: KeycloakToken): Promise<boolean> {
    if (userSub === actor.sub) {
      throw new ForbiddenException('You cannot delete your own account.');
    }
    if (!hasOrgAccess(actor, org)) {
      throw new ForbiddenException('Not authorized to manage users for this organization.');
    }

    const groups = await this.keycloakAdmin.getUserGroups(userSub);
    if (!rolesForToken(actor).includes('ADMIN') && !groups.includes(org)) {
      throw new ForbiddenException('User does not belong to this organization.');
    }

    await this.keycloakAdmin.deleteCustomerUser(userSub);
    await this.prisma.$transaction([
      this.prisma.stay.deleteMany({ where: { guestSub: userSub } }),
      this.prisma.lease.deleteMany({ where: { residentSub: userSub } }),
    ]);
    return true;
  }
}
