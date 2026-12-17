import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient, RatePeriod } from '../generated/prisma/client';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env['DATABASE_URL'] }),
});

const IMAGE_EXT = 'webp';
const TOTAL_PER_ORG = 60;

type Row = Prisma.PropertyUncheckedCreateInput;

const FEATURED_HAVENWOOD: Row[] = [
  { id: 'hw-1', org: 'havenwood', name: '412 Oakridge Trail', location: 'Woodstock, GA', type: 'Single-Family Home', rateCents: 245000, ratePeriod: RatePeriod.MONTH, beds: 4, baths: 2.5, sqft: 2340, available: true, imagePath: `havenwood/hw-01.${IMAGE_EXT}`, summary: 'Two-story craftsman with fenced backyard, two-car garage, and updated kitchen.' },
  { id: 'hw-2', org: 'havenwood', name: '118 Maple Hollow Ct', location: 'Canton, GA', type: 'Single-Family Home', rateCents: 215000, ratePeriod: RatePeriod.MONTH, beds: 3, baths: 2, sqft: 1890, available: false, imagePath: `havenwood/hw-02.${IMAGE_EXT}`, summary: 'Quiet cul-de-sac ranch with open living room, covered patio, and bonus office.' },
  { id: 'hw-3', org: 'havenwood', name: '705 Cedar Brook Ln', location: 'Roswell, GA', type: 'Single-Family Home', rateCents: 285000, ratePeriod: RatePeriod.MONTH, beds: 4, baths: 3, sqft: 2680, available: true, imagePath: `havenwood/hw-03.${IMAGE_EXT}`, summary: 'Brick traditional near downtown Roswell with finished basement and screened porch.' },
  { id: 'hw-4', org: 'havenwood', name: '294 Pinecrest Dr', location: 'Marietta, GA', type: 'Single-Family Home', rateCents: 229500, ratePeriod: RatePeriod.MONTH, beds: 3, baths: 2.5, sqft: 2050, available: true, imagePath: `havenwood/hw-04.${IMAGE_EXT}`, summary: 'Bright split-level with hardwood floors, stainless appliances, and wooded lot.' },
  { id: 'hw-5', org: 'havenwood', name: '882 Willow Creek Way', location: 'Alpharetta, GA', type: 'Single-Family Home', rateCents: 310000, ratePeriod: RatePeriod.MONTH, beds: 5, baths: 3.5, sqft: 3120, available: false, imagePath: `havenwood/hw-05.${IMAGE_EXT}`, summary: 'Spacious family home in swim-tennis community with loft and level backyard.' },
  { id: 'hw-6', org: 'havenwood', name: '1540 Laurel Ridge Rd', location: 'Kennesaw, GA', type: 'Single-Family Home', rateCents: 237500, ratePeriod: RatePeriod.MONTH, beds: 4, baths: 2.5, sqft: 2210, available: true, imagePath: `havenwood/hw-06.${IMAGE_EXT}`, summary: 'Move-in ready colonial with granite island, fireplace, and spacious primary suite.' },
];

