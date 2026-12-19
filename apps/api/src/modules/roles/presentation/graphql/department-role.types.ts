import { Field, GraphQLISODateTime, ID, ObjectType } from '@nestjs/graphql';
import type { DepartmentRoleView } from '../../application/department-roles.service.js';

@ObjectType('DepartmentRole')
export class DepartmentRoleGql implements DepartmentRoleView {
  @Field(() => ID) departmentId: string;
  @Field(() => ID) roleId: string;
  @Field({ description: 'Name of the granted role' }) roleName: string;
  @Field(() => GraphQLISODateTime) createdAt: Date;
}
