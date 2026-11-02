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
import { DENSITIES, THEMES } from "../preferences";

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
