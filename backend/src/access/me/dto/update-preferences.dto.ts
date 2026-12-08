// API › Access › me · request shapes (DTO) · used by: all portals (own profile and settings)
// What it does: The checked shapes of request bodies for the me routes; bad input is rejected before it reaches a service.
import { Type } from "class-transformer";
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import { ACCENTS, DENSITIES, MOTIONS, SKINS, THEMES } from "../preferences";

class AppearanceDto {
  @IsOptional()
  @IsIn(THEMES)
  theme?: (typeof THEMES)[number];

  @IsOptional()
  @IsIn(DENSITIES)
  density?: (typeof DENSITIES)[number];

  @IsOptional()
  @IsBoolean()
  sidebarCollapsed?: boolean;

  @IsOptional()
  @IsIn(SKINS)
  skin?: (typeof SKINS)[number];

  @IsOptional()
  @IsIn(MOTIONS)
  motion?: (typeof MOTIONS)[number];

  @IsOptional()
  @IsIn(ACCENTS)
  accent?: (typeof ACCENTS)[number];

  @IsOptional()
  @IsBoolean()
  companion?: boolean;
}

class GeneralDto {
  /** IANA time zone, or null to follow the organization. Validated in the service. */
  @IsOptional()
  @ValidateIf((_object, value) => value !== null)
  @IsString()
  @MaxLength(64)
  timeZone?: string | null;
}

class ChannelDto {
  @IsOptional()
  @IsBoolean()
  inApp?: boolean;

  @IsOptional()
  @IsBoolean()
  email?: boolean;
}

class NotificationsDto {
  @IsOptional() @ValidateNested() @Type(() => ChannelDto) appointments?: ChannelDto;
  @IsOptional() @ValidateNested() @Type(() => ChannelDto) patients?: ChannelDto;
  @IsOptional() @ValidateNested() @Type(() => ChannelDto) billing?: ChannelDto;
  @IsOptional() @ValidateNested() @Type(() => ChannelDto) team?: ChannelDto;
  @IsOptional() @ValidateNested() @Type(() => ChannelDto) security?: ChannelDto;
}

export class UpdatePreferencesDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => AppearanceDto)
  appearance?: AppearanceDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => GeneralDto)
  general?: GeneralDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => NotificationsDto)
  notifications?: NotificationsDto;
}
