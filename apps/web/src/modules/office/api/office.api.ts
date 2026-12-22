import {
  LeaveOfficeDocument,
  MoveInOfficeDocument,
  OfficeDocument,
  OfficeFloorDocument,
  OfficeHeartbeatDocument,
  OfficeMeetingRoomDocument,
  SaveOfficeFloorDocument,
  SetOfficeStatusDocument,
} from '@taskflow/sdk';
import { isOfficeChosenStatus, type OfficeChosenStatus, type OfficeStatus, type OfficeZone } from '@taskflow/shared-types';
import { graphql } from '@/core/api/graphql-client';

const STATUSES: readonly OfficeStatus[] = ['available', 'focused', 'in_meeting', 'away', 'offline'];
/** Unknown states from a newer API show as offline; unknown choices as available. */
const toPerson = <T extends { status: string; chosenStatus: string }>(person: T) => ({
  ...person,
  status: ((STATUSES as readonly string[]).includes(person.status) ? person.status : 'offline') as OfficeStatus,
  chosenStatus: (isOfficeChosenStatus(person.chosenStatus) ? person.chosenStatus : 'available') as OfficeChosenStatus,
});

/**
 * Presence calls (heartbeat, leave) go out one at a time, in the order they were made. Leaving
 * the page and coming straight back (or React remounting it) sends leave then heartbeat; sent
 * together, the server could apply leave last and show you offline until the next beat.
 */
let presence: Promise<unknown> = Promise.resolve();
const inOrder = <T>(call: () => Promise<T>): Promise<T> => {
  const next = presence.then(call, call);
  presence = next.catch(() => undefined);
  return next;
};

/** The virtual office (D3). */
export const officeApi = {
  get: async (workspaceId: string) => (await graphql(OfficeDocument, { workspaceId })).office.people.map(toPerson),
  move: async (workspaceId: string, x: number, y: number) => toPerson((await graphql(MoveInOfficeDocument, { workspaceId, x, y })).moveInOffice),
  setStatus: async (workspaceId: string, status: OfficeChosenStatus) => toPerson((await graphql(SetOfficeStatusDocument, { workspaceId, status })).setOfficeStatus),
  heartbeat: (workspaceId: string) => inOrder(async () => toPerson((await graphql(OfficeHeartbeatDocument, { workspaceId })).officeHeartbeat)),
  leave: (workspaceId: string) => inOrder(async () => (await graphql(LeaveOfficeDocument, { workspaceId })).leaveOffice),
  meetingRoom: async (workspaceId: string, zoneId: string) => (await graphql(OfficeMeetingRoomDocument, { workspaceId, zoneId })).officeMeetingRoom,
  floor: async (workspaceId: string): Promise<OfficeZone[]> => (await graphql(OfficeFloorDocument, { workspaceId })).officeFloor.map(toZone),
  saveFloor: async (workspaceId: string, zones: OfficeZone[]): Promise<OfficeZone[]> =>
    (await graphql(SaveOfficeFloorDocument, { workspaceId, zones })).saveOfficeFloor.map(toZone),
};

/** The API types `kind` as a plain string; narrow it back to our zone-kind union. */
const toZone = (zone: { id: string; kind: string; name: string; x: number; y: number; w: number; h: number }): OfficeZone => ({
  id: zone.id,
  kind: zone.kind as OfficeZone['kind'],
  name: zone.name,
  x: zone.x,
  y: zone.y,
  w: zone.w,
  h: zone.h,
});
