/** D3: the virtual office. See docs/plan/D3_OFFICE.md. */

export const OFFICE_WIDTH = 24;
export const OFFICE_HEIGHT = 14;

export const OFFICE_ZONE_KINDS = ['desks', 'focus', 'lounge', 'meeting'] as const;
export type OfficeZoneKind = (typeof OFFICE_ZONE_KINDS)[number];

export interface OfficeZone {
  id: string;
  kind: OfficeZoneKind;
  name: string;
  /** Top-left tile and size, in tiles. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The floor every workspace starts with. Tiles outside every zone are corridor (walkable). */
export const OFFICE_ZONES: readonly OfficeZone[] = [
  { id: 'desks', kind: 'desks', name: 'Open desks', x: 1, y: 1, w: 10, h: 6 },
  { id: 'focus', kind: 'focus', name: 'Focus area', x: 1, y: 8, w: 7, h: 5 },
  { id: 'lounge', kind: 'lounge', name: 'Lounge', x: 9, y: 8, w: 6, h: 5 },
  { id: 'aurora', kind: 'meeting', name: 'Aurora', x: 13, y: 1, w: 5, h: 4 },
  { id: 'borealis', kind: 'meeting', name: 'Borealis', x: 19, y: 1, w: 4, h: 4 },
  { id: 'cosmos', kind: 'meeting', name: 'Cosmos', x: 17, y: 7, w: 6, h: 6 },
];

/** Walls: the outer edge of the floor. Everything else can be stood on. */
export function isWalkable(x: number, y: number): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 1 && y >= 1 && x <= OFFICE_WIDTH - 2 && y <= OFFICE_HEIGHT - 2;
}

export function zoneAt(x: number, y: number, zones: readonly OfficeZone[] = OFFICE_ZONES): OfficeZone | null {
  return zones.find((zone) => x >= zone.x && x < zone.x + zone.w && y >= zone.y && y < zone.y + zone.h) ?? null;
}

/** The public channel behind a meeting room: its chat and its huddle. */
export function meetingRoomChannelName(zone: OfficeZone): string {
  return `room-${zone.id}`;
}

/** Limits on a customized floor, enforced on the server by validateOfficeZones. */
export const MAX_OFFICE_ZONES = 24;
export const MAX_OFFICE_ZONE_NAME = 40;
const OFFICE_ZONE_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;

/**
 * Checks a floor a workspace wants to save. Returns an error message to show, or null when the
 * floor is fine. Rooms must have valid ids and kinds, sit inside the walls, not overlap, and the
 * floor must keep at least one desks area (that's where people are seated when they arrive).
 */
export function validateOfficeZones(zones: unknown): string | null {
  if (!Array.isArray(zones)) return 'A floor needs a list of rooms';
  if (zones.length < 1) return 'A floor needs at least one room';
  if (zones.length > MAX_OFFICE_ZONES) return `A floor can have at most ${MAX_OFFICE_ZONES} rooms`;
  const ids = new Set<string>();
  for (const zone of zones as OfficeZone[]) {
    if (!zone || typeof zone !== 'object') return 'Each room must be an object';
    if (typeof zone.id !== 'string' || !OFFICE_ZONE_ID.test(zone.id)) return 'Each room needs an id of lowercase letters, numbers and dashes';
    if (ids.has(zone.id)) return `Two rooms share the id “${zone.id}”`;
    ids.add(zone.id);
    if (!(OFFICE_ZONE_KINDS as readonly string[]).includes(zone.kind)) return `“${zone.id}” has an unknown kind`;
    if (typeof zone.name !== 'string' || zone.name.trim().length < 1) return 'Each room needs a name';
    if (zone.name.length > MAX_OFFICE_ZONE_NAME) return `A room name can be at most ${MAX_OFFICE_ZONE_NAME} characters`;
    for (const value of [zone.x, zone.y, zone.w, zone.h]) if (!Number.isInteger(value)) return `“${zone.id}” has a non-whole position or size`;
    if (zone.w < 1 || zone.h < 1) return `“${zone.id}” must be at least one tile across`;
    if (zone.x < 1 || zone.y < 1 || zone.x + zone.w > OFFICE_WIDTH - 1 || zone.y + zone.h > OFFICE_HEIGHT - 1) return `“${zone.id}” falls outside the floor`;
  }
  for (let i = 0; i < zones.length; i++)
    for (let j = i + 1; j < zones.length; j++) {
      const a = zones[i] as OfficeZone;
      const b = zones[j] as OfficeZone;
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) return `“${a.name || a.id}” and “${b.name || b.id}” overlap`;
    }
  if (!(zones as OfficeZone[]).some((zone) => zone.kind === 'desks')) return 'A floor needs at least one desks area';
  return null;
}

/** What people choose; "in a meeting" and "offline" are worked out by the server. */
export const OFFICE_CHOSEN_STATUSES = ['available', 'focused', 'away'] as const;
export type OfficeChosenStatus = (typeof OFFICE_CHOSEN_STATUSES)[number];
export type OfficeStatus = OfficeChosenStatus | 'in_meeting' | 'offline';

export function isOfficeChosenStatus(value: unknown): value is OfficeChosenStatus {
  return typeof value === 'string' && (OFFICE_CHOSEN_STATUSES as readonly string[]).includes(value);
}

/** No sign of someone for this long and they show as offline. */
export const OFFICE_OFFLINE_AFTER_MS = 3 * 60_000;

/** How someone shows: offline first, then a huddle, then the focus area, then their choice. */
export function officeStatus(input: { chosen: OfficeChosenStatus; lastSeenAt: Date; inCall: boolean; x: number; y: number; zones?: readonly OfficeZone[] }, now: Date): OfficeStatus {
  if (now.getTime() - input.lastSeenAt.getTime() > OFFICE_OFFLINE_AFTER_MS) return 'offline';
  if (input.inCall) return 'in_meeting';
  if (input.chosen === 'away') return 'away';
  if (input.chosen === 'focused' || zoneAt(input.x, input.y, input.zones)?.kind === 'focus') return 'focused';
  return 'available';
}

export interface OfficePersonResponse {
  userId: string;
  name: string;
  x: number;
  y: number;
  status: OfficeStatus;
  chosenStatus: OfficeChosenStatus;
  /** The zone they're standing in, if any. */
  zoneId: string | null;
}

export interface OfficeResponse {
  workspaceId: string;
  people: OfficePersonResponse[];
}
