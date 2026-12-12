import { Field, InputType, ObjectType } from '@nestjs/graphql';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { PASSWORD_MAX, PASSWORD_MIN, USER_NAME_MAX } from '../../../../core/auth/auth-forms.js';

@ObjectType()
export class SetupStatusGql {
  @Field({ description: 'True when the instance has no platform admin yet and first-run setup should run.' })
  needed: boolean;
}

@InputType()
export class CompleteSetupInput {
  @Field({ description: 'The one-time claim token printed to the server log.' })
  @IsString()
  @MaxLength(200)
  token: string;

  @Field()
  @IsEmail()
  @MaxLength(254)
  email: string;

  @Field()
  @IsString()
  @MinLength(1)
  @MaxLength(USER_NAME_MAX)
  name: string;

  @Field()
  @IsString()
  @MinLength(PASSWORD_MIN)
  @MaxLength(PASSWORD_MAX)
  password: string;
}