const FEATURED_PALMETTO: Row[] = [
  { id: 'pp-1', org: 'palmetto-pearl', name: 'Driftwood Point Villa', location: 'Destin, FL', type: 'Vacation Rental', rateCents: 42500, ratePeriod: RatePeriod.NIGHT, beds: 4, baths: 3.5, sqft: 2450, available: true, imagePath: `palmetto-pearl/pp-01.${IMAGE_EXT}`, summary: 'Gulf-view coastal retreat with private heated pool, wrap-around deck, and beach access.', cleaningFeeCents: 25000 },
  { id: 'pp-2', org: 'palmetto-pearl', name: 'Seagrass Cottage', location: 'Santa Rosa Beach, FL', type: 'Vacation Rental', rateCents: 36000, ratePeriod: RatePeriod.NIGHT, beds: 3, baths: 2.5, sqft: 1840, available: false, imagePath: `palmetto-pearl/pp-02.${IMAGE_EXT}`, summary: 'Steps from 30A bike path with screened porch, outdoor shower, and coastal decor.', cleaningFeeCents: 22500 },
  { id: 'pp-3', org: 'palmetto-pearl', name: 'Emerald Dune House', location: 'Seaside, FL', type: 'Vacation Rental', rateCents: 54000, ratePeriod: RatePeriod.NIGHT, beds: 5, baths: 4, sqft: 2980, available: true, imagePath: `palmetto-pearl/pp-03.${IMAGE_EXT}`, summary: 'Classic 30A beach house with gulf-breeze balconies, bunk room, and golf cart included.', cleaningFeeCents: 30000 },
  { id: 'pp-4', org: 'palmetto-pearl', name: 'Pelican Bay Escape', location: 'Miramar Beach, FL', type: 'Vacation Rental', rateCents: 31000, ratePeriod: RatePeriod.NIGHT, beds: 3, baths: 2, sqft: 1690, available: false, imagePath: `palmetto-pearl/pp-04.${IMAGE_EXT}`, summary: 'Bright beachside villa near bayfront dining with resort pool and shaded lanai.', cleaningFeeCents: 20000 },
  { id: 'pp-5', org: 'palmetto-pearl', name: 'Coral Sand Bungalow', location: 'Rosemary Beach, FL', type: 'Vacation Rental', rateCents: 39500, ratePeriod: RatePeriod.NIGHT, beds: 3, baths: 3, sqft: 1980, available: true, imagePath: `palmetto-pearl/pp-05.${IMAGE_EXT}`, summary: 'Courtyard coastal home with carriage suite and five-minute walk to the boardwalk.', cleaningFeeCents: 22500 },
  { id: 'pp-6', org: 'palmetto-pearl', name: 'Tidewater Haven', location: 'Grayton Beach, FL', type: 'Vacation Rental', rateCents: 32500, ratePeriod: RatePeriod.NIGHT, beds: 2, baths: 2, sqft: 1520, available: true, imagePath: `palmetto-pearl/pp-06.${IMAGE_EXT}`, summary: 'Laid-back Old Florida retreat near Western Lake with screened dining porch.', cleaningFeeCents: 20000 },
];

const USERS = {
  raymond: '698f0142-523e-4a1a-bc46-230fa7f70af4',
  bridgett: '48a78dbf-d1b4-4d12-8aae-06484e674c4e',
  miles: '361b3e81-ded8-443a-b20e-27974cdd7362',
  greta: '34d425d7-2be6-4d57-ab71-beed7e4918ae',
  barb: 'dd4cb997-a78e-41b7-95ad-e59597db002f',
  olivia: '9390f3ce-be95-4fb3-a0c7-eced63afb60c',
  owen: 'c338c5ff-c906-4cc0-9f7b-72885afee0e4',
};

const LEASES = [
  { id: 'lease-1', propertyId: 'hw-2', residentSub: USERS.raymond, startDate: new Date('2026-03-01'), endDate: new Date('2027-02-28'), rentCents: 215000, depositCents: 215000 },
  { id: 'lease-2', propertyId: 'hw-5', residentSub: USERS.bridgett, startDate: new Date('2026-08-01'), endDate: new Date('2027-07-31'), rentCents: 310000, depositCents: 310000 },
  { id: 'lease-3', propertyId: 'hw-9', residentSub: USERS.miles, startDate: new Date('2025-06-01'), endDate: new Date('2026-05-31'), rentCents: 275000, depositCents: 275000 },
  { id: 'lease-4', propertyId: 'hw-9', residentSub: USERS.miles, startDate: new Date('2026-06-01'), endDate: new Date('2027-05-31'), rentCents: 285000, depositCents: 285000 },
];

