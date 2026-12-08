import { Transform } from "class-transformer";
import { IsString, MaxLength, MinLength } from "class-validator";

export class SearchQueryDto {
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(2, { message: "Type at least 2 characters to search." })
  @MaxLength(80)
  q!: string;
}
