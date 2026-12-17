const { PrismaPg, connect, disconnect, clientOptions } = vi.hoisted(() => ({
  PrismaPg: vi.fn(function (this: { opts: unknown }, opts: unknown) {
    this.opts = opts;
  }),
  connect: vi.fn(async () => undefined),
  disconnect: vi.fn(async () => undefined),
  clientOptions: [] as unknown[],
}));

vi.mock('@prisma/adapter-pg', () => ({ PrismaPg }));
vi.mock('@tpma-api/prisma', () => ({
  PrismaClient: class {
    constructor(opts: unknown) {
      clientOptions.push(opts);
    }
    $connect = connect;
    $disconnect = disconnect;
  },
}));

import { PrismaService } from './prisma.service';

describe('PrismaService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clientOptions.length = 0;
    vi.stubEnv('DATABASE_URL', 'postgresql://u:p@db.test:5432/tpma');
  });

  afterEach(() => vi.unstubAllEnvs());

  it('builds a pg adapter from DATABASE_URL and hands it to PrismaClient', () => {
    new PrismaService();
    expect(PrismaPg).toHaveBeenCalledWith({ connectionString: 'postgresql://u:p@db.test:5432/tpma' });
    expect(clientOptions).toEqual([{ adapter: expect.objectContaining({ opts: { connectionString: 'postgresql://u:p@db.test:5432/tpma' } }) }]);
  });

  it('does not connect until the module initialises', async () => {
    const service = new PrismaService();
    expect(connect).not.toHaveBeenCalled();
    await service.onModuleInit();
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it('disconnects when the module is destroyed', async () => {
    await new PrismaService().onModuleDestroy();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('propagates connection failures so the app fails to start', async () => {
    connect.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    await expect(new PrismaService().onModuleInit()).rejects.toThrow('ECONNREFUSED');
  });
});
