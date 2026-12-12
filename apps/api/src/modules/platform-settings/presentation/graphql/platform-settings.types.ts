import { Field, InputType, ObjectType } from '@nestjs/graphql';
import { ArrayMaxSize, IsArray, IsIn, IsString, MaxLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { SETTINGS_CATALOG } from '../../domain/platform-setting.catalog.js';

const KEYS = SETTINGS_CATALOG.map((def) => def.key);

@ObjectType('PlatformSetting')
export class PlatformSettingGql {
  @Field() key!: string;
  @Field() group!: string;
  @Field() label!: string;
  @Field() description!: string;
  /** Secret settings never return their value. */
  @Field() secret!: boolean;
  /** 'database' | 'environment' | 'unset'. */
  @Field() source!: string;
  @Field() isSet!: boolean;
  @Field(() => String, { nullable: true }) value!: string | null;
}

@InputType()
export class PlatformSettingInput {
  @Field()
  @IsString()
  @IsIn(KEYS)
  key!: string;

  /** Empty clears the override and falls back to the environment. */
  @Field()
  @IsString()
  @MaxLength(4000)
  value!: string;
}

@InputType()
export class UpdatePlatformSettingsInput {
  @Field(() => [PlatformSettingInput])
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PlatformSettingInput)
  entries!: PlatformSettingInput[];
}