const STAYS = [
  { id: 'stay-1', propertyId: 'pp-3', guestSub: USERS.greta, checkIn: new Date('2026-07-04'), checkOut: new Date('2026-07-11'), guestCount: 6, nightlyRateCents: 54000, cleaningFeeCents: 30000 },
  { id: 'stay-2', propertyId: 'pp-1', guestSub: USERS.greta, checkIn: new Date('2026-12-12'), checkOut: new Date('2026-12-19'), guestCount: 4, nightlyRateCents: 42500, cleaningFeeCents: 25000 },
  { id: 'stay-3', propertyId: 'pp-5', guestSub: USERS.barb, checkIn: new Date('2027-03-14'), checkOut: new Date('2027-03-21'), guestCount: 2, nightlyRateCents: 39500, cleaningFeeCents: 22500 },
  { id: 'stay-4', propertyId: 'pp-6', guestSub: USERS.bridgett, checkIn: new Date('2027-01-08'), checkOut: new Date('2027-01-11'), guestCount: 2, nightlyRateCents: 32500, cleaningFeeCents: 20000 },
  { id: 'stay-5', propertyId: 'pp-5', guestSub: USERS.greta, checkIn: new Date('2026-10-09'), checkOut: new Date('2026-10-13'), guestCount: 3, nightlyRateCents: 39500, cleaningFeeCents: 22500 },
  { id: 'stay-6', propertyId: 'pp-6', guestSub: USERS.bridgett, checkIn: new Date('2026-11-20'), checkOut: new Date('2026-11-23'), guestCount: 2, nightlyRateCents: 32500, cleaningFeeCents: 20000 },
];

const PROPERTY_OWNERS: Record<string, { ownerSub: string; managementFeeBps: number }> = {
  'hw-2': { ownerSub: USERS.owen, managementFeeBps: 800 },
  'hw-5': { ownerSub: USERS.owen, managementFeeBps: 800 },
  'hw-9': { ownerSub: USERS.owen, managementFeeBps: 800 },
  'pp-3': { ownerSub: USERS.owen, managementFeeBps: 1800 },
  'pp-1': { ownerSub: USERS.olivia, managementFeeBps: 1800 },
  'pp-5': { ownerSub: USERS.miles, managementFeeBps: 1800 },
  'pp-6': { ownerSub: USERS.barb, managementFeeBps: 1800 },
};

const HW_STREETS = [
  'Hickory Bend Dr', 'Magnolia Trace', 'Sycamore Hill Rd', 'Briarwood Ct',
  'Dogwood Hollow Ln', 'Peachtree Crossing', 'Chestnut Grove Way', 'Riverstone Pkwy',
  'Timberline Trl', 'Meadowbrook Cir', 'Foxglove Ter', 'Autumn Leaf Dr',
  'Sweetwater Creek Rd', 'Creekside Manor Ln', 'Stonebridge Pl', 'Redbud Valley Rd',
];
const HW_CITIES = [
  'Woodstock, GA', 'Canton, GA', 'Roswell, GA', 'Marietta, GA',
  'Alpharetta, GA', 'Kennesaw, GA', 'Acworth, GA', 'Holly Springs, GA',
];
const HW_SUMMARIES = [
  'Updated craftsman with open-concept kitchen, quartz counters, and fenced backyard.',
  'Quiet neighborhood home featuring hardwood floors, two-car garage, and sunlit patio.',
  'Well-maintained family residence with spacious primary suite, loft, and wooded view.',
  'Modern suburban home close to parks and schools with stainless appliances and fireplace.',
];
const PP_PREFIXES = [
  'Oyster Shell', 'Sunlit Palm', 'Salt Marsh', 'Dune Grass', 'Blue Heron',
  'Sea Oats', 'Gulf Breeze', 'Harbor Light', 'Shell Collector', 'Sandpiper',
  'Sunset Pier', 'Coastal Pines', 'Lagoon View', 'Starfish', 'Whitecaps', 'Bayside',
];
const PP_SUFFIXES = ['Cottage', 'Villa', 'Retreat', 'House', 'Bungalow', 'Hideaway', 'Escape', 'Lodge'];
const PP_CITIES = [
  'Destin, FL', 'Santa Rosa Beach, FL', 'Seaside, FL', 'Miramar Beach, FL',
  'Rosemary Beach, FL', 'Grayton Beach, FL', 'Inlet Beach, FL', 'Alys Beach, FL',
];
const PP_SUMMARIES = [
  'Walk-to-beach getaway with heated plunge pool, summer kitchen, and breezy balconies.',
  'Bright Gulf Coast escape near 30A dining with cruiser bikes and shaded dining porch.',
  'Spacious coastal residence with bunk room, outdoor shower, and private beach access.',
  'Relaxed beach retreat featuring sunlit living spaces, coastal finishes, and bay views.',
];

