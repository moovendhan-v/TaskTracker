import { ObjectType, InputType, Field, Int, ID } from '@nestjs/graphql';
import { IsIn, IsInt, Min, IsString, MaxLength, Matches, IsOptional } from 'class-validator';

@ObjectType('ExceptionEvent')
export class ExceptionEvent {
  @Field(() => Int) version: number;
  @Field() action: string;
  @Field() reason: string;
  @Field(() => String, { nullable: true }) expiry: string | null;
  @Field() actorName: string;
  @Field() createdAt: string;
}
@ObjectType('ExceptionReview')
export class ExceptionReview {
  @Field(() => ID) taskId: string;
  @Field() title: string;
  @Field() expiry: string;
}
@InputType('ExceptionChange')
export class ExceptionChange {
  @Field(() => Int) @IsInt() @Min(0) version: number;
  @Field() @IsIn(['approve', 'renew', 'retire', 'permanent']) action: string;
  @Field() @IsString() @Matches(/\S/) @MaxLength(500) reason: string;
  @Field(() => String, { nullable: true }) @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) expiry?: string | null;
}
