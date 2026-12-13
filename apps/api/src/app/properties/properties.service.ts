import { Injectable } from '@nestjs/common';
import { Property } from './property.model';

const IMAGE_BASE = 'http://localhost:3000/images';
const IMAGE_EXT = 'webp'; // <-- match the extension you used for hw-01 / pp-01

const FEATURED_HAVENWOOD: Property[] = [
  {
    id: 'hw-1',
    org: 'havenwood',
    name: '412 Oakridge Trail',
    location: 'Woodstock, GA',
    type: 'Single-Family Home',
    rateLabel: '$2,450 / mo',
    beds: 4,
    baths: 2.5,
    sqft: 2340,
    available: true,
    imageUrl: `${IMAGE_BASE}/havenwood/hw-01.${IMAGE_EXT}`,
    summary: 'Two-story craftsman with fenced backyard, two-car garage, and updated kitchen.',
  },
  {
    id: 'hw-2',
    org: 'havenwood',
    name: '118 Maple Hollow Ct',
    location: 'Canton, GA',
    type: 'Single-Family Home',
    rateLabel: '$2,150 / mo',
    beds: 3,
    baths: 2,
    sqft: 1890,
    available: false,
    imageUrl: `${IMAGE_BASE}/havenwood/hw-02.${IMAGE_EXT}`,
    summary: 'Quiet cul-de-sac ranch with open living room, covered patio, and bonus office.',
  },
  {
    id: 'hw-3',
    org: 'havenwood',
    name: '705 Cedar Brook Ln',
    location: 'Roswell, GA',
    type: 'Single-Family Home',
    rateLabel: '$2,850 / mo',
    beds: 4,
    baths: 3,
    sqft: 2680,
    available: true,
    imageUrl: `${IMAGE_BASE}/havenwood/hw-03.${IMAGE_EXT}`,
    summary: 'Brick traditional near downtown Roswell with finished basement and screened porch.',
  },
  {
    id: 'hw-4',
    org: 'havenwood',
    name: '294 Pinecrest Dr',
    location: 'Marietta, GA',
    type: 'Single-Family Home',
    rateLabel: '$2,295 / mo',
    beds: 3,
    baths: 2.5,
    sqft: 2050,
    available: true,
    imageUrl: `${IMAGE_BASE}/havenwood/hw-04.${IMAGE_EXT}`,
    summary: 'Bright split-level with hardwood floors, stainless appliances, and wooded lot.',
  },
  {
    id: 'hw-5',
    org: 'havenwood',
    name: '882 Willow Creek Way',
    location: 'Alpharetta, GA',
    type: 'Single-Family Home',
    rateLabel: '$3,100 / mo',
    beds: 5,
    baths: 3.5,
    sqft: 3120,
    available: false,
    imageUrl: `${IMAGE_BASE}/havenwood/hw-05.${IMAGE_EXT}`,
    summary: 'Spacious family home in swim-tennis community with loft and level backyard.',
  },
  {
    id: 'hw-6',
    org: 'havenwood',
    name: '1540 Laurel Ridge Rd',
    location: 'Kennesaw, GA',
    type: 'Single-Family Home',
    rateLabel: '$2,375 / mo',
    beds: 4,
    baths: 2.5,
    sqft: 2210,
    available: true,
    imageUrl: `${IMAGE_BASE}/havenwood/hw-06.${IMAGE_EXT}`,
    summary: 'Move-in ready colonial with granite island, fireplace, and spacious primary suite.',
  },
];

