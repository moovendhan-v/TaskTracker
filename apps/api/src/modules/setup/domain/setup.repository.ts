/** Reads the one fact first-run setup turns on: whether the instance has a platform admin yet. */
export abstract class SetupRepository {
  /** The number of SUPER_ADMIN accounts. Zero means the instance has never been claimed. */
  abstract platformAdminCount(): Promise<number>;
}
