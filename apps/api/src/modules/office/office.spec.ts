import { isWalkable, meetingRoomChannelName, OFFICE_ZONES, officeStatus, validateOfficeZones, zoneAt, type OfficeZone } from '@taskflow/shared-types';
import { describe, expect, it } from 'vitest';

const now = new Date('2026-11-09T12:00:00Z');
const seen = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000);

describe('the office floor', () => {
  it('has walls on its edge and nowhere else', () => {
    expect(isWalkable(0, 5)).toBe(false);
    expect(isWalkable(23, 5)).toBe(false);
    expect(isWalkable(5, 13)).toBe(false);
    expect(isWalkable(1, 1)).toBe(true);
    expect(isWalkable(22, 12)).toBe(true);
    expect(isWalkable(2.5, 3)).toBe(false);
  });

  it('keeps every zone on the floor, without overlaps', () => {
    for (const zone of OFFICE_ZONES) {
      expect(isWalkable(zone.x, zone.y) && isWalkable(zone.x + zone.w - 1, zone.y + zone.h - 1)).toBe(true);
      for (let x = zone.x; x < zone.x + zone.w; x++) for (let y = zone.y; y < zone.y + zone.h; y++) expect(zoneAt(x, y)?.id).toBe(zone.id);
    }
    expect(meetingRoomChannelName(OFFICE_ZONES.find((zone) => zone.id === 'aurora')!)).toBe('room-aurora');
  });
});

describe('officeStatus', () => {
  const base = { chosen: 'available' as const, lastSeenAt: seen(0), inCall: false, x: 2, y: 2 };
  it('goes offline after a few quiet minutes, whatever else', () => {
    expect(officeStatus({ ...base, inCall: true, lastSeenAt: seen(4) }, now)).toBe('offline');
  });
  it('shows a huddle over the chosen state', () => {
    expect(officeStatus({ ...base, chosen: 'away', inCall: true }, now)).toBe('in_meeting');
  });
  it('shows away when chosen, and focused when chosen or in the focus area', () => {
    expect(officeStatus({ ...base, chosen: 'away' }, now)).toBe('away');
    expect(officeStatus({ ...base, chosen: 'focused' }, now)).toBe('focused');
    expect(officeStatus({ ...base, x: 2, y: 9 }, now)).toBe('focused');
    expect(officeStatus(base, now)).toBe('available');
  });

  it('reads the focus area from a custom floor, not the default', () => {
    const zones: OfficeZone[] = [
      { id: 'desks', kind: 'desks', name: 'Desks', x: 1, y: 1, w: 4, h: 4 },
      { id: 'quiet', kind: 'focus', name: 'Quiet', x: 6, y: 6, w: 4, h: 4 },
    ];
    // (2,2) is the default focus area but plain desks on this floor; (7,7) is this floor's focus area.
    expect(officeStatus({ ...base, x: 2, y: 2, zones }, now)).toBe('available');
    expect(officeStatus({ ...base, x: 7, y: 7, zones }, now)).toBe('focused');
    expect(zoneAt(7, 7, zones)?.id).toBe('quiet');
  });
});

describe('validateOfficeZones', () => {
  const ok: OfficeZone[] = [
    { id: 'desks', kind: 'desks', name: 'Open desks', x: 1, y: 1, w: 6, h: 6 },
    { id: 'aurora', kind: 'meeting', name: 'Aurora', x: 10, y: 1, w: 5, h: 4 },
  ];
  const clone = () => ok.map((zone) => ({ ...zone }));

  it('accepts a sound floor, including the built-in default', () => {
    expect(validateOfficeZones(ok)).toBeNull();
    expect(validateOfficeZones(OFFICE_ZONES.map((zone) => ({ ...zone })))).toBeNull();
  });

  it('needs at least one desks area and at least one room', () => {
    expect(validateOfficeZones([])).toMatch(/at least one room/);
    expect(validateOfficeZones([{ id: 'aurora', kind: 'meeting', name: 'Aurora', x: 1, y: 1, w: 4, h: 4 }])).toMatch(/desks/);
  });

  it('rejects rooms off the floor, overlaps, bad ids and duplicate ids', () => {
    const offFloor = clone();
    offFloor[1] = { ...offFloor[1]!, x: 20, w: 6 }; // 20 + 6 = 26 > 24 - 1
    expect(validateOfficeZones(offFloor)).toMatch(/outside the floor/);

    const overlap = clone();
    overlap[1] = { ...overlap[1]!, x: 3, y: 3 }; // sits on top of desks
    expect(validateOfficeZones(overlap)).toMatch(/overlap/);

    const badId = clone();
    badId[1] = { ...badId[1]!, id: 'Aurora Room' };
    expect(validateOfficeZones(badId)).toMatch(/id of lowercase/);

    const dupe = clone();
    dupe[1] = { ...dupe[1]!, id: 'desks' };
    expect(validateOfficeZones(dupe)).toMatch(/share the id/);
  });

  it('rejects an unknown kind, an empty name and non-whole bounds', () => {
    expect(validateOfficeZones([{ ...ok[0] }, { ...ok[1], kind: 'kitchen' }])).toMatch(/unknown kind/);
    expect(validateOfficeZones([{ ...ok[0] }, { ...ok[1], name: '  ' }])).toMatch(/needs a name/);
    expect(validateOfficeZones([{ ...ok[0] }, { ...ok[1], x: 2.5 }])).toMatch(/non-whole/);
  });
});