const FEATURED_PALMETTO: Property[] = [
  {
    id: 'pp-1',
    org: 'palmetto-pearl',
    name: 'Driftwood Point Villa',
    location: 'Destin, FL',
    type: 'Vacation Rental',
    rateLabel: '$425 / night',
    beds: 4,
    baths: 3.5,
    sqft: 2450,
    available: true,
    imageUrl: `${IMAGE_BASE}/palmetto-pearl/pp-01.${IMAGE_EXT}`,
    summary: 'Gulf-view coastal retreat with private heated pool, wrap-around deck, and beach access.',
  },
  {
    id: 'pp-2',
    org: 'palmetto-pearl',
    name: 'Seagrass Cottage',
    location: 'Santa Rosa Beach, FL',
    type: 'Vacation Rental',
    rateLabel: '$360 / night',
    beds: 3,
    baths: 2.5,
    sqft: 1840,
    available: false,
    imageUrl: `${IMAGE_BASE}/palmetto-pearl/pp-02.${IMAGE_EXT}`,
    summary: 'Steps from 30A bike path with screened porch, outdoor shower, and coastal decor.',
  },
  {
    id: 'pp-3',
    org: 'palmetto-pearl',
    name: 'Emerald Dune House',
    location: 'Seaside, FL',
    type: 'Vacation Rental',
    rateLabel: '$540 / night',
    beds: 5,
    baths: 4,
    sqft: 2980,
    available: true,
    imageUrl: `${IMAGE_BASE}/palmetto-pearl/pp-03.${IMAGE_EXT}`,
    summary: 'Classic 30A beach house with gulf-breeze balconies, bunk room, and golf cart included.',
  },
  {
    id: 'pp-4',
    org: 'palmetto-pearl',
    name: 'Pelican Bay Escape',
    location: 'Miramar Beach, FL',
    type: 'Vacation Rental',
    rateLabel: '$310 / night',
    beds: 3,
    baths: 2,
    sqft: 1690,
    available: false,
    imageUrl: `${IMAGE_BASE}/palmetto-pearl/pp-04.${IMAGE_EXT}`,
    summary: 'Bright beachside villa near bayfront dining with resort pool and shaded lanai.',
  },
  {
    id: 'pp-5',
    org: 'palmetto-pearl',
    name: 'Coral Sand Bungalow',
    location: 'Rosemary Beach, FL',
    type: 'Vacation Rental',
    rateLabel: '$395 / night',
    beds: 3,
    baths: 3,
    sqft: 1980,
    available: true,
    imageUrl: `${IMAGE_BASE}/palmetto-pearl/pp-05.${IMAGE_EXT}`,
    summary: 'Courtyard coastal home with carriage suite and five-minute walk to the boardwalk.',
  },
  {
    id: 'pp-6',
    org: 'palmetto-pearl',
    name: 'Tidewater Haven',
    location: 'Grayton Beach, FL',
    type: 'Vacation Rental',
    rateLabel: '$325 / night',
    beds: 2,
    baths: 2,
    sqft: 1520,
    available: true,
    imageUrl: `${IMAGE_BASE}/palmetto-pearl/pp-06.${IMAGE_EXT}`,
    summary: 'Laid-back Old Florida retreat near Western Lake with screened dining porch.',
  },
];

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

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function buildAdditionalHavenwood(start: number, total: number): Property[] {
  const items: Property[] = [];
  for (let i = start; i <= total; i++) {
    const beds = [3, 3, 4, 4, 5, 3][i % 6];
    const baths = beds >= 5 ? 3.5 : beds === 4 ? 2.5 : 2;
    const sqft = 1680 + ((i * 137) % 1500);
    const rent = 1950 + beds * 150 + ((i % 5) * 75);
    const streetNum = 100 + ((i * 73) % 1800);
    items.push({
      id: `hw-${i}`,
      org: 'havenwood',
      name: `${streetNum} ${HW_STREETS[i % HW_STREETS.length]}`,
      location: HW_CITIES[i % HW_CITIES.length],
      type: 'Single-Family Home',
      rateLabel: `$${rent.toLocaleString()} / mo`,
      beds,
      baths,
      sqft,
      available: i % 3 !== 0,
      imageUrl: `${IMAGE_BASE}/havenwood/hw-${pad2(i)}.${IMAGE_EXT}`,
      summary: HW_SUMMARIES[i % HW_SUMMARIES.length],
    });
  }
  return items;
}

function buildAdditionalPalmetto(start: number, total: number): Property[] {
  const items: Property[] = [];
  for (let i = start; i <= total; i++) {
    const beds = [2, 3, 3, 4, 4, 5][i % 6];
    const baths = beds >= 5 ? 4 : beds === 4 ? 3.5 : beds === 3 ? 2.5 : 2;
    const sqft = 1350 + ((i * 149) % 1850);
    const rate = 240 + beds * 65 + ((i % 4) * 25);
    items.push({
      id: `pp-${i}`,
      org: 'palmetto-pearl',
      name: `${PP_PREFIXES[i % PP_PREFIXES.length]} ${PP_SUFFIXES[Math.floor(i / 4) % PP_SUFFIXES.length]}`,
      location: PP_CITIES[i % PP_CITIES.length],
      type: 'Vacation Rental',
      rateLabel: `$${rate} / night`,
      beds,
      baths,
      sqft,
      available: i % 3 !== 1,
      imageUrl: `${IMAGE_BASE}/palmetto-pearl/pp-${pad2(i)}.${IMAGE_EXT}`,
      summary: PP_SUMMARIES[i % PP_SUMMARIES.length],
    });
  }
  return items;
}

const TOTAL_PER_ORG = 60;

const SEED_PROPERTIES: Property[] = [
  ...FEATURED_HAVENWOOD,
  ...buildAdditionalHavenwood(7, TOTAL_PER_ORG),
  ...FEATURED_PALMETTO,
  ...buildAdditionalPalmetto(7, TOTAL_PER_ORG),
];

@Injectable()
export class PropertiesService {
  findByOrg(org: string): Property[] {
    return SEED_PROPERTIES.filter((p) => p.org === org);
  }

  findById(id: string): Property | null {
    return SEED_PROPERTIES.find((p) => p.id === id) ?? null;
  }
}
