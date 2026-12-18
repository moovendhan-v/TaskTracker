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

/** The virtual office (D3). */
export const officeApi = {
  get: async (workspaceId: string) => (await graphql(OfficeDocument, { workspaceId })).office.people.map(toPerson),
  move: async (workspaceId: string, x: number, y: number) => toPerson((await graphql(MoveInOfficeDocument, { workspaceId, x, y })).moveInOffice),
  setStatus: async (workspaceId: string, status: OfficeChosenStatus) => toPerson((await graphql(SetOfficeStatusDocument, { workspaceId, status })).setOfficeStatus),
  heartbeat: async (workspaceId: string) => toPerson((await graphql(OfficeHeartbeatDocument, { workspaceId })).officeHeartbeat),
  leave: async (workspaceId: string) => (await graphql(LeaveOfficeDocument, { workspaceId })).leaveOffice,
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
