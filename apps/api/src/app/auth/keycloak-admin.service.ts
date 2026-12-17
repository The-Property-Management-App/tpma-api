import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

interface TokenCache {
  token: string;
  expiresAt: number;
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
}
