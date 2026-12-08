// API › Platform › search · request shapes (DTO) · used by: staff portals (top bar search)
// What it does: The checked shapes of request bodies for the search routes; bad input is rejected before it reaches a service.
import { Transform } from "class-transformer";
import { IsString, MaxLength, MinLength } from "class-validator";

export class SearchQueryDto {
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(2, { message: "Type at least 2 characters to search." })
  @MaxLength(80)
  q!: string;
}