const pad2 = (n: number) => String(n).padStart(2, '0');

function buildHavenwood(start: number, total: number): Row[] {
  const rows: Row[] = [];
  for (let i = start; i <= total; i++) {
    const beds = [3, 3, 4, 4, 5, 3][i % 6];
    rows.push({
      id: `hw-${i}`,
      org: 'havenwood',
      name: `${100 + ((i * 73) % 1800)} ${HW_STREETS[i % HW_STREETS.length]}`,
      location: HW_CITIES[i % HW_CITIES.length],
      type: 'Single-Family Home',
      rateCents: (1950 + beds * 150 + (i % 5) * 75) * 100,
      ratePeriod: RatePeriod.MONTH,
      beds,
      baths: beds >= 5 ? 3.5 : beds === 4 ? 2.5 : 2,
      sqft: 1680 + ((i * 137) % 1500),
      available: i % 3 !== 0,
      imagePath: `havenwood/hw-${pad2(i)}.${IMAGE_EXT}`,
      summary: HW_SUMMARIES[i % HW_SUMMARIES.length],
    });
  }
  return rows;
}

function buildPalmetto(start: number, total: number): Row[] {
  const rows: Row[] = [];
  for (let i = start; i <= total; i++) {
    const beds = [2, 3, 3, 4, 4, 5][i % 6];
    rows.push({
      id: `pp-${i}`,
      org: 'palmetto-pearl',
      name: `${PP_PREFIXES[i % PP_PREFIXES.length]} ${PP_SUFFIXES[Math.floor(i / 4) % PP_SUFFIXES.length]}`,
      location: PP_CITIES[i % PP_CITIES.length],
      type: 'Vacation Rental',
      rateCents: (240 + beds * 65 + (i % 4) * 25) * 100,
      ratePeriod: RatePeriod.NIGHT,
      beds,
      baths: beds >= 5 ? 4 : beds === 4 ? 3.5 : beds === 3 ? 2.5 : 2,
      sqft: 1350 + ((i * 149) % 1850),
      available: i % 3 !== 1,
      imagePath: `palmetto-pearl/pp-${pad2(i)}.${IMAGE_EXT}`,
      summary: PP_SUMMARIES[i % PP_SUMMARIES.length],
      cleaningFeeCents: (150 + beds * 25) * 100,
    });
  }
  return rows;
}

const PROPERTIES: Row[] = [
  ...FEATURED_HAVENWOOD,
  ...buildHavenwood(7, TOTAL_PER_ORG),
  ...FEATURED_PALMETTO,
  ...buildPalmetto(7, TOTAL_PER_ORG),
];

async function main() {
  for (const p of PROPERTIES) {
    await prisma.property.upsert({ where: { id: p.id }, update: p, create: p });
  }
  await prisma.property.updateMany({ data: { ownerSub: null, managementFeeBps: null } });
  for (const [id, data] of Object.entries(PROPERTY_OWNERS)) {
    await prisma.property.update({ where: { id }, data });
  }
  for (const l of LEASES) {
    await prisma.lease.upsert({ where: { id: l.id }, update: l, create: l });
  }
  for (const s of STAYS) {
    await prisma.stay.upsert({ where: { id: s.id }, update: s, create: s });
  }
  console.log(`Seeded ${PROPERTIES.length} properties`);
  console.log(`Assigned ${Object.keys(PROPERTY_OWNERS).length} owners`);
  console.log(`Seeded ${LEASES.length} leases`);
  console.log(`Seeded ${STAYS.length} stays`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
