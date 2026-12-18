import { Injectable, ServiceUnavailableException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const STAFF_ROLES = new Set(['EMPLOYEE', 'MANAGER', 'ADMIN']);
const CUSTOMER_ROLES = new Set(['GUEST', 'RESIDENT', 'OWNER']);

export interface KeycloakUserSummary {
  sub: string;
  username: string;
  name: string;
  email: string | null;
  roles: string[];
}

interface TokenCache {
  token: string;
  expiresAt: number;
}

export interface OrgEmployee {
  sub: string;
  name: string;
  email: string;
}

@Injectable()
export class KeycloakAdminService {
  private readonly adminUrl: string;
  private readonly realm: string;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private cache: TokenCache | null = null;

  constructor(config: ConfigService) {
    const rawUrl = config.getOrThrow<string>('KEYCLOAK_ADMIN_URL');
    let end = rawUrl.length;
    while (end > 0 && rawUrl[end - 1] === '/') end--;
    this.adminUrl = rawUrl.slice(0, end);
    this.realm = config.getOrThrow<string>('KEYCLOAK_REALM');
    this.clientId = config.getOrThrow<string>('KEYCLOAK_ADMIN_CLIENT_ID');
    this.clientSecret = config.getOrThrow<string>('KEYCLOAK_ADMIN_CLIENT_SECRET');
  }

  async grantGuestAccess(userSub: string, orgGroupName: string): Promise<void> {
    const token = await this.getAccessToken();
    const base = `${this.adminUrl}/admin/realms/${encodeURIComponent(this.realm)}`;
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    // 1. Look up and assign the GUEST realm role (idempotent in Keycloak)
    const roleRes = await fetch(`${base}/roles/GUEST`, { headers });
    if (!roleRes.ok) {
      const body = await roleRes.text();
      const wwwAuth = roleRes.headers.get('www-authenticate') ?? '';
      throw new ServiceUnavailableException(
        `Keycloak role lookup failed (${roleRes.status}): ${wwwAuth} ${body}`.trim(),
      );
    }
    const role = (await roleRes.json()) as { id: string; name: string };

    const assignRes = await fetch(
      `${base}/users/${encodeURIComponent(userSub)}/role-mappings/realm`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify([{ id: role.id, name: role.name }]),
      },
    );
    if (!assignRes.ok) {
      throw new ServiceUnavailableException(`Keycloak role assign failed (${assignRes.status}).`);
    }

    // 2. Look up and join the property's org group (idempotent in Keycloak)
    const groupRes = await fetch(
      `${base}/groups?search=${encodeURIComponent(orgGroupName)}&exact=true`,
      { headers },
    );
    if (!groupRes.ok) {
      throw new ServiceUnavailableException(`Keycloak group lookup failed (${groupRes.status}).`);
    }
    const groups = (await groupRes.json()) as Array<{ id: string; name: string }>;
    const group = groups.find((g) => g.name === orgGroupName);
    if (!group) {
      throw new ServiceUnavailableException(`Keycloak group "${orgGroupName}" not found.`);
    }

    const joinRes = await fetch(
      `${base}/users/${encodeURIComponent(userSub)}/groups/${encodeURIComponent(group.id)}`,
      { method: 'PUT', headers },
    );
    if (!joinRes.ok) {
      throw new ServiceUnavailableException(`Keycloak group join failed (${joinRes.status}).`);
    }
  }

  private async getAccessToken(): Promise<string> {
    if (this.cache && Date.now() < this.cache.expiresAt) {
      return this.cache.token;
    }
    const res = await fetch(
      `${this.adminUrl}/realms/${encodeURIComponent(this.realm)}/protocol/openid-connect/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: this.clientId,
          client_secret: this.clientSecret,
        }),
      },
    );
    if (!res.ok) {
      throw new ServiceUnavailableException(`Keycloak service-account auth failed (${res.status}).`);
    }
    const data = (await res.json()) as { access_token: string; expires_in: number };
    this.cache = {
      token: data.access_token,
      expiresAt: Date.now() + Math.max(0, data.expires_in - 15) * 1000,
    };
    return data.access_token;
  }

  async listOrgCustomers(orgGroupName: string): Promise<KeycloakUserSummary[]> {
    const token = await this.getAccessToken();
    const base = `${this.adminUrl}/admin/realms/${encodeURIComponent(this.realm)}`;
    const headers = { Authorization: `Bearer ${token}` };

    const groupRes = await fetch(
      `${base}/groups?search=${encodeURIComponent(orgGroupName)}&exact=true`,
      { headers },
    );
    if (!groupRes.ok) {
      throw new ServiceUnavailableException(`Keycloak group lookup failed (${groupRes.status}).`);
    }
    const groups = (await groupRes.json()) as Array<{ id: string; name: string }>;
    const group = groups.find((g) => g.name === orgGroupName);
    if (!group) return [];

    const membersRes = await fetch(
      `${base}/groups/${encodeURIComponent(group.id)}/members?max=100`,
      { headers },
    );
    if (!membersRes.ok) {
      throw new ServiceUnavailableException(`Keycloak group members failed (${membersRes.status}).`);
    }
    const members = (await membersRes.json()) as Array<{
      id: string;
      username: string;
      firstName?: string;
      lastName?: string;
      email?: string;
    }>;

    const results: KeycloakUserSummary[] = [];
    for (const m of members) {
      const roles = await this.fetchRealmRoles(base, headers, m.id);
      if (roles.some((r) => STAFF_ROLES.has(r))) continue;
      results.push({
        sub: m.id,
        username: m.username,
        name: [m.firstName, m.lastName].filter(Boolean).join(' ') || m.username,
        email: m.email ?? null,
        roles: roles.filter((r) => CUSTOMER_ROLES.has(r)),
      });
    }
    return results;
  }

  async getUserGroups(userSub: string): Promise<string[]> {
    const token = await this.getAccessToken();
    const base = `${this.adminUrl}/admin/realms/${encodeURIComponent(this.realm)}`;
    const res = await fetch(`${base}/users/${encodeURIComponent(userSub)}/groups`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 404) throw new NotFoundException('User not found.');
    if (!res.ok) {
      throw new ServiceUnavailableException(`Keycloak user groups failed (${res.status}).`);
    }
    const groups = (await res.json()) as Array<{ name: string }>;
    return groups.map((g) => g.name);
  }

  async deleteCustomerUser(userSub: string): Promise<void> {
    const token = await this.getAccessToken();
    const base = `${this.adminUrl}/admin/realms/${encodeURIComponent(this.realm)}`;
    const headers = { Authorization: `Bearer ${token}` };

    const roles = await this.fetchRealmRoles(base, headers, userSub);
    if (roles.some((r) => STAFF_ROLES.has(r))) {
      throw new ForbiddenException('Staff accounts cannot be deleted from customer management.');
    }

    const delRes = await fetch(`${base}/users/${encodeURIComponent(userSub)}`, {
      method: 'DELETE',
      headers,
    });
    if (delRes.status === 404) throw new NotFoundException('User not found.');
    if (!delRes.ok) {
      throw new ServiceUnavailableException(`Keycloak user delete failed (${delRes.status}).`);
    }
  }

  private async fetchRealmRoles(
    base: string,
    headers: Record<string, string>,
    userSub: string,
  ): Promise<string[]> {
    const res = await fetch(
      `${base}/users/${encodeURIComponent(userSub)}/role-mappings/realm`,
      { headers },
    );
    if (res.status === 404) throw new NotFoundException('User not found.');
    if (!res.ok) {
      throw new ServiceUnavailableException(`Keycloak role lookup failed (${res.status}).`);
    }
    const roles = (await res.json()) as Array<{ name: string }>;
    return roles.map((r) => r.name);
  }

  async listOrgEmployees(orgGroupName: string): Promise<OrgEmployee[]> {
    const token = await this.getAccessToken();
    const base = `${this.adminUrl}/admin/realms/${encodeURIComponent(this.realm)}`;
    const headers = { Authorization: `Bearer ${token}` };

    const groupRes = await fetch(
      `${base}/groups?search=${encodeURIComponent(orgGroupName)}&exact=true`,
      { headers },
    );
    if (!groupRes.ok) {
      throw new ServiceUnavailableException(`Keycloak group lookup failed (${groupRes.status}).`);
    }
    const groups = (await groupRes.json()) as Array<{ id: string; name: string }>;
    const group = groups.find((g) => g.name === orgGroupName);
    if (!group) return [];

    const membersRes = await fetch(
      `${base}/groups/${encodeURIComponent(group.id)}/members?max=200`,
      { headers },
    );
    if (!membersRes.ok) {
      throw new ServiceUnavailableException(`Keycloak group members failed (${membersRes.status}).`);
    }
    const members = (await membersRes.json()) as Array<{
      id: string;
      username?: string;
      firstName?: string;
      lastName?: string;
      email?: string;
    }>;

    const results = await Promise.all(
      members.map(async (m): Promise<OrgEmployee | null> => {
        const rolesRes = await fetch(
          `${base}/users/${encodeURIComponent(m.id)}/role-mappings/realm`,
          { headers },
        );
        if (!rolesRes.ok) return null;
        const roles = (await rolesRes.json()) as Array<{ name: string }>;
        if (!roles.some((r) => r.name === 'EMPLOYEE')) return null;

        const fullName = [m.firstName, m.lastName].filter(Boolean).join(' ').trim();
        return {
          sub: m.id,
          name: fullName || m.username || m.email || m.id,
          email: m.email ?? '',
        };
      }),
    );

    return results
      .filter((e): e is OrgEmployee => e !== null)
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}
